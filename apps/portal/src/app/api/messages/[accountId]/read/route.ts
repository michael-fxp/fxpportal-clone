import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { liveMessageDeps } from "@/server/chat";
import { staffReadRoute } from "@/server/messages";

/** Issue #266: the team has read this player's thread. */
export async function POST(request: Request, { params }: { params: Promise<{ accountId: string }> }) {
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  return staffReadRoute(request, await liveMessageDeps(await db()), current?.user, (await params).accountId);
}
