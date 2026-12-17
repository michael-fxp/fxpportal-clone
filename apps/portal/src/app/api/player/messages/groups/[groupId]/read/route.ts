import { playerApi } from "@/server/portal-context";
import { db } from "@/server/db";
import { groupRouteDeps } from "@/server/chat";
import { groupReadRoute } from "@/server/group-messages";

/** Issue #375: the player has read the group; its bell notice closes. */
export async function POST(request: Request, { params }: { params: Promise<{ groupId: string }> }) {
  return playerApi(request, async user => groupReadRoute(request, await groupRouteDeps(await db(), request), user, (await params).groupId, "player"));
}
