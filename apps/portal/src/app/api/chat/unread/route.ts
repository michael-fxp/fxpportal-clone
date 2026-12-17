import { playerApi } from "@/server/portal-context";
import { db } from "@/server/db";
import { groupRouteDeps } from "@/server/chat";
import { unreadRoute } from "@/server/group-messages";

/** Issue #533: the signed-in account's Messages badge count (staff: the team's; a player: their own). The live badge's light read; messages_v2 only. */
export async function GET(request: Request) {
  return playerApi(request, async user => unreadRoute(request, await groupRouteDeps(await db(), request), user));
}
