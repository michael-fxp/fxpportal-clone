import { db } from "@/server/db";
import { saveNextWindow } from "@/server/next-window-admin";
import { sessionUser } from "@/server/session-user";

/** Issue #794: an admin sets whether the player counts as placed and their own next-window price, on /players/<contact id>. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return saveNextWindow(request, { database: await db() }, await sessionUser(request), (await params).id);
}
