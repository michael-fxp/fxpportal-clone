/**
 * Read-only. The accounts that must still change their starting password: `must_change_password=1`, either invited (`status='invited'`) or active and reset by an admin
 * (`status='active'`). One made before issue #900 is on the shared default password; a later one has a password generated for it alone. Until v0.187.2 the shared default was
 * in the code and production showed it to signed-out visitors, so the owner decides from this list which accounts to re-invite or reset.
 *
 *   pnpm --filter @fxp/portal invited:count --env staging|production
 *
 * Prints the total, then the count per status with its account ids only: no email, no name, no other column. Needs wrangler signed in to the Cloudflare account (or
 * CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID in the process environment). Exit code 1 when the database cannot be read.
 */
import { releaseEnvOf } from "../src/lib/release-checks";
import type { ReleaseEnv } from "../src/lib/release-checks";
import { isEntry, runMain } from "./lib/staging-target";
import { d1Rows, releaseDatabases, wranglerRunner } from "./lib/release-target";
import type { Runner } from "./lib/release-target";

/** The statuses reported, in this order: an invited account, and an active one an admin reset. */
export const STATUSES = ["invited", "active"] as const;
/** The one query: status and id only, oldest first. Read-only. */
export const INVITED_SQL = "SELECT status, id FROM account WHERE must_change_password=1 AND status IN ('invited','active') ORDER BY createdAt, id";

/** The report lines, or null when the database could not be read. Never more than the counts and the ids. */
export async function invitedCount(run: Runner, env: ReleaseEnv, onError?: (message: string) => void): Promise<string[] | null> {
  const rows = await d1Rows(run, releaseDatabases(env).portal, env, INVITED_SQL, onError);
  if (rows === null) return null;
  const idsOf = (status: string) => rows.filter(row => row.status === status).map(row => String(row.id));
  return [
    `Accounts that must still change their starting password (${env}): ${rows.length}`,
    ...STATUSES.flatMap(status => { const ids = idsOf(status); return [`${status}: ${ids.length}`, ...ids.map(id => `- ${id}`)]; }),
  ];
}

if (isEntry(import.meta.url)) runMain(async () => {
  const env = releaseEnvOf(process.argv.slice(2));
  const lines = await invitedCount(wranglerRunner(), env, message => console.error(`The ${env} database could not be read: ${message}`));
  if (!lines) return 1;
  console.log(lines.join("\n"));
  return 0;
});
