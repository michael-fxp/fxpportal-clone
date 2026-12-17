import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";

/**
 * Issue #462: the Opportunity Bank holds pay, so only the staff page, its API and the bank's own modules may read `opportunity_bank` or import the bank's code.
 * This guard fails when any other file names the table or imports the bank, and in particular when player, parent, partner or Home code does.
 * A new staff-only reader is added to `ALLOWED` with its reason; a player, partner or Home path never is.
 */
const ROOT = join(import.meta.dirname, "..");
const SCANNED = ["src", "scripts"];
const ALLOWED: Record<string, string> = {
  "src/lib/opportunity-bank.ts": "the bank's pure module (types, schema, seed mapping)",
  "src/server/opportunity-bank.ts": "the only reader of the table, behind gate(opportunities.manage)",
  "src/app/api/opportunity-bank/route.ts": "GET and POST, gated in the server module",
  "src/app/api/opportunity-bank/[id]/route.ts": "PATCH, gated in the server module",
  "src/app/api/opportunity-bank/[id]/publish/route.ts": "issue #482: POST Publish to players, gated in the server module; it writes an opportunities row without pay",
  "src/app/(app)/opportunity-bank/page.tsx": "the staff page, which calls staffPage(opportunities.manage) itself before reading (the layout check alone does not stop the page rendering)",
  "src/components/opportunity-bank-page.tsx": "the staff page's table and form",
  "src/lib/nav.ts": "the sidebar item and breadcrumb, shown only with opportunities.manage",
  "scripts/opportunity-bank-sql.ts": "the migration generator",
  "scripts/lib/staging-seed-data.ts": "the staging seed rows",
};
/** Player, parent, partner and Home code: none of it may ever reach the bank. */
const FORBIDDEN = /(^|\/)(\(partner\)|\(parent\)|player|partner|parent|home|unpaid)/i;
const MENTION = /opportunity_bank|opportunity-bank/;

function files(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? files(path) : /\.(ts|tsx|mjs|js)$/.test(entry.name) ? [path] : [];
  });
}
const mentioning = SCANNED.flatMap(files).filter(file => MENTION.test(readFileSync(join(ROOT, file), "utf8"))).map(file => relative(ROOT, join(ROOT, file))).sort();

test("only the staff page, its API and the bank's modules name opportunity_bank or import the bank", () => {
  assert.deepEqual(mentioning, Object.keys(ALLOWED).sort(), "a file outside the allow-list reads the bank: keep it staff-only");
});

test("no player, parent, partner or Home code reads the bank", () => {
  assert.ok(SCANNED.flatMap(files).some(file => FORBIDDEN.test(file)), "the scan sees player and partner files");
  for (const file of mentioning) assert.doesNotMatch(file, FORBIDDEN, `${file} is player, partner or Home code`);
  for (const file of Object.keys(ALLOWED)) assert.doesNotMatch(file, FORBIDDEN, `${file} may not be allowed`);
});

test("every bank route and page gates on opportunities.manage", () => {
  const server = readFileSync(join(ROOT, "src/server/opportunity-bank.ts"), "utf8");
  assert.equal((server.match(/gate\(request, user, "opportunities\.manage"\)/g) ?? []).length, 3, "every route handler (list, row, publish) calls gate first");
  assert.match(readFileSync(join(ROOT, "src/app/(app)/opportunity-bank/layout.tsx"), "utf8"), /can\(current\.user, "opportunities\.manage"\)/);
  // Next.js renders a page even when its layout redirects, so the layout alone leaked every row (pay included) to signed-out visitors (see staff-page-guard.test.ts).
  const page = readFileSync(join(ROOT, "src/app/(app)/opportunity-bank/page.tsx"), "utf8");
  assert.ok(page.indexOf('await staffPage("opportunities.manage")') >= 0 && page.indexOf('await staffPage("opportunities.manage")') < page.indexOf("listBank("), "the page checks access before it reads a row");
});
