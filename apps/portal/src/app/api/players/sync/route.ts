import { appEnvironment } from "@/server/environment";
import { db } from "@/server/db";
import { importAdmin, importFailure } from "@/server/player-import";
import { lastSyncRun, runSync } from "@/server/player-sync";

const NO_STORE = { "cache-control": "no-store" };

/** The import page's "Last sync" card (plan 0083, PR C): the newest run, whether Sync now runs here (never on staging) and whether the nightly run is scheduled (production only). Admins only. */
export async function GET(request: Request) {
  try {
    await importAdmin(request, false);
    const environment = await appEnvironment();
    return Response.json({ lastRun: await lastSyncRun(await db()), syncAllowed: environment !== "staging", scheduled: environment === "production" }, { headers: NO_STORE });
  } catch (error) { return importFailure(error, "player_sync_state_failed", "The last sync could not be loaded. Try again."); }
}

/** Sync now: one run of the nightly sync, started by an admin (trigger `manual`). Admins only, same origin, never on staging. A failed run is still a 200 with its row. */
export async function POST(request: Request) {
  try {
    await importAdmin(request);
    return Response.json(await runSync(await db(), "manual"), { headers: NO_STORE });
  } catch (error) { return importFailure(error, "player_sync_manual_unhandled", "The sync could not be run. Try again."); }
}
