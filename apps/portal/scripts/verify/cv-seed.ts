/**
 * Local accounts for plan 0075's browser checks, in the local D1 only (`wrangler d1 execute --local`, never --remote). Run `pnpm --filter @fxp/portal db:migrate:local` first.
 * Each player is linked to a contact of `scripts/verify/cv-stub.ts` with an approved submission. The admin and the players are made-up addresses and share VERIFY_PASSWORD, which is not printed. Safe to run again.
 *
 *   VERIFY_PASSWORD=... pnpm --filter @fxp/portal verify:cv-seed
 */
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { setPasswordSql } from "../../src/server/credentials";
import { hashPassword } from "../../src/server/password";

const password = process.env.VERIFY_PASSWORD ?? "";
if (password.length < 8) throw new Error("Set VERIFY_PASSWORD to at least 8 characters.");
const hash = await hashPassword(password), at = new Date().toISOString(), quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
const account = (id: string, email: string, role: string) => `INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES (${quote(id)},${quote(id)},${quote(email)},${quote(role)},'active',1,0,0) ON CONFLICT(id) DO UPDATE SET role=excluded.role,status='active';${setPasswordSql(id, hash)}`;
const player = (id: string, contact: string) => [
  account(id, `${id}@example.test`, "player"),
  `INSERT OR REPLACE INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id) VALUES (${quote(`s-${id}`)},${quote(at)},${quote(at)},${quote(at)},${quote(`${id}@example.test`)},${quote(contact)},'{}','[]','approved',${quote(id)});`,
].join("\n");
const sql = [account("cv-admin", "cv-admin@example.test", "admin"), player("cv-player-a", "cv-stub-a"), player("cv-player-b", "cv-stub-b"), player("cv-player-old", "cv-stub-old"), player("cv-player-mismatch", "cv-stub-mismatch")].join("\n");
execFileSync(resolve("node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--command", sql], { stdio: ["ignore", "ignore", "inherit"] });
console.log("Seeded cv-admin, cv-player-a, cv-player-b, cv-player-old and cv-player-mismatch, all @example.test, in the local D1.");
