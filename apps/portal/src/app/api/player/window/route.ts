import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { answerWindowRoute } from "@/server/player-windows";

/** Issue #141: the signed-in Double Window player sends the window they prefer next (`{ submissionId, window }`). A parent session is seen (allowParent) and refused (403). */
export async function POST(request: Request) {
  const current = await (await getAuth()).api.getSession({ headers: request.headers, allowParent: true });
  return answerWindowRoute(request, { database: await db() }, current?.user);
}
