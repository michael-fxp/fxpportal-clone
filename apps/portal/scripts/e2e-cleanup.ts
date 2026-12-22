/**
 * Removes the PWTest submissions the production tests wrote (plan 0035): rows of onboarding_submissions whose player email starts `chpecson+pwtest-`,
 * their decision history, their payments ledger lines and installments (plan 0037), their Shortlist form rows (issue #702) and their receipts in R2. It lists what it found first and asks before it deletes.
 * Run it only on the owner's word. This is the only place a `payments` row is ever deleted: the application treats the ledger as append-only.
 *
 *   pnpm e2e:cleanup            list, then ask
 *   pnpm e2e:cleanup --yes      list and delete without asking
 *   pnpm e2e:cleanup --dry-run  list only
 */
import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { resolve } from "node:path";
import { shortlistCleanupSql } from "../src/lib/shortlist-cleanup";

const PREFIX = "chpecson+pwtest-", DATABASE = "portal-db", BUCKET = "portal-files";
const wrangler = resolve(process.cwd(), "node_modules/.bin/wrangler");
const args = new Set(process.argv.slice(2));

const run = (extra: string[]) => execFileSync(wrangler, extra, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const sql = <T>(command: string): T[] => {
  const out = run(["d1", "execute", DATABASE, "--remote", "--env", "production", "--json", "--command", command]);
  return (JSON.parse(out) as { results: T[] }[]).flatMap(part => part.results ?? []);
};

type Row = { id: string; player_email: string; status: string; files_json: string };
const rows = sql<Row>(`SELECT id, player_email, status, files_json FROM onboarding_submissions WHERE player_email LIKE '${PREFIX}%' ORDER BY submitted_at`);
if (!rows.length) { console.log("No PWTest submissions found."); process.exit(0); }
for (const row of rows) console.log(`${row.id}  ${row.status.padEnd(17)} ${row.player_email}`);
console.log(`${rows.length} PWTest submission(s).`);
// Only ids that look like ids go into SQL, and only keys under submissions/ are deleted from R2.
const ids = rows.map(row => row.id).filter(id => /^[A-Za-z0-9-]{1,64}$/.test(id));
const list = ids.map(id => `'${id}'`).join(",");
// Before migration 0013 reaches production there is no ledger: the count fails and the ledger is left out.
let lines = 0, installments = 0, ledger = true;
try {
  lines = sql<{ n: number }>(`SELECT COUNT(*) AS n FROM payments WHERE submission_id IN (${list})`)[0]?.n ?? 0;
  installments = sql<{ n: number }>(`SELECT COUNT(*) AS n FROM payment_installments WHERE submission_id IN (${list})`)[0]?.n ?? 0;
  console.log(`${lines} ledger line(s) and ${installments} installment(s) belong to them.`);
} catch { ledger = false; console.log("No payments ledger in this database (migration 0013 is not applied)."); }
if (args.has("--dry-run")) process.exit(0);

if (!args.has("--yes")) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question("Delete these rows, their ledger lines and their receipts from PRODUCTION? Type yes: ");
  rl.close();
  if (answer.trim().toLowerCase() !== "yes") { console.log("Nothing deleted."); process.exit(0); }
}

for (const row of rows) {
  for (const file of JSON.parse(row.files_json || "[]") as { key?: string }[]) {
    if (file.key?.startsWith("submissions/")) run(["r2", "object", "delete", `${BUCKET}/${file.key}`, "--remote"]);
  }
}
// The ledger and the installments reference the submissions, so they go first.
if (ledger) {
  sql(`DELETE FROM payment_installments WHERE submission_id IN (${list})`);
  sql(`DELETE FROM payments WHERE submission_id IN (${list})`);
}
// Issue #702: the Shortlist form rows are found through the submissions, so they go before them. Before migration 0127 there is no table: skipped.
try { for (const command of shortlistCleanupSql(list)) sql(command); } catch { console.log("No Shortlist form tables in this database (migration 0127 is not applied)."); }
sql(`DELETE FROM onboarding_decisions WHERE submission_id IN (${list})`);
sql(`DELETE FROM onboarding_submissions WHERE id IN (${list}) AND player_email LIKE '${PREFIX}%'`);
console.log(`Deleted ${ids.length} submission(s), ${lines} ledger line(s) and ${installments} installment(s).`);
