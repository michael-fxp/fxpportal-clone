import { CONTACT_ID } from "@/server/own-contact";
import { replaceApprovedCv } from "@/server/cv";
import { afterApproveHook, cvAnswer, cvFailure, cvFiles, cvMailDeps, cvUser, readCvUpload } from "@/server/cv-routes";
import { db } from "@/server/db";
import { requireSameOrigin } from "@/server/security";

/**
 * Issue #490: Replace approved CV on a live player's open update request (`cv.review`, same origin, one PDF). The CV stays approved; the old file is kept as a version, the
 * request closes as done, and the player gets a bell notice and "Your CV was updated" through the mail guard. 409 when no request is open or the CV is not approved.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireSameOrigin(request);
    const user = await cvUser(request, "cv.review"), { id } = await params;
    if (!CONTACT_ID.test(id)) return cvAnswer({ error: "CV not found." }, 404);
    return cvAnswer(await replaceApprovedCv(await db(), await cvFiles(), () => cvMailDeps(request), id, user.id, await readCvUpload(request), await afterApproveHook(user.id).catch(() => undefined)));
  } catch (error) { return cvFailure(error, "cv_update_replace_failed", "The CV could not be replaced. Try again."); }
}
