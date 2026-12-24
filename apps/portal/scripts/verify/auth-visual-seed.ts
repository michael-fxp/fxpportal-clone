/**
 * Local QA only, in the local D1 only (`wrangler d1 execute --local`, never --remote). Seeds what the signed-out visual spec (e2e/05-auth-visual.spec.ts) needs from the server:
 *   - the launch mode "everyone", so /launch shows its three steps instead of "Opens soon";
 *   - `auth-visual-change@example.test`, an active player that must change its password (so /change-password shows the form once it signs in);
 *   - empty sign-in and reset limits (the spec makes three real sign-ins per run);
 *   - an open set-your-password link for the invited player "Marcus Visual" (`AUTH_VISUAL.inviteToken`).
 * Safe to run again. Run `pnpm --filter @fxp/portal db:migrate:local` first (the verify skill's launch.mjs does).
 *
 *   pnpm --filter @fxp/portal verify:auth-seed
 */
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { AUTH_VISUAL } from "../../e2e/support/auth-visual";
import { LAUNCH_SETTING } from "../../src/lib/launch";
import { setPasswordSql } from "../../src/server/credentials";
import { hashPassword, tokenHash } from "../../src/server/password";

const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
const now = new Date(), at = now.toISOString(), seconds = Math.floor(now.getTime() / 1000), thirtyDays = seconds + 30 * 86_400;
const hash = await hashPassword(AUTH_VISUAL.password), invited = await tokenHash(AUTH_VISUAL.inviteToken);
const sql = [
  // Three real sign-ins per run (/change-password needs a session) would pass the sign-in limit after a few runs; the local D1 has nothing else in these windows.
  "DELETE FROM auth_rate_limits;",
  `INSERT INTO portal_settings(key,value,updated_at) VALUES (${quote(LAUNCH_SETTING)},'everyone',${quote(at)}) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at;`,
  `INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('qa-auth-change','Visual Change',${quote(AUTH_VISUAL.changeEmail)},'player','active',1,0,1)
    ON CONFLICT(id) DO UPDATE SET status='active',emailVerified=1,password_reset_required=0,must_change_password=1;`,
  "DELETE FROM session WHERE userId = 'qa-auth-change';",
  setPasswordSql("qa-auth-change", hash),
  `INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('qa-auth-invite',${quote(AUTH_VISUAL.inviteName)},'auth-visual-invite@example.test','player','invited',0,1,0)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,status='invited';`,
  "DELETE FROM invitations WHERE user_id = 'qa-auth-invite';",
  "DELETE FROM auth_tokens WHERE account_id = 'qa-auth-invite';",
  `INSERT INTO invitations(id,user_id,token_hash,expires_at) VALUES ('qa-auth-invite-1','qa-auth-invite',${quote(invited)},datetime(${thirtyDays},'unixepoch'));`,
  `INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,created_at) VALUES (${quote(invited)},'qa-auth-invite','invite',${thirtyDays},${seconds});`,
].join("\n");
execFileSync(resolve("node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--command", sql], { stdio: ["ignore", "ignore", "inherit"] });
console.log("Seeded the launch mode, qa-auth-change and the open link for qa-auth-invite in the local D1.");
