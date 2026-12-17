import { db } from "@/server/db";
import { recordFilmingGuide } from "@/server/filming-guide";
import { playerApi } from "@/server/portal-context";
import { readOnlyRefusal } from "@/server/migrated-access";

/** Issue #228: the player ticked "I've watched this and understand what to send" after the filming guide played to the end. Own account only; idempotent. */
export async function POST(request: Request) {
  const database = await db();
  // Issue #502: a Paused or Completed migrated player's footage is read-only (409).
  return playerApi(request, async user => await readOnlyRefusal(database, user?.id) ?? recordFilmingGuide(request, { database }, user));
}
