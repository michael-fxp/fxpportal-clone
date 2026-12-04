import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { liveMessageDeps } from "@/server/chat";
import { staffThreadRoute } from "@/server/messages";

type Context = { params: Promise<{ accountId: string }> };
const user = async (request: Request) => (await (await getAuth()).api.getSession({ headers: request.headers }))?.user;

/** Issue #266: one player's thread for the team. Admins and staff; an unknown or non-player account is 404. */
export async function GET(request: Request, { params }: Context) {
  return staffThreadRoute(request, await liveMessageDeps(await db()), await user(request), (await params).accountId);
}
/** Replies `{ body }` as the FXP team. */
export async function POST(request: Request, { params }: Context) {
  return staffThreadRoute(request, await liveMessageDeps(await db()), await user(request), (await params).accountId);
}
