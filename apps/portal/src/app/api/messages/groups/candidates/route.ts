import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { groupRouteDeps } from "@/server/chat";
import { candidatesRoute } from "@/server/group-messages";

const user = async (request: Request) => (await (await getAuth()).api.getSession({ headers: request.headers }))?.user;

/** Issue #375: active players matching ?q= for the member picker, with whether each is in ?group= already. Admins with messages.groups; messages_v2 only. */
export async function GET(request: Request) {
  return candidatesRoute(request, await groupRouteDeps(await db(), request), await user(request));
}
