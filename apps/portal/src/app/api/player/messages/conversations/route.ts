import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { groupRouteDeps } from "@/server/chat";
import { playerConversationsRoute } from "@/server/group-messages";

const user = async (request: Request) => (await (await getAuth()).api.getSession({ headers: request.headers }))?.user;

/** Issue #375: the signed-in player's mixed list: their thread with the FXP team and their groups. Players only; messages_v2 only. */
export async function GET(request: Request) {
  return playerConversationsRoute(request, await groupRouteDeps(await db(), request), await user(request));
}
