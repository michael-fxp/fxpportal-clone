import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { liveMessageDeps } from "@/server/chat";
import { playerMessagesRoute } from "@/server/messages";

const user = async (request: Request) => (await (await getAuth()).api.getSession({ headers: request.headers }))?.user;

/** Issue #266: the signed-in player's own thread with the FXP team and their announcements. Players only; the account is the session's. */
export async function GET(request: Request) {
  return playerMessagesRoute(request, await liveMessageDeps(await db()), await user(request));
}
/** Sends `{ body }` (1 to 2,000 characters) to the FXP team. */
export async function POST(request: Request) {
  return playerMessagesRoute(request, await liveMessageDeps(await db()), await user(request));
}
