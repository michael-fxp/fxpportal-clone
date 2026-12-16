import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { playerAnswerRoute } from "@/server/opportunity-responses";
import { readOnlyRefusal } from "@/server/migrated-access";

/** Issue #267: the player answers a club's response (`{ answer: "interested" | "not_interested" }`) within the reply window (48 hours). The account is the session's, never the body's. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const current = await (await getAuth()).api.getSession({ headers: request.headers }), database = await db();
  // Issue #502: a Paused or Completed migrated player cannot answer a club (409); Messages stays open.
  return await readOnlyRefusal(database, current?.user.id)
    ?? playerAnswerRoute(request, { database }, current?.user as { id: string; role: string; status: string } | undefined, (await params).id);
}
