import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { groupRouteDeps } from "@/server/chat";
import { unreadRoute } from "@/server/group-messages";

const user = async (request: Request) => (await (await getAuth()).api.getSession({ headers: request.headers }))?.user;

/** Issue #533: the signed-in account's Messages badge count (staff: the team's; a player: their own). The live badge's light read; messages_v2 only. */
export async function GET(request: Request) {
  return unreadRoute(request, await groupRouteDeps(await db(), request), await user(request));
}
