import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { liveMessageDeps } from "@/server/chat";
import { playerReadRoute } from "@/server/messages";

/** Issue #266: the player has read their own thread and announcements. */
export async function POST(request: Request) {
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  return playerReadRoute(request, await liveMessageDeps(await db()), current?.user);
}
