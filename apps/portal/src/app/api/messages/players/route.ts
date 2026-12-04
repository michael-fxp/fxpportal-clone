import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { liveMessageDeps } from "@/server/chat";
import { playerSearchRoute } from "@/server/messages";

/** Issue #419: active players for the staff inbox's New message picker. Admins and staff; read only; messages_v2 on or off. */
export async function GET(request: Request) {
  const current = await (await getAuth()).api.getSession({ headers: request.headers });
  return playerSearchRoute(request, await liveMessageDeps(await db()), current?.user);
}
