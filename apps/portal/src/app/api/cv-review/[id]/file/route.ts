import { CONTACT_ID } from "@/server/own-contact";
import { readStaffCv, uploadCvAsAdmin } from "@/server/cv";
import { cvNotFound, serveCvFile } from "@/server/cv-files";
import { cvAnswer, cvFailure, cvFiles, cvMailDeps, cvUser, readCvUpload } from "@/server/cv-routes";
import { readCvVersion } from "@/server/cv-versions";
import { db } from "@/server/db";
import { requireSameOrigin } from "@/server/security";

/**
 * Opens the player's CV PDF for an admin (plan 0075); `?download=1` saves it instead (plan 0113).
 * Issue #182: `?version=<id>` serves an earlier stored version from `player_cv_versions`.
 * A player gets 403 here, whoever's ID is asked for.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await cvUser(request, "cv.review");
    const { id } = await params;
    if (!CONTACT_ID.test(id)) return cvNotFound();
    const database = await db(), staffCv = await readStaffCv(database, id);
    if (!staffCv) return cvNotFound();
    const url = new URL(request.url), versionId = url.searchParams.get("version");
    const row = versionId ? await readCvVersion(database, id, versionId) : staffCv;
    return await serveCvFile(await cvFiles(), row, { disposition: url.searchParams.get("download") === "1" ? "attachment" : "inline" });
  } catch (error) { return cvFailure(error, "cv_review_file_failed", "The CV could not be opened. Try again."); }
}

/**
 * The admin uploads the prepared PDF and the player is emailed (plan 0075). The session is checked before the body is read. A failed email does not undo the move.
 * Issue #164: for a portal CV, `?submission=<id>` is the submission the page loaded; a newer one is a 409 and nothing is sent.
 * Issue #360: `?heightChecked=1` is the tick "I've checked the height flag", needed when the CV's height is flagged.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireSameOrigin(request);
    const user = await cvUser(request, "cv.review"), { id } = await params;
    if (!CONTACT_ID.test(id)) return cvAnswer({ error: "CV not found." }, 404);
    const query = new URL(request.url).searchParams;
    return cvAnswer(await uploadCvAsAdmin(await db(), await cvFiles(), () => cvMailDeps(request), id, user.id, await readCvUpload(request), query.get("submission"), query.get("heightChecked") === "1"));
  } catch (error) { return cvFailure(error, "cv_review_upload_failed", "The PDF could not be uploaded. Try again."); }
}
