import { db } from "@/server/db";
import { cronAuthorized, runSync } from "@/server/player-sync";
import { syncAccountDeps } from "@/server/player-invite-runtime";
import { purgeOnHold } from "@/server/on-hold-purge";
import { cvFiles } from "@/server/cv-routes";

const NO_STORE = { "cache-control": "no-store" };

/**
 * The scheduled sync's entry (every 15 minutes in production since issue #502) (plan 0083, decision 10): called by the ghl-contact-sync cron Worker through its service binding, with the shared secret in `x-fxp-cron`.
 * No session and no same-origin check (there is no browser); a missing or wrong secret, or no SYNC_CRON_SECRET on this Worker, is refused at once (401).
 * The answer is the run row (no contact data): 200 for a done or skipped run, 502 for a failed one, so the cron Worker throws and logs it.
 * It runs on staging too (plan 0083 owner decision 3), though staging has no schedule, so only a manual call reaches it there.
 * No host check: behind OpenNext, request.url is rebuilt from the Host header, which a service-binding call does not carry (checked locally: "https://undefined/...").
 */
export async function POST(request: Request) {
  if (!(await cronAuthorized(request))) return Response.json({ error: "Unauthorized." }, { status: 401, headers: NO_STORE });
  try {
    const database = await db();
    const run = await runSync(database, "cron", undefined, await syncAccountDeps(database));
    // Issue #85: every run also anonymises on-hold registrations older than 180 days. A failure is logged and never fails the sync.
    try { console.log(JSON.stringify({ event: "on_hold_purged", count: await purgeOnHold(database, await cvFiles()) })); }
    catch { console.error(JSON.stringify({ event: "on_hold_purge_failed" })); }
    return Response.json(run, { status: run.status === "failed" ? 502 : 200, headers: NO_STORE });
  } catch {
    console.error(JSON.stringify({ event: "player_sync_cron_unhandled" }));
    return Response.json({ error: "The sync could not be run." }, { status: 500, headers: NO_STORE });
  }
}
