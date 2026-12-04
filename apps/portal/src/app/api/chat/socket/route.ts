import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { groupRouteDeps } from "@/server/chat";
import { socketRoute } from "@/server/group-messages";

const user = async (request: Request) => (await (await getAuth()).api.getSession({ headers: request.headers }))?.user;

/** Issue #375: a short-lived signed ticket for one conversation's live room (staff and players; messages_v2 only). The Worker entry (worker.ts) forwards the WebSocket upgrade with it. */
export async function GET(request: Request) {
  return socketRoute(request, await groupRouteDeps(await db(), request), await user(request));
}
