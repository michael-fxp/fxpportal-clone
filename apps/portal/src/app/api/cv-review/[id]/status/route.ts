import { CONTACT_ID } from "@/server/own-contact";
import { moveCvAsAdmin } from "@/server/cv";
import { afterApproveHook, cvAnswer, cvFailure, cvMailDeps, cvUser } from "@/server/cv-routes";
import { db } from "@/server/db";
import { requireSameOrigin } from "@/server/security";

/** An admin's move that needs no file (plan 0075): approve an own CV, fail its check with a note, or move a filled form to For Review. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireSameOrigin(request);
    const user = await cvUser(request, "cv.review"), { id } = await params;
    if (!CONTACT_ID.test(id)) return cvAnswer({ error: "CV not found." }, 404);
    return cvAnswer(await moveCvAsAdmin(await db(), () => cvMailDeps(request), id, user.id, await request.json().catch(() => undefined), await afterApproveHook(user.id).catch(() => undefined)));
  } catch (error) { return cvFailure(error, "cv_review_move_failed", "The CV could not be changed. Try again."); }
}
