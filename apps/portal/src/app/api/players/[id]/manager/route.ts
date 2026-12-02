import { z } from "zod";
import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { ManagerError, setPlayerManager } from "@/server/player-manager";
import { workflowDenied } from "@/server/player-workflow";
import { requireSameOrigin } from "@/server/security";

const NO_STORE = { "cache-control": "no-store" };
const body = z.object({ managerAccountId: z.string().min(1).max(120).nullable() }).strict();

/**
 * Issue #356: set or clear a player's Manager, `{ managerAccountId: string | null }`. Admins only (`players.list`; staff, closers, partners and players get 403, no session 401),
 * same origin. 400 for an account that is not an active admin or staff, 404 for no such player, 409 for a registration (a manager is set after approval).
 * Answers `{ manager }` (`{ id, name }` or null). Each change writes one `player.manager_set` audit row.
 */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireSameOrigin(request);
    const current = await (await getAuth()).api.getSession({ headers: request.headers });
    const denied = workflowDenied(current?.user);
    if (denied) return denied;
    const input = body.safeParse(await request.json().catch(() => undefined));
    if (!input.success) return Response.json({ error: "Send the manager's account, or null to clear it." }, { status: 400, headers: NO_STORE });
    const { manager } = await setPlayerManager(await db(), current!.user.id, (await params).id, input.data.managerAccountId);
    return Response.json({ manager }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ManagerError) return Response.json({ error: error.message }, { status: error.status, headers: NO_STORE });
    console.error(JSON.stringify({ event: "player_manager_set_failed" }));
    return Response.json({ error: "The manager could not be saved. Try again." }, { status: 500, headers: NO_STORE });
  }
}
