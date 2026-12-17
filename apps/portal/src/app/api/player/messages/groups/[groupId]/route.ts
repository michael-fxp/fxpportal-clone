import { playerApi } from "@/server/portal-context";
import { db } from "@/server/db";
import { groupRouteDeps } from "@/server/chat";
import { playerGroupRoute } from "@/server/group-messages";

type Context = { params: Promise<{ groupId: string }> };

/** Issue #375: a group the signed-in player is a member of (any other id is 404). messages_v2 only. */
export async function GET(request: Request, { params }: Context) {
  return playerApi(request, async user => playerGroupRoute(request, await groupRouteDeps(await db(), request), user, (await params).groupId));
}
/** Posts `{ body }`: refused when muted (403) or when it shares contact details (400). */
export async function POST(request: Request, { params }: Context) {
  return playerApi(request, async user => playerGroupRoute(request, await groupRouteDeps(await db(), request), user, (await params).groupId));
}
