/**
 * The cutover to Better Auth (plan 0081), after migration 0023 and the deploy. Dry run by default; `--yes` acts; prints counts only; safe to repeat.
 *
 *   pnpm auth:cutover --env staging            counts what it would do
 *   pnpm auth:cutover --env staging --yes      does it
 *   pnpm auth:cutover --env staging --rehearse DIR --yes    on wrangler's local simulator in DIR
 *
 * Passwords changed between the migration and the deploy went to account.password_hash, so it re-syncs: it creates a credential on the backfill's rule for an account with no row, updates only a `backfill:` row whose
 * updatedAt equals its createdAt (nothing has touched it since the backfill), and removes such a row if the account's password was cleared in the gap. It never overwrites a password set after cutover:
 * setPassword gives new rows a random id and always bumps updatedAt. Then it clears `session`, so everyone signs in again. Production is the owner's, under Stage 7 of the plan.
 */
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { unstable_readConfig } from "wrangler";
import { redact } from "../src/lib/staging-data";
import { flag, isEntry, option, runMain } from "./lib/staging-target";

type Query = (sql: string) => Promise<Record<string, unknown>[]>;
type Execute = (sql: string) => Promise<void>;

const MISSING = "FROM account a WHERE a.password_hash IS NOT NULL AND a.password_reset_required=0 AND NOT EXISTS (SELECT 1 FROM credential c WHERE c.userId=a.id)";
const UNTOUCHED = "c.id LIKE 'backfill:%' AND c.updatedAt=c.createdAt";
const STALE = `FROM credential c JOIN account a ON a.id=c.userId WHERE ${UNTOUCHED} AND a.password_hash IS NOT NULL AND a.password_reset_required=0 AND a.password_hash<>c.password`;
const CLEARED = `FROM credential c JOIN account a ON a.id=c.userId WHERE ${UNTOUCHED} AND (a.password_hash IS NULL OR a.password_reset_required=1)`;

export const CUTOVER_SQL = [
  `INSERT INTO credential(id,accountId,providerId,userId,password) SELECT 'backfill:'||a.id,a.id,'credential',a.id,a.password_hash ${MISSING};`,
  `UPDATE credential SET password=(SELECT a.password_hash FROM account a WHERE a.id=credential.userId) WHERE id IN (SELECT c.id ${STALE});`,
  `DELETE FROM credential WHERE id IN (SELECT c.id ${CLEARED});`,
  "DELETE FROM session;",
].join("\n");

export type CutoverCounts = { accounts: number; missing: number; stale: number; cleared: number; sessions: number; mixedCaseEmails: number };

export async function cutover(query: Query, execute: Execute, options: { yes: boolean; log?: (line: string) => void }): Promise<CutoverCounts> {
  const log = options.log ?? ((line: string) => console.log(line)), one = async (sql: string) => Number((await query(sql))[0]?.n ?? 0);
  const counts: CutoverCounts = {
    accounts: await one("SELECT count(*) n FROM account"),
    missing: await one(`SELECT count(*) n ${MISSING}`),
    stale: await one(`SELECT count(*) n ${STALE}`),
    cleared: await one(`SELECT count(*) n ${CLEARED}`),
    sessions: await one("SELECT count(*) n FROM session"),
    // The library looks an address up in lower case; a stored mixed-case one could not sign in. Nothing writes one today: this says so before anyone finds out.
    mixedCaseEmails: await one("SELECT count(*) n FROM account WHERE email<>lower(email)"),
  };
  log(`Accounts: ${counts.accounts}. Credentials to create: ${counts.missing}, to update: ${counts.stale}, to remove: ${counts.cleared}. Sessions to clear: ${counts.sessions}. Addresses not in lower case: ${counts.mixedCaseEmails}.`);
  if (!options.yes) { log("Dry run: nothing changed. --yes does it, and everyone signs in again."); return counts; }
  await execute(CUTOVER_SQL);
  log("Cutover done.");
  return counts;
}

if (isEntry(import.meta.url)) runMain(async () => {
  const args = process.argv.slice(2), env = option(args, "--env"), rehearse = option(args, "--rehearse");
  if (env !== "staging" && env !== "production") throw new Error("Name the target: --env staging or --env production.");
  const config = unstable_readConfig({ config: resolve("wrangler.jsonc"), env }), name = String(config.d1_databases[0].database_name);
  const run = (rest: string[]) => {
    const result = spawnSync(resolve("node_modules/.bin/wrangler"), ["d1", "execute", name, "--env", env, ...(rehearse ? ["--local", "--persist-to", resolve(rehearse)] : ["--remote"]), "--yes", ...rest], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
    if (result.status !== 0) throw new Error(`wrangler d1 execute failed: ${redact(`${result.stderr}\n${result.stdout}`)}`);
    return result.stdout;
  };
  console.log(`Target: ${name}${rehearse ? " (local rehearsal)" : ""}`);
  await cutover(async sql => (JSON.parse(run(["--json", "--command", sql]).replace(/^[^[{]*/, "")) as { results?: Record<string, unknown>[] }[])[0]?.results ?? [], async sql => { run(["--command", sql]); }, { yes: flag(args, "--yes") });
  return 0;
});
