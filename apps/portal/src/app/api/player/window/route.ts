import { playerApi } from "@/server/portal-context";
import { db } from "@/server/db";
import { answerWindowRoute } from "@/server/player-windows";

/** Issue #141: the signed-in Double Window player sends the window they prefer next (`{ submissionId, window }`). A guardian answers for the child they act for (issue #605). */
export async function POST(request: Request) {
  return playerApi(request, async user => answerWindowRoute(request, { database: await db() }, user));
}
