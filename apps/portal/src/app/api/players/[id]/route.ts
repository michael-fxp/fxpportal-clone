import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { GhlError, ghlConfig } from "@/server/ghl";
import { getPlayerDetail } from "@/server/player-detail";

const NO_STORE = { "cache-control": "no-store" };

/** One player for the Player Detail page (plan 0068), by GHL contact ID. Admins only, read only (allowed under GHL_READ_ONLY: it only reads). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const current = await (await getAuth()).api.getSession({ headers: request.headers });
    if (!current?.user || current.user.status !== "active") return Response.json({ error: "Sign in required." }, { status: 401, headers: NO_STORE });
    if (current.user.role !== "admin" || current.user.mustChangePassword) return Response.json({ error: "Not allowed." }, { status: 403, headers: NO_STORE });
    const detail = await getPlayerDetail(await ghlConfig(), await db(), (await params).id);
    if (!detail) return Response.json({ error: "Player not found." }, { status: 404, headers: NO_STORE });
    return Response.json(detail, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof GhlError) return Response.json({ error: error.message }, { status: error.status, headers: NO_STORE });
    console.error(JSON.stringify({ event: "player_detail_failed" }));
    return Response.json({ error: "The player could not be loaded." }, { status: 500, headers: NO_STORE });
  }
}
