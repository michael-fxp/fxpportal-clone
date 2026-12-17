import { playerApi } from "@/server/portal-context";
import { db } from "@/server/db";
import { groupRouteDeps } from "@/server/chat";
import { playerConversationsRoute } from "@/server/group-messages";

/** Issue #375: the signed-in player's mixed list: their thread with the FXP team and their groups. Players only; messages_v2 only. */
export async function GET(request: Request) {
  return playerApi(request, async user => playerConversationsRoute(request, await groupRouteDeps(await db(), request), user));
}
