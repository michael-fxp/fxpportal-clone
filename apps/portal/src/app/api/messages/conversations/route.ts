import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { groupRouteDeps } from "@/server/chat";
import { staffConversationsRoute } from "@/server/group-messages";

const user = async (request: Request) => (await (await getAuth()).api.getSession({ headers: request.headers }))?.user;

/** Issue #375: the team's one mixed list of player threads and groups (?archived=1: archived groups). Admins and staff; messages_v2 only. */
export async function GET(request: Request) {
  return staffConversationsRoute(request, await groupRouteDeps(await db(), request), await user(request));
}
