import { playerApi } from "@/server/portal-context";
import { db } from "@/server/db";
import { groupRouteDeps } from "@/server/chat";
import { deleteMessageRoute } from "@/server/group-messages";

/** Issue #375: the player deletes their own group message; it stays as "Message deleted". */
export async function DELETE(request: Request, { params }: { params: Promise<{ groupId: string; messageId: string }> }) {
  const { groupId, messageId } = await params;
  return playerApi(request, async user => deleteMessageRoute(request, await groupRouteDeps(await db(), request), user, groupId, messageId, "player"));
}
