import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { groupRouteDeps } from "@/server/chat";
import { groupsRoute } from "@/server/group-messages";

const user = async (request: Request) => (await (await getAuth()).api.getSession({ headers: request.headers }))?.user;

/** Issue #375: the active groups (admins and staff). messages_v2 only. */
export async function GET(request: Request) {
  return groupsRoute(request, await groupRouteDeps(await db(), request), await user(request));
}
/** Creates a group `{ name, accountIds? | audience? }` (admins with messages.groups). */
export async function POST(request: Request) {
  return groupsRoute(request, await groupRouteDeps(await db(), request, { mail: true }), await user(request));
}
