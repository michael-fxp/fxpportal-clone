import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { playerReadRoute } from "@/server/messages";

/** Issue #266: the player has read their own thread and announcements. */
export async function POST(request: Request) {
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  return playerReadRoute(request, { database: await db() }, current?.user);
}
