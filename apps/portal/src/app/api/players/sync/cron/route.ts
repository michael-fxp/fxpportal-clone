import { appEnvironment } from "@/server/environment";
import { db } from "@/server/db";
import { IMPORTS_OFF_ON_STAGING } from "@/server/player-import";
import { cronAuthorized, runSync } from "@/server/player-sync";

const NO_STORE = { "cache-control": "no-store" };

/**
 * The nightly sync's entry (plan 0083, decision 10): called by the ghl-contact-sync cron Worker through its service binding, with the shared secret in `x-fxp-cron`.
 * No session and no same-origin check (there is no browser); a missing or wrong secret, or no SYNC_CRON_SECRET on this Worker, is refused at once (401).
 * The answer is the run row (no contact data): 200 for a done or skipped run, 502 for a failed one, so the cron Worker throws and logs it.
 * Staging answers 403 while plan 0081's staging data rules stay (plan 0083 PR A step 5); staging has no schedule anyway.
 * No host check: behind OpenNext, request.url is rebuilt from the Host header, which a service-binding call does not carry (checked locally: "https://undefined/...").
 */
export async function POST(request: Request) {
  if (!(await cronAuthorized(request))) return Response.json({ error: "Unauthorized." }, { status: 401, headers: NO_STORE });
  try {
    if ((await appEnvironment()) === "staging") return Response.json({ error: IMPORTS_OFF_ON_STAGING }, { status: 403, headers: NO_STORE });
    const run = await runSync(await db(), "cron");
    return Response.json(run, { status: run.status === "failed" ? 502 : 200, headers: NO_STORE });
  } catch {
    console.error(JSON.stringify({ event: "player_sync_cron_unhandled" }));
    return Response.json({ error: "The sync could not be run." }, { status: 500, headers: NO_STORE });
  }
}
