import { CONTACT_ID } from "@/server/own-contact";
import { serveUploadedCv } from "@/server/cv-import";
import { cvNotFound } from "@/server/cv-files";
import { cvFailure, cvFiles, cvUser } from "@/server/cv-routes";
import { db } from "@/server/db";

/**
 * Issue #235: the CV the player uploaded to prefill their form, for an admin only (owner decision 5). Never a partner, never public, and not the player: a player gets 403 here,
 * whoever's ID is asked for, and no player route serves it. It is not the CV: the partner and redacted paths read only `cv/` keys, never `cv-upload/`.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await cvUser(request, "cv.review");
    const { id } = await params;
    if (!CONTACT_ID.test(id)) return cvNotFound();
    return await serveUploadedCv(await db(), await cvFiles(), id);
  } catch (error) { return cvFailure(error, "cv_review_upload_file_failed", "The uploaded CV could not be opened. Try again."); }
}
