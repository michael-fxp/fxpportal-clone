import { playerApi } from "@/server/portal-context";
import { db } from "@/server/db";
import { playerCheckinRoute } from "@/server/checkins";

/** Issue #265: the signed-in player answers their open check-in `{ games, minutes, news, needs }`. Players only; the account is the session's (a guardian's: the child they act for, the answer recorded as the guardian's). */
export async function POST(request: Request) {
  return playerApi(request, async user => playerCheckinRoute(request, { database: await db() }, user));
}
