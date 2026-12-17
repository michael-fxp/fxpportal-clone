import { playerApi } from "@/server/portal-context";
import { db } from "@/server/db";
import { liveMessageDeps } from "@/server/chat";
import { playerReadRoute } from "@/server/messages";

/** Issue #266: the player has read their own thread and announcements. */
export async function POST(request: Request) {
  return playerApi(request, async user => playerReadRoute(request, await liveMessageDeps(await db()), user));
}
