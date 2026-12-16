import { playerApi } from "@/server/portal-context";
import { db } from "@/server/db";
import { groupRouteDeps } from "@/server/chat";
import { socketRoute } from "@/server/group-messages";

/** Issue #375: a short-lived signed ticket for one conversation's live room (staff and players; messages_v2 only). The Worker entry (worker.ts) forwards the WebSocket upgrade with it. */
export async function GET(request: Request) {
  return playerApi(request, async user => socketRoute(request, await groupRouteDeps(await db(), request), user));
}
