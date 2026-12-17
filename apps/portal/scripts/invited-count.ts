/**
 * Read-only. The accounts still invited on the shared default password: `status='invited' AND must_change_password=1`. Until v0.187.2 that password was in the code and
 * production showed it to signed-out visitors, so the owner decides from this list which accounts to re-invite.
 *
 *   pnpm --filter @fxp/portal invited:count --env staging|production
 *
 * Prints the count and the account ids only: no email, no name, no other column. Needs wrangler signed in to the Cloudflare account (or CLOUDFLARE_API_TOKEN and
 * CLOUDFLARE_ACCOUNT_ID in the process environment). Exit code 1 when the database cannot be read.
 */
import { releaseEnvOf } from "../src/lib/release-checks";
import type { ReleaseEnv } from "../src/lib/release-checks";
import { isEntry, runMain } from "./lib/staging-target";
import { d1Rows, releaseDatabases, wranglerRunner } from "./lib/release-target";
import type { Runner } from "./lib/release-target";

/** The one query: ids only, oldest first. Read-only. */
export const INVITED_SQL = "SELECT id FROM account WHERE status='invited' AND must_change_password=1 ORDER BY createdAt, id";

/** The report lines, or null when the database could not be read. Never more than the count and the ids. */
export async function invitedCount(run: Runner, env: ReleaseEnv, onError?: (message: string) => void): Promise<string[] | null> {
  const rows = await d1Rows(run, releaseDatabases(env).portal, env, INVITED_SQL, onError);
  if (rows === null) return null;
  const ids = rows.map(row => String(row.id));
  return [`Invited accounts still on the default password (${env}): ${ids.length}`, ...ids.map(id => `- ${id}`)];
}

if (isEntry(import.meta.url)) runMain(async () => {
  const env = releaseEnvOf(process.argv.slice(2));
  const lines = await invitedCount(wranglerRunner(), env, message => console.error(`The ${env} database could not be read: ${message}`));
  if (!lines) return 1;
  console.log(lines.join("\n"));
  return 0;
});
