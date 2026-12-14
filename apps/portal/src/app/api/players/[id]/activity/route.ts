import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { GhlError, ghlConfig } from "@/server/ghl";
import { playerActivityFeed } from "@/server/player-detail";
import { can } from "@/lib/permissions";

const NO_STORE = { "cache-control": "no-store" };

/**
 * Issue #538 (PRD #535, AC 7): the staff activity feed of one player, fetched when the Player Detail page's Activity tab or Recent Activity card opens, not with the page.
 * The same access as the full page and GET /api/players/<id> (`players.list`). Read only; the profile is the D1 copy (GHL live only with no copy).
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const current = await (await getAuth()).api.getSession({ headers: request.headers });
    if (!current?.user || current.user.status !== "active") return Response.json({ error: "Sign in required." }, { status: 401, headers: NO_STORE });
    if (!can(current.user, "players.list") || current.user.mustChangePassword) return Response.json({ error: "Not allowed." }, { status: 403, headers: NO_STORE });
    const activity = await playerActivityFeed(await ghlConfig(), await db(), (await params).id);
    if (!activity) return Response.json({ error: "Player not found." }, { status: 404, headers: NO_STORE });
    return Response.json({ activity }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof GhlError) return Response.json({ error: error.message }, { status: error.status, headers: NO_STORE });
    console.error(JSON.stringify({ event: "player_activity_failed" }));
    return Response.json({ error: "The activity could not be loaded." }, { status: 500, headers: NO_STORE });
  }
}
