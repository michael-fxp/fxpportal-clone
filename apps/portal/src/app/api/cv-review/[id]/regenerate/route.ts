import { cvCan, cvFlow } from "@/lib/cv";
import { readCvAnswers } from "@/lib/cv-answers";
import { CvError, readStaffCv } from "@/server/cv";
import { readAnswersRow } from "@/server/cv-answers";
import { cvAnswer, cvFailure, cvFiles, cvUser } from "@/server/cv-routes";
import { generateAndStoreFxpCv } from "@/server/cv-versions";
import { db } from "@/server/db";
import { CONTACT_ID } from "@/server/own-contact";
import { requireSameOrigin } from "@/server/security";

/**
 * Issue #182: Admin regenerates the FXP-branded CV PDF from the player's submitted answers and latest approved highlight video link.
 * Creates a new version row, replaces `player_cvs.file_key` everywhere, and keeps earlier versions in `player_cv_versions`.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireSameOrigin(request);
    const user = await cvUser(request, "cv.review"), { id } = await params;
    if (!CONTACT_ID.test(id)) return cvAnswer({ error: "CV not found." }, 404);
    const database = await db(), row = await readStaffCv(database, id);
    if (!row) return cvAnswer({ error: "CV not found." }, 404);
    const answersRow = await readAnswersRow(database, id);
    if (!answersRow?.submitted_answers) throw new CvError("No submitted CV answers found for this player.", 409);
    // The lifecycle table says when the menu offers Regenerate (issue #653); the page's button is not the only guard.
    if (!cvCan("admin", row.status, cvFlow(answersRow.portal_flow === 1), "regenerate")) throw new CvError("This CV cannot be regenerated in its current status. Reload the page.", 409);
    const files = await cvFiles();
    if (!files) throw new CvError("CV storage is not configured right now.", 503);
    const version = await generateAndStoreFxpCv(database, files, {
      contactId: id,
      answers: readCvAnswers(answersRow.submitted_answers),
      actorId: user.id,
      trigger: "admin_regenerate",
      expectedFileKey: row.file_key,
    });
    // Null: the CV's file changed since this request read it (an upload, or another regeneration), so nothing was replaced.
    if (!version) throw new CvError("The CV changed while it was being made. Reload the page and try again.", 409);
    return cvAnswer({ ok: true, version });
  } catch (error) { return cvFailure(error, "cv_review_regenerate_failed", "The CV could not be regenerated. Try again."); }
}
