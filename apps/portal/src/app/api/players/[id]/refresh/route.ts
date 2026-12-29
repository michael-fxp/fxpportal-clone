import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { GhlError, ghlConfig } from "@/server/ghl";
import { refreshPlayer } from "@/server/ghl-copy";
import { CONTACT_ID } from "@/server/own-contact";
import { workflowDenied } from "@/server/player-workflow";
import { requireSameOrigin } from "@/server/security";

const NO_STORE = { "cache-control": "no-store" };

/**
 * Sync with GHL (plan 0084, named Refresh from GHL until the header moved): records a `player.synced` audit row for the activity.
 * Refresh (plan 0084): re-reads one player's contact live from GHL and rewrites its D1 copy, names, email and list columns, never its status.
 * Admins only, same origin. 404 when D1 has no such player or GHL has no such player-type contact; 409 for an anonymised player; 503 when GHL fails. In each case nothing is written.
 * GHL is only read, so this runs on staging too.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireSameOrigin(request);
    const current = await (await getAuth()).api.getSession({ headers: request.headers });
    const denied = workflowDenied(current?.user);
    if (denied) return denied;
    const id = (await params).id;
    if (!CONTACT_ID.test(id)) return Response.json({ error: "Player not found." }, { status: 404, headers: NO_STORE });
    const result = await refreshPlayer(await ghlConfig(), await db(), id, { id: current!.user.id });
    if (result === "missing") return Response.json({ error: "Player not found." }, { status: 404, headers: NO_STORE });
    return Response.json(result, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof GhlError) {
      console.error(JSON.stringify({ event: "player_refresh_ghl_failed", status: error.status }));
      // A contact too large to copy, an anonymised player.
      const said = error.upstream === undefined && (error.status === 413 || error.status === 409);
      return Response.json({ error: said ? error.message : "GHL could not be read, so nothing was changed. Try again." }, { status: said ? error.status : 503, headers: NO_STORE });
    }
    console.error(JSON.stringify({ event: "player_refresh_failed" }));
    return Response.json({ error: "The player could not be refreshed. Try again." }, { status: 500, headers: NO_STORE });
  }
}
