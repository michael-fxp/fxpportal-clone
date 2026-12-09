/**
 * Local QA only (issue #503), in the local D1 only (`wrangler d1 execute --local`, never --remote): moves /launch time forward without a real wait.
 *   codes     every open code is 16 minutes old, so it is past the 15-minute lifetime;
 *   cooldown  ends every 60-second Send code cooldown;
 *   hour      ends every hourly window (per email and per IP), so the daily cap can be reached.
 * Nothing else is changed.
 *
 *   pnpm --filter @fxp/portal verify:launch-age codes|cooldown|hour [...]
 */
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const STEPS: Record<string, string> = {
  codes: "UPDATE launch_verification_codes SET created_at = created_at - 960, expires_at = expires_at - 960 WHERE verified_at IS NULL AND revoked_at IS NULL AND locked_at IS NULL;",
  cooldown: "UPDATE auth_rate_limits SET expires_at = 0 WHERE bucket LIKE 'launch:cooldown:%';",
  hour: "UPDATE auth_rate_limits SET expires_at = 0 WHERE bucket LIKE 'launch:email:%' OR bucket LIKE 'launch:ip:%' OR bucket LIKE 'launch:cooldown:%';",
};
const steps = process.argv.slice(2);
if (!steps.length || steps.some(step => !STEPS[step])) throw new Error(`Name one or more of: ${Object.keys(STEPS).join(", ")}.`);
execFileSync(resolve("node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--command", steps.map(step => STEPS[step]).join("\n")], { stdio: ["ignore", "ignore", "inherit"] });
console.log(`Local D1: ${steps.join(", ")} moved forward.`);
