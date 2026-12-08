/**
 * Local QA only (issue #488), in the local D1 only (`wrangler d1 execute --local`, never --remote). Run `pnpm --filter @fxp/portal db:migrate:local` first.
 * Seeds the made-up admin `qa-cv-admin@example.test` and the four players of `cv-import-players.ts` as imported Active players (the seed marker, the Players row with its
 * "Approved CV Link" snapshot (Google-shaped links that `cv-import-stub.ts` answers locally), an active player login linked to the contact). All share VERIFY_PASSWORD, which is not printed. Safe to run again.
 *
 *   VERIFY_PASSWORD=... pnpm --filter @fxp/portal verify:cv-import-seed
 */
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { setPasswordSql } from "../../src/server/credentials";
import { hashPassword } from "../../src/server/password";
import { CV_IMPORT_PLAYERS } from "./cv-import-players";

const password = process.env.VERIFY_PASSWORD ?? "";
if (password.length < 8) throw new Error("Set VERIFY_PASSWORD to at least 8 characters.");
const hash = await hashPassword(password), at = new Date().toISOString(), quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
const account = (id: string, name: string, email: string, role: string) => `INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES (${quote(id)},${quote(name)},${quote(email)},${quote(role)},'active',1,0,0) ON CONFLICT(id) DO UPDATE SET role=excluded.role,status='active';${setPasswordSql(id, hash)}`;
const player = (entry: typeof CV_IMPORT_PLAYERS[number]) => {
  const name = `${entry.first} ${entry.last}`, cvUrl = entry.link;
  const list = JSON.stringify({ name, window: "Single", passportRegion: "", passportCountry: [], positions: ["ST (9)"], partners: [], cvUrl, videoUrl: "", tmUrl: "", preferredCountries: [], club: "", paymentPlan: "", level: "" });
  return [
    account(entry.id, name, entry.email, "player"),
    `INSERT OR REPLACE INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at) VALUES (${quote(entry.contactId)},${quote(entry.first)},${quote(entry.last)},${quote(entry.email)},'active',${quote(list)},'qa-seed',${quote(at)},${quote(at)});`,
    `INSERT OR IGNORE INTO player_account_contacts (account_id, contact_id, created_by) VALUES (${quote(entry.id)},${quote(entry.contactId)},'qa-cv-admin');`,
  ].join("\n");
};
const sql = [
  account("qa-cv-admin", "QA CV Admin", "qa-cv-admin@example.test", "admin"),
  `INSERT OR IGNORE INTO player_seed (id, apply_id, applied_by, applied_at) VALUES (1, 'qa-seed', 'qa-cv-admin', ${quote(at)});`,
  ...CV_IMPORT_PLAYERS.map(player),
].join("\n");
execFileSync(resolve("node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--command", sql], { stdio: ["ignore", "ignore", "inherit"] });
console.log(`Seeded qa-cv-admin and ${CV_IMPORT_PLAYERS.length} made-up players (@example.test) in the local D1.`);
