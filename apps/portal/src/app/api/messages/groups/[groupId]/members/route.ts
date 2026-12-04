import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { groupRouteDeps } from "@/server/chat";
import { membersRoute } from "@/server/group-messages";

type Context = { params: Promise<{ groupId: string }> };
const user = async (request: Request) => (await (await getAuth()).api.getSession({ headers: request.headers }))?.user;

/** Issue #375: adds players `{ accountIds } | { audience }` (admins with messages.groups; at most 200 per group). */
export async function POST(request: Request, { params }: Context) {
  return membersRoute(request, await groupRouteDeps(await db(), request, { mail: true }), await user(request), (await params).groupId);
}
/** Mutes or unmutes `{ accountId, muted }` (admins and staff). */
export async function PATCH(request: Request, { params }: Context) {
  return membersRoute(request, await groupRouteDeps(await db(), request), await user(request), (await params).groupId);
}
/** Removes ?accountId= (admins with messages.groups): the player loses all access, history included. */
export async function DELETE(request: Request, { params }: Context) {
  return membersRoute(request, await groupRouteDeps(await db(), request), await user(request), (await params).groupId);
}
