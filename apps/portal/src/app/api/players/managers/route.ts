import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { assignableManagers } from "@/server/player-manager";
import { can } from "@/lib/permissions";

/** Issue #356: the accounts that may manage a player (active admins and staff), for the Manager picker and the Manager filter. Same access as the Players list. */
export async function GET(request: Request) {
  try {
    const current = await (await getAuth()).api.getSession({ headers: request.headers });
    if (!current?.user || current.user.status !== "active") return Response.json({ error: "Sign in required." }, { status: 401 });
    if (!can(current.user, "players.list")) return Response.json({ error: "Not allowed." }, { status: 403 });
    return Response.json({ managers: await assignableManagers(await db()), me: current.user.id }, { headers: { "cache-control": "no-store" } });
  } catch {
    console.error(JSON.stringify({ event: "player_managers_failed" }));
    return Response.json({ error: "Managers could not be loaded." }, { status: 500 });
  }
}
