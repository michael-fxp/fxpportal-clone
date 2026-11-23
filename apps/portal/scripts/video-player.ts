/**
 * Local QA only (plan 0076 PR B): a throwaway player account in the local database, linked to the contact of `video:stub`. Always `--local`; it cannot reach staging or production, GHL or mail.
 *
 *   pnpm --filter @fxp/portal video:player                                       player@example.test, contact local-video-player, a new random password (printed)
 *   pnpm --filter @fxp/portal video:player --email other@example.test --password some-local-password
 *   pnpm --filter @fxp/portal video:player --clear                               removes that account, its link and its videos
 *
 * Only addresses ending in .test are accepted, so this can never make an account for a real person.
 */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { clearLocalPlayerSql, localPlayerSql } from "../src/server/videos";
import { hashPassword } from "../src/server/password";
import { LOCAL_PLAYER_NAME } from "./lib/local-player-name";

const { values } = parseArgs({ options: { email: { type: "string", default: "player@example.test" }, contact: { type: "string", default: "local-video-player" }, name: { type: "string", default: LOCAL_PLAYER_NAME }, password: { type: "string" }, clear: { type: "boolean" } } });
const email = values.email.toLowerCase();
if (!/^[^\s'"@]+@[^\s'"@]+\.test$/.test(email)) throw new Error("--email must be an address ending in .test.");
const d1 = (sql: string) => execFileSync(resolve(process.cwd(), "node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--json", "--command", sql], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });

if (values.clear) {
  d1(clearLocalPlayerSql(email, values.contact));
  console.log(`Removed ${email} and its videos from the local database.`);
} else {
  const password = values.password ?? randomBytes(12).toString("base64url");
  if (password.length < 8) throw new Error("--password needs at least 8 characters.");
  d1(localPlayerSql({ email, name: values.name, contactId: values.contact, passwordHash: await hashPassword(password), now: new Date().toISOString() }));
  console.log(`Local player ready. Sign in at /login as ${email} with password ${password}`);
}
