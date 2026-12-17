// Local D1 only (never --remote): the made-up admin verify-admin@example.test with the password in VERIFY_PASSWORD (not printed). Safe to run again: it resets the password.
// launch.mjs runs it from apps/portal: pnpm --filter @fxp/portal exec tsx <repo>/.agent/skills/verify/scripts/seed-admin.mts
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { setPasswordSql } from "../../../../apps/portal/src/server/credentials";
import { hashPassword } from "../../../../apps/portal/src/server/password";

const ID = "verify-admin", EMAIL = "verify-admin@example.test";
const d1 = (sql: string) => execFileSync(resolve("node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--command", sql], { stdio: ["ignore", "ignore", "inherit"] });
const password = process.env.VERIFY_PASSWORD ?? "";
if (password.length < 8) throw new Error("Set VERIFY_PASSWORD to at least 8 characters.");
d1(`INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('${ID}','Verify Admin','${EMAIL}','admin','active',1,0,0) ON CONFLICT(id) DO UPDATE SET role='admin',status='active';${setPasswordSql(ID, await hashPassword(password))}`);
console.log(`Seeded ${EMAIL} (admin) in the local D1.`);
