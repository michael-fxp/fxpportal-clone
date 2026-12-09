import { CONTACT_ID } from "@/server/own-contact";
import { declineCvUpdate } from "@/server/cv";
import { cvAnswer, cvFailure, cvUser } from "@/server/cv-routes";
import { db } from "@/server/db";
import { requireSameOrigin } from "@/server/security";

/** Issue #490: staff decline a live player's open CV update request with a note `{ note }` (`cv.review`, same origin). The CV does not change; the player gets the note in-app. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireSameOrigin(request);
    const user = await cvUser(request, "cv.review"), { id } = await params;
    if (!CONTACT_ID.test(id)) return cvAnswer({ error: "CV not found." }, 404);
    return cvAnswer(await declineCvUpdate(await db(), id, user.id, await request.json().catch(() => undefined)));
  } catch (error) { return cvFailure(error, "cv_update_decline_failed", "The request could not be closed. Try again."); }
}
