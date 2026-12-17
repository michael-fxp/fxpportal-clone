import { playerApi } from "@/server/portal-context";
import { db } from "@/server/db";
import { playerAnswerRoute } from "@/server/opportunity-responses";
import { readOnlyRefusal } from "@/server/migrated-access";

/** Issue #267: the player answers a club's response (`{ answer: "interested" | "not_interested" }`) within the reply window (48 hours). The account is the session's, never the body's. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const database = await db();
  // Issue #502: a Paused or Completed migrated player cannot answer a club (409); Messages stays open.
  return playerApi(request, async user => await readOnlyRefusal(database, user?.id) ?? playerAnswerRoute(request, { database }, user, (await params).id));
}
