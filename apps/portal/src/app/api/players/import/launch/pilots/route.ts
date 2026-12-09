import { db } from "@/server/db";
import { launchPilotList } from "@/server/launch";
import { importAdmin, importFailure } from "@/server/player-import";

/** Issue #503: the Pilot pick list on the Player import page, every imported player with their tick (ticked first). Admins only. Tick through PUT /api/players/[id]/pilot. */
export async function GET(request: Request) {
  try {
    await importAdmin(request, false);
    return Response.json({ players: await launchPilotList(await db()) }, { headers: { "cache-control": "no-store" } });
  } catch (error) { return importFailure(error, "launch_pilots_unhandled", "The pilot list could not be loaded. Try again."); }
}
