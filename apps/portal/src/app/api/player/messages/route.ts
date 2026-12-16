import { playerApi } from "@/server/portal-context";
import { db } from "@/server/db";
import { liveMessageDeps } from "@/server/chat";
import { playerMessagesRoute } from "@/server/messages";

/** Issue #266: the signed-in player's own thread with the FXP team and their announcements. Players only; the account is the session's. */
export async function GET(request: Request) {
  return playerApi(request, async user => playerMessagesRoute(request, await liveMessageDeps(await db()), user));
}
/** Sends `{ body }` (1 to 2,000 characters) to the FXP team. */
export async function POST(request: Request) {
  return playerApi(request, async user => playerMessagesRoute(request, await liveMessageDeps(await db()), user));
}
