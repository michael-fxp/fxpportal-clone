import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { groupRouteDeps } from "@/server/chat";
import { deleteMessageRoute } from "@/server/group-messages";

const user = async (request: Request) => (await (await getAuth()).api.getSession({ headers: request.headers }))?.user;

/** Issue #375: the player deletes their own group message; it stays as "Message deleted". */
export async function DELETE(request: Request, { params }: { params: Promise<{ groupId: string; messageId: string }> }) {
  const { groupId, messageId } = await params;
  return deleteMessageRoute(request, await groupRouteDeps(await db(), request), await user(request), groupId, messageId, "player");
}
