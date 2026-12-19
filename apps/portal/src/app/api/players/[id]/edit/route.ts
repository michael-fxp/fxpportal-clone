import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { GhlError, ghlConfig } from "@/server/ghl";
import { getPlayerEditState } from "@/server/player-detail";
import { workflowDenied } from "@/server/player-workflow";

const NO_STORE = { "cache-control": "no-store" };

/**
 * Issue #659: the Edit player modal's form for one player, for the Players table (the page has it in its own data). Admins only, the same guard as the save (`workflowDenied`).
 * `{ name, edit, guardian }`; 404 for no such player, 409 for a player with no GHL contact to save to (portal only). Read only: nothing is written.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const current = await (await getAuth()).api.getSession({ headers: request.headers });
    const denied = workflowDenied(current?.user);
    if (denied) return denied;
    const state = await getPlayerEditState(await ghlConfig(), await db(), (await params).id);
    if (!state) return Response.json({ error: "Player not found." }, { status: 404, headers: NO_STORE });
    if (!state.edit) return Response.json({ error: "The player is not in GHL yet, so it cannot be edited." }, { status: 409, headers: NO_STORE });
    return Response.json(state, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof GhlError) return Response.json({ error: error.message }, { status: error.status, headers: NO_STORE });
    console.error(JSON.stringify({ event: "player_edit_form_failed" }));
    return Response.json({ error: "The form could not be loaded. Try again." }, { status: 500, headers: NO_STORE });
  }
}
