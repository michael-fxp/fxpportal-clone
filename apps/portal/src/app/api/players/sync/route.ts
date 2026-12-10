import { appEnvironment } from "@/server/environment";
import { db } from "@/server/db";
import { importAdmin, importFailure } from "@/server/player-import";
import { lastSyncRun, runSync } from "@/server/player-sync";
import { syncAccountDeps } from "@/server/player-invite-runtime";

const NO_STORE = { "cache-control": "no-store" };

/** The import page's "Last sync" card (plan 0083, PR C): the newest run, and whether the 15-minute run is scheduled (production only). Admins only. */
export async function GET(request: Request) {
  try {
    await importAdmin(request, false);
    return Response.json({ lastRun: await lastSyncRun(await db()), scheduled: (await appEnvironment()) === "production" }, { headers: NO_STORE });
  } catch (error) { return importFailure(error, "player_sync_state_failed", "The last sync could not be loaded. Try again."); }
}

/** Sync now: one run of the scheduled sync, started by an admin (trigger `manual`). Admins only, same origin; staging too (owner decision 3). A failed run is still a 200 with its row. */
export async function POST(request: Request) {
  try {
    await importAdmin(request);
    const database = await db();
    return Response.json(await runSync(database, "manual", undefined, await syncAccountDeps(database)), { headers: NO_STORE });
  } catch (error) { return importFailure(error, "player_sync_manual_unhandled", "The sync could not be run. Try again."); }
}
