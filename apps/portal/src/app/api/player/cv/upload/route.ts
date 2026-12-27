import { cvAi } from "@/server/cv-ai-runtime";
import { importOwnCv } from "@/server/cv-import";
import { cvAnswer, cvFailure, cvFiles, cvUser, readCvUpload } from "@/server/cv-routes";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { requireSameOrigin } from "@/server/security";

/**
 * Issue #235: "Upload my CV". The player's PDF prefills the FXP CV form; it never becomes the CV (issue #182 stays: every CV is made on the FXP template).
 * Answers the facts read from the PDF's text layer; a scan is refused with 422. Nothing is saved to the form and the CV status does not move. The session is checked before the body is read.
 */
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await cvUser(request, "player.self");
    return cvAnswer(await importOwnCv(await ghlConfig(), await db(), await cvFiles(), user, await readCvUpload(request), { ai: await cvAi() }));
  } catch (error) { return cvFailure(error, "player_cv_upload_failed", "Your CV could not be read. Fill in the form instead."); }
}
