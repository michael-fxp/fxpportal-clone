import { appEnvironment } from "@/server/environment";
import { db } from "@/server/db";
import { importAdmin, importFailure, seedState } from "@/server/player-import";

/** The import page's state (plan 0083): whether the seed was applied, by whom and when, and whether imports run here (never on staging). Admins only. */
export async function GET(request: Request) {
  try {
    await importAdmin(request, false);
    const seed = await seedState(await db());
    return Response.json({ seeded: !!seed, seed, importsAllowed: (await appEnvironment()) !== "staging" }, { headers: { "cache-control": "no-store" } });
  } catch (error) { return importFailure(error, "player_import_state_failed", "The import could not be loaded. Try again."); }
}
