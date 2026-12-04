import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { liveMessageDeps } from "@/server/chat";
import { inboxRoute } from "@/server/messages";

/** Issue #266: the team's inbox of player threads, unread first. Admins and staff. */
export async function GET(request: Request) {
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  return inboxRoute(request, await liveMessageDeps(await db()), current?.user);
}
