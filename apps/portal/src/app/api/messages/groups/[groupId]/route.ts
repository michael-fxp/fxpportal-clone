import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { groupRouteDeps } from "@/server/chat";
import { staffGroupRoute } from "@/server/group-messages";

type Context = { params: Promise<{ groupId: string }> };
const user = async (request: Request) => (await (await getAuth()).api.getSession({ headers: request.headers }))?.user;

/** Issue #375: one group for the team: the thread and the members. Admins and staff; messages_v2 only. */
export async function GET(request: Request, { params }: Context) {
  return staffGroupRoute(request, await groupRouteDeps(await db(), request), await user(request), (await params).groupId);
}
/** Posts `{ body }` in the group (admins and staff). */
export async function POST(request: Request, { params }: Context) {
  return staffGroupRoute(request, await groupRouteDeps(await db(), request), await user(request), (await params).groupId);
}
/** Renames `{ name }` or archives `{ archived }` the group (admins with messages.groups). */
export async function PATCH(request: Request, { params }: Context) {
  return staffGroupRoute(request, await groupRouteDeps(await db(), request), await user(request), (await params).groupId);
}
