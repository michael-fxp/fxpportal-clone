import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { getPlayerDetail } from "@/server/player-detail";
import { saveWindowDatesRoute } from "@/server/player-windows";

/**
 * Issue #141: an admin sets a Double Window registration's "First window ends on" and "Program ends on" on /players/<contact id> (`{ submissionId, firstWindowEndsOn, programEndsOn }`).
 * A contact with no registration is looked up as /players/[id] does: unknown is 404, a GHL-only player is 400 (not eligible). A parent session is seen and refused (403).
 */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const current = await (await getAuth()).api.getSession({ headers: request.headers, allowParent: true });
  const database = await db();
  const contactKnown = async (contactId: string) => !!(await getPlayerDetail(await ghlConfig(), database, contactId));
  return saveWindowDatesRoute(request, { database, contactKnown }, current?.user, (await params).id);
}
