import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { GhlError, ghlConfig } from "@/server/ghl";
import { getPlayerDetail } from "@/server/player-detail";
import { EditError, savePlayerEdit } from "@/server/player-edit";
import { workflowDenied } from "@/server/player-workflow";
import { requireSameOrigin } from "@/server/security";
import { can } from "@/lib/permissions";

const NO_STORE = { "cache-control": "no-store" };

/** One player for the Player Detail page (plan 0068), by GHL contact ID. Admins only, read only (allowed under GHL_READ_ONLY: it only reads). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const current = await (await getAuth()).api.getSession({ headers: request.headers });
    if (!current?.user || current.user.status !== "active") return Response.json({ error: "Sign in required." }, { status: 401, headers: NO_STORE });
    if (!can(current.user, "players.list") || current.user.mustChangePassword) return Response.json({ error: "Not allowed." }, { status: 403, headers: NO_STORE });
    const detail = await getPlayerDetail(await ghlConfig(), await db(), (await params).id);
    if (!detail) return Response.json({ error: "Player not found." }, { status: 404, headers: NO_STORE });
    return Response.json(detail, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof GhlError) return Response.json({ error: error.message }, { status: error.status, headers: NO_STORE });
    console.error(JSON.stringify({ event: "player_detail_failed" }));
    return Response.json({ error: "The player could not be loaded." }, { status: 500, headers: NO_STORE });
  }
}

/**
 * The Edit player modal's save: `{ changes: { "<field key>": "value" } }`. Admins only (as Sync with GHL), same origin. Writes the changed fields to GHL, then the D1 copy
 * and a `player.edited` audit row. 400 with `errors` per field for bad values, 404 for no such player, 503 when GHL fails (nothing saved).
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireSameOrigin(request);
    const current = await (await getAuth()).api.getSession({ headers: request.headers });
    const denied = workflowDenied(current?.user);
    if (denied) return denied;
    let body: { changes?: unknown };
    try { body = await request.json() as { changes?: unknown }; } catch { return Response.json({ error: "Send the changes to save." }, { status: 400, headers: NO_STORE }); }
    const saved = await savePlayerEdit(await ghlConfig(), await db(), { id: current!.user.id }, (await params).id, body?.changes);
    return Response.json(saved, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof EditError) return Response.json({ error: error.message, errors: error.errors }, { status: error.status, headers: NO_STORE });
    if (error instanceof GhlError) {
      console.error(JSON.stringify({ event: "player_edit_ghl_failed", status: error.status }));
      return Response.json({ error: error.status === 413 ? error.message : "GHL could not be updated, so nothing was saved. Try again." }, { status: error.status === 413 ? 413 : 503, headers: NO_STORE });
    }
    console.error(JSON.stringify({ event: "player_edit_failed" }));
    return Response.json({ error: "The player could not be saved. Try again." }, { status: 500, headers: NO_STORE });
  }
}
