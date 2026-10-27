/**
 * One-off backfill of the payments ledger from the stored submissions (plan 0037). Dry run by default: it reads the submissions and prints what it would post.
 * Run it by hand, and against production only on the owner's go-ahead. Every backfilled payment stays unverified; an admin verifies them in the portal.
 *
 *   pnpm payments:backfill            dry run against production (reads only): counts, skipped rows, Split due dates
 *   pnpm payments:backfill --yes      write (idempotent: entry keys make a second run a no-op), then run the ledger check
 *   pnpm payments:backfill --local    use the local database (portal-db-local) instead of production, for a trial
 *
 * Migration 0013 must be applied first. Nothing here reaches GHL. The logic is in src/server/payments-backfill.ts (tested against a local D1 with a fake GHL that is never called).
 */
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { formatMinor } from "../src/lib/payments";
import { inlineSql, runBackfill } from "../src/server/payments-backfill";

const args = new Set(process.argv.slice(2)), local = args.has("--local"), write = args.has("--yes");
const DATABASE = local ? "portal-db-local" : "portal-db";
const wrangler = resolve(process.cwd(), "node_modules/.bin/wrangler");
const target = local ? ["--local"] : ["--remote", "--env", "production"];

type Part = { results?: Record<string, unknown>[]; meta?: { changes?: number } };
/** Runs SQL text through wrangler: one result part per statement. */
const exec = (sql: string): Part[] => JSON.parse(execFileSync(wrangler, ["d1", "execute", DATABASE, ...target, "--json", "--command", sql], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] })) as Part[];

/** Just enough of D1Database for the backfill: wrangler takes SQL text, so bound values are written into the statement. */
function statement(sql: string, binds: unknown[] = []) {
  const first = () => exec(inlineSql(sql, binds))[0] ?? {};
  return {
    sql, binds, bind: (...values: unknown[]) => statement(sql, values),
    all: async () => ({ results: first().results ?? [] }), first: async () => first().results?.[0] ?? null, run: async () => ({ meta: { changes: first().meta?.changes ?? 0 } }),
  };
}
const database = {
  prepare: (sql: string) => statement(sql),
  batch: async (statements: ReturnType<typeof statement>[]) => exec(statements.map(item => inlineSql(item.sql, item.binds)).join(";\n")).map(part => ({ results: part.results ?? [], meta: { changes: part.meta?.changes ?? 0 } })),
} as unknown as D1Database;

console.log(`${write ? "WRITING to" : "Dry run on"} ${local ? "the LOCAL" : "the PRODUCTION"} database ${DATABASE}.`);
const report = await runBackfill(database, { write });
console.log(`${report.total} submission(s): ${report.replaced} replaced by a correction (ignored), ${report.already} already in the ledger, ${report.posted} ${write ? "posted" : "would be posted"}, ${report.skipped.length} skipped.`);
for (const skip of report.skipped) console.log(`  skipped  ${skip.id}  ${skip.reason}`);
if (report.dueDates.length) console.log("Split second payments (first payment date + 28 days):");
for (const due of report.dueDates) console.log(`  ${due.id}  paid ${due.paidOn}  second payment ${formatMinor(due.amountMinor, due.currency)} due ${due.dueDate}`);
if (write) {
  console.log(report.unbalanced.length ? `LEDGER CHECK FAILED for ${report.unbalanced.length} entr${report.unbalanced.length === 1 ? "y" : "ies"}: ${report.unbalanced.join(", ")}` : "Ledger check passed (no unbalanced entries).");
  process.exitCode = report.unbalanced.length ? 1 : 0;
} else console.log("Nothing was written. Run again with --yes to write.");
