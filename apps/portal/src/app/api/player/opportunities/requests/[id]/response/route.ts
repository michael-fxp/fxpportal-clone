import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { playerAnswerRoute } from "@/server/opportunity-responses";

/** Issue #267: the player answers a club's response (`{ answer: "interested" | "not_interested" }`) within 24 hours. The account is the session's, never the body's. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  return playerAnswerRoute(request, { database: await db() }, current?.user as { id: string; role: string; status: string } | undefined, (await params).id);
}
