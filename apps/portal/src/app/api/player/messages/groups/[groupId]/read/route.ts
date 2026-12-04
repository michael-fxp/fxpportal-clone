import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { groupRouteDeps } from "@/server/chat";
import { groupReadRoute } from "@/server/group-messages";

const user = async (request: Request) => (await (await getAuth()).api.getSession({ headers: request.headers }))?.user;

/** Issue #375: the player has read the group; its bell notice closes. */
export async function POST(request: Request, { params }: { params: Promise<{ groupId: string }> }) {
  return groupReadRoute(request, await groupRouteDeps(await db(), request), await user(request), (await params).groupId, "player");
}
