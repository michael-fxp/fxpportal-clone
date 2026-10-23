/**
 * One-time move from PLAYER_APPROVER_EMAILS to the Player Approver flag (plan 0023). Local database only (portal-db-local).
 * Dry run by default: it prints what it would do. `--write` sets the flag on the accounts that qualify (active admins) and writes an audit event for each.
 * Run it through the package script so the encrypted .env is decrypted into the environment: `pnpm --filter @fxp/portal approvers:migrate` (add `-- --write` to apply).
 * The setting is read only here; the app no longer reads it. Accounts that do not qualify are reported and left as they are.
 */
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { legacyApproverEmails, planApproverMigration } from "../src/lib/player-approver-migration";
import type { MigrationAccount } from "../src/lib/player-approver-migration";

const DATABASE = "portal-db-local";
const write = process.argv.includes("--write");
const wrangler = resolve(process.cwd(), "node_modules/.bin/wrangler");

/** Runs SQL against the local D1 through wrangler and returns the result rows. */
function d1(sql: string): Record<string, unknown>[] {
  const output = JSON.parse(execFileSync(wrangler, ["d1", "execute", DATABASE, "--local", "--json", "--command", sql], { encoding: "utf8" }));
  return (Array.isArray(output) ? output : []).flatMap((item: { results?: Record<string, unknown>[] }) => item.results ?? []);
}
const quote = (value: string) => value.replaceAll("'", "''");

function main() {
  const emails = legacyApproverEmails(process.env.PLAYER_APPROVER_EMAILS);
  if (!emails.length) {
    console.log("PLAYER_APPROVER_EMAILS is not set in this environment, so there is nothing to migrate. Designate Player Approvers in User Details.");
    return;
  }
  const accounts: MigrationAccount[] = d1("SELECT id,email,role,status,is_player_approver FROM account").map(row => ({
    id: String(row.id), email: String(row.email), role: String(row.role), status: String(row.status), isPlayerApprover: Number(row.is_player_approver) === 1,
  }));
  const plan = planApproverMigration(emails, accounts);

  console.log(write ? "Writing to the local database." : "Dry run. Nothing is changed; add -- --write to apply.");
  for (const item of plan.flag) console.log(`set Player Approver: ${item.email}`);
  for (const item of plan.alreadyApprover) console.log(`already a Player Approver: ${item.email}`);
  for (const item of plan.skipped) console.log(`not migrated (${item.reason}): ${item.email}`);
  if (!plan.flag.length) {
    console.log("No account qualified. Nothing changed; Player Approval decisions stay blocked until an active admin is designated in User Details.");
    return;
  }
  if (!write) return;

  // Each write repeats the eligibility rules, so an account changed since the read is skipped; the audit event names the account as actor (there is no signed-in admin here).
  const statements = plan.flag.map(item => `UPDATE account SET is_player_approver=1,updatedAt=CURRENT_TIMESTAMP WHERE id='${quote(item.id)}' AND role='admin' AND status='active' AND is_player_approver=0;
    INSERT INTO audit_events (id,actor_user_id,action,affected_user_id,metadata_json) VALUES (lower(hex(randomblob(16))),'${quote(item.id)}','user.player_approver_changed','${quote(item.id)}','{"before":"false","after":"true","source":"PLAYER_APPROVER_EMAILS migration"}');`);
  d1(statements.join("\n"));
  const ids = plan.flag.map(item => `'${quote(item.id)}'`).join(",");
  const verified = d1(`SELECT id FROM account WHERE id IN (${ids}) AND role='admin' AND status='active' AND is_player_approver=1`);
  if (verified.length !== plan.flag.length) throw new Error("Migration verification failed: not every qualifying account holds the flag.");
  console.log(`Set ${verified.length} Player Approver flag(s) and verified them.`);
}

try { main(); }
catch (error) { console.error(error instanceof Error ? error.message : "Migration failed."); process.exitCode = 1; }
