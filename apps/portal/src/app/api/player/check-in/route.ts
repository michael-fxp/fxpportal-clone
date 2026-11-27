import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { playerCheckinRoute } from "@/server/checkins";

/** Issue #265: the signed-in player answers their open check-in `{ games, minutes, news, needs }`. Players only; the account is the session's. */
export async function POST(request: Request) {
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  return playerCheckinRoute(request, { database: await db() }, current?.user);
}
