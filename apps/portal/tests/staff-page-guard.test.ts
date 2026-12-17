import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";

/**
 * Next.js renders a page even when its layout redirects, so a permission check in `layout.tsx` alone sent the page's data in the redirect body and the RSC payload to
 * anyone: on 17 Dec 2026 production gave signed-out visitors the Opportunity Bank (pay included), the default password on /users and account emails. Every page under a
 * layout that checks `can(current.user, "<action>")` must call `staffPage("<action>")` itself, before anything else it awaits.
 */
const APP = join(import.meta.dirname, "..", "src", "app");
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]);
const files = walk(APP);
const guarded = files.filter(file => file.endsWith("layout.tsx")).flatMap(layout => {
  const action = /can\(current\.user, "([^"]+)"\)/.exec(readFileSync(layout, "utf8"))?.[1];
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
