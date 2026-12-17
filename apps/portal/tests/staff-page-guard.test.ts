import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";

/**
 * Next.js renders a page even when its layout redirects, so a permission check in `layout.tsx` alone sent the page's data in the redirect body and the RSC payload to
 * anyone: on 17 Dec 2026 production gave signed-out visitors the Opportunity Bank (pay included), the default password on /users and account emails. Every page under a
 * layout that checks `can(current.user, "<action>")` or calls `staffPage("<action>")` must call `staffPage("<action>")` itself, before anything else it awaits.
 *
 * The same holds for the `(app)` gates (signed out, disabled, parent, partner, password still to change): an invited account on the shared default password has a session
 * that only `gateRedirect` sent to /change-password, so a page that checked only `session()` and a permission read its data for it. Every `(app)` page and layout, and every
 * `generateMetadata` there, runs a gate (`staffPage`, `appPage`, `pageHeld`, `threadHeld`, `sectionUser`, `appGate`) before anything else it awaits, other than its own
 * `params`, `searchParams` and `refusePasswordInUrl`.
 */
const APP = join(import.meta.dirname, "..", "src", "app");
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]);
const files = walk(APP);
const guarded = files.filter(file => file.endsWith("layout.tsx")).flatMap(layout => {
  const source = readFileSync(layout, "utf8"), action = (/can\(current\.user, "([^"]+)"\)/.exec(source) ?? /staffPage\("([^"]+)"\)/.exec(source))?.[1];
  return action ? [{ dir: layout.slice(0, -"layout.tsx".length), action }] : [];
});

test("the scan finds the permission layouts (users, opportunity-bank and the rest)", () => {
  const dirs = guarded.map(({ dir }) => relative(APP, dir));
  for (const name of ["users", "opportunity-bank", "privacy-requests", "activity", "partners"]) assert.ok(dirs.some(dir => dir.endsWith(name)), name);
});

test("every page under a permission layout checks the same permission itself, before anything else it awaits", () => {
  for (const { dir, action } of guarded) {
    for (const page of files.filter(file => file.startsWith(dir) && file.endsWith("page.tsx"))) {
      const source = readFileSync(page, "utf8"), name = relative(APP, page);
      const body = source.slice(source.indexOf("export default async function"));
      assert.ok(source.includes("export default async function"), `${name}: the page must be async to check access`);
      assert.equal(body.indexOf("await "), body.indexOf(`await staffPage("${action}")`), `${name}: the first await must be staffPage("${action}")`);
      assert.ok(body.includes(`await staffPage("${action}")`), `${name}: calls staffPage("${action}")`);
    }
  }
});

const GROUP = join(APP, "(app)");
const GATES = ["staffPage(", "appPage(", "pageHeld(", "threadHeld(", "sectionUser(", "appGate("];
const BEFORE_GATE = /^(?:\(?\s*)?(?:params|searchParams|refusePasswordInUrl\()/;

/** Each `export ... async function` in a file, with its body (to the next top-level closing brace). */
function exportedAsyncBodies(source: string): { name: string; body: string }[] {
  return [...source.matchAll(/^export (?:default )?async function (\w+)/gm)].map(match => {
    const start = match.index!, end = source.indexOf("\n}", start);
    return { name: match[1], body: source.slice(start, end === -1 ? undefined : end) };
  });
}
/** The first awaited expression that is not the route's own input, or null when there is none. */
function firstRead(body: string): string | null {
  for (const match of body.matchAll(/\bawait\s+([^;\n]{0,80})/g)) if (!BEFORE_GATE.test(match[1])) return match[1];
  return null;
}
const gated = (expression: string | null) => expression === null || GATES.some(gate => expression.startsWith(gate) || expression.startsWith(`!${gate}`));

test("the gate scan sees a page that reads before the gates (the invited-account gap)", () => {
  assert.equal(gated(firstRead("export default async function A() {\n  const current = await session();\n  if (!can(current?.user, \"x\")) redirect(\"/forbidden\");")), false);
  assert.equal(gated(firstRead("export default async function A({ params }) {\n  const { id } = await params;\n  return <X rows={await listCvQueue(await db())} />;")), false);
  assert.equal(gated(firstRead("export default async function A({ searchParams }) {\n  const query = await searchParams;\n  await staffPage(\"users.manage\");")), true);
  assert.equal(gated(firstRead("export default async function A() {\n  if (await pageHeld()) return null;")), true);
});

test("every (app) page, layout and generateMetadata runs the (app) gates before its first read", () => {
  const scanned = files.filter(file => file.startsWith(GROUP) && /\/(page|layout)\.tsx$/.test(file));
  assert.ok(scanned.length > 50, "the scan finds the (app) pages");
  const failures = scanned.flatMap(file => exportedAsyncBodies(readFileSync(file, "utf8")).flatMap(({ name, body }) => {
    const read = firstRead(body);
    return gated(read) ? [] : [`${relative(APP, file)} ${name}: first await is \`${read}\``];
  }));
  assert.deepEqual(failures, [], "each must await a gate (staffPage, appPage, pageHeld, threadHeld, sectionUser, appGate) first");
});
