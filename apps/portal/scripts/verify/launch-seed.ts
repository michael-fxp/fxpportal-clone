/**
 * Local QA only (issue #478), in the local D1 only (`wrangler d1 execute --local`, never --remote). Run `pnpm --filter @fxp/portal db:migrate:local` first.
 * Seeds the made-up admin `qa-launch-admin@example.test` (password VERIFY_PASSWORD, not printed) and imported players on Resend's test inbox labels, so the local mail capture
 * (MAIL_CAPTURE=text) accepts them and no person receives anything:
 *   delivered+launch-active@resend.dev, +launch-paused, +launch-completed (live Home, #487), +launch-onboarding: password-less `invited` logins, ready for /launch;
 *   delivered+launch-done@resend.dev: an imported player who already set a password (gets the "already have an account" email).
 * The launch mode is left Off and no player is ticked for the Pilot (issue #503). Safe to run again: it puts every seeded player back to the not-launched state.
 * To age codes or end rate-limit windows without a real wait, see `verify:launch-age`.
 *
 *   VERIFY_PASSWORD=... pnpm --filter @fxp/portal verify:launch-seed
 */
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { setPasswordSql } from "../../src/server/credentials";
import { hashPassword } from "../../src/server/password";

const password = process.env.VERIFY_PASSWORD ?? "";
if (password.length < 8) throw new Error("Set VERIFY_PASSWORD to at least 8 characters.");
const hash = await hashPassword(password), at = new Date().toISOString(), quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
const PLAYERS = [
  { id: "qa-launch-active", first: "Alex", last: "Active", status: "active" },
  { id: "qa-launch-paused", first: "Pat", last: "Paused", status: "paused" },
  { id: "qa-launch-completed", first: "Cam", last: "Completed", status: "completed" },
  { id: "qa-launch-onboarding", first: "Oli", last: "Onboarding", status: "onboarding" },
  { id: "qa-launch-done", first: "Dana", last: "Done", status: "active" },
] as const;
const emailOf = (id: string) => `delivered+${id.replace("qa-", "")}@resend.dev`;
const player = (entry: typeof PLAYERS[number]) => {
  const name = `${entry.first} ${entry.last}`, email = emailOf(entry.id), contact = `c-${entry.id}`, done = entry.id === "qa-launch-done";
  const live = entry.status === "onboarding" ? "NULL" : quote(at);
  const list = JSON.stringify({ name, window: "Single", passportRegion: "", passportCountry: [], positions: ["ST (9)"], partners: [], cvUrl: "", videoUrl: "", tmUrl: "", preferredCountries: [], club: "", paymentPlan: "", level: "" });
  return [
    `DELETE FROM launch_verification_codes WHERE account_id = ${quote(entry.id)};`,
    `DELETE FROM credential WHERE userId = ${quote(entry.id)};`,
    `DELETE FROM session WHERE userId = ${quote(entry.id)};`,
    `INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES (${quote(entry.id)},${quote(name)},${quote(email)},'player',${done ? "'active',1,0" : "'invited',0,1"},0)
      ON CONFLICT(id) DO UPDATE SET status=excluded.status,emailVerified=excluded.emailVerified,password_reset_required=excluded.password_reset_required,must_change_password=0;`,
    ...(done ? [setPasswordSql(entry.id, hash)] : []),
    `INSERT OR REPLACE INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at, migrated_live_at) VALUES (${quote(contact)},${quote(entry.first)},${quote(entry.last)},${quote(email)},${quote(entry.status)},${quote(list)},'qa-seed',${quote(at)},${quote(at)},${live});`,
    `INSERT OR IGNORE INTO player_account_contacts (account_id, contact_id, created_by) VALUES (${quote(entry.id)},${quote(contact)},'qa-launch-admin');`,
  ].join("\n");
};
const sql = [
  `INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('qa-launch-admin','QA Launch Admin','qa-launch-admin@example.test','admin','active',1,0,0) ON CONFLICT(id) DO UPDATE SET role='admin',status='active';`,
  setPasswordSql("qa-launch-admin", hash),
  `INSERT OR IGNORE INTO player_seed (id, apply_id, applied_by, applied_at) VALUES (1, 'qa-seed', 'qa-launch-admin', ${quote(at)});`,
  "DELETE FROM portal_settings WHERE key IN ('launch_enabled', 'launch_mode');",
  `DELETE FROM launch_pilots WHERE contact_id IN (${PLAYERS.map(entry => quote(`c-${entry.id}`)).join(",")});`,
  "DELETE FROM auth_rate_limits WHERE bucket LIKE 'launch:%';",
  ...PLAYERS.map(player),
].join("\n");
execFileSync(resolve("node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--command", sql], { stdio: ["ignore", "ignore", "inherit"] });
console.log(`Seeded qa-launch-admin and ${PLAYERS.length} made-up imported players (Resend test inbox labels) in the local D1. The launch mode is Off and nobody is ticked for the Pilot.`);
