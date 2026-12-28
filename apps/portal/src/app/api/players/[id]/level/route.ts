import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { GhlError, ghlConfig } from "@/server/ghl";
import { EditError, savePlayerLevel } from "@/server/player-edit";
import { workflowDenied } from "@/server/player-workflow";
import { requireSameOrigin } from "@/server/security";

const NO_STORE = { "cache-control": "no-store" };

/**
 * Issue #844: sets a player's level as a range, `{ from, to }` (equal for a single level). Admins only (`players.list`, as the Edit player save), same origin. GHL takes the
 * upper end first, then D1 the range and a `player.edited` row naming both ends (`savePlayerLevel`). 400 for From above To or a level not on the list, 404 for no such player,
 * 409 for an anonymised player, 503 when GHL fails (nothing saved), 503 when GHL took the level but D1 did not (save again).
 */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireSameOrigin(request);
    const current = await (await getAuth()).api.getSession({ headers: request.headers });
    const denied = workflowDenied(current?.user);
    if (denied) return denied;
    let body: unknown;
    try { body = await request.json(); } catch { return Response.json({ error: "Send the From and To levels." }, { status: 400, headers: NO_STORE }); }
    return Response.json(await savePlayerLevel(await ghlConfig(), await db(), { id: current!.user.id }, (await params).id, body), { headers: NO_STORE });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof EditError) return Response.json({ error: error.message, errors: error.errors }, { status: error.status, headers: NO_STORE });
    if (error instanceof GhlError) {
      console.error(JSON.stringify({ event: "player_level_ghl_failed", status: error.status }));
      return Response.json({ error: error.status === 413 ? error.message : "GHL could not be updated, so nothing was saved. Try again." }, { status: error.status === 413 ? 413 : 503, headers: NO_STORE });
    }
    console.error(JSON.stringify({ event: "player_level_failed" }));
    return Response.json({ error: "The level could not be saved. Try again." }, { status: 500, headers: NO_STORE });
  }
}
