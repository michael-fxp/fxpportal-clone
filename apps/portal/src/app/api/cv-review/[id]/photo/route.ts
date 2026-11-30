import { CONTACT_ID } from "@/server/own-contact";
import { cvPhotoNotFound, serveCvPhoto, submittedPhotoKey } from "@/server/cv-answers";
import { readStaffCv } from "@/server/cv";
import { cvFailure, cvFiles, cvUser } from "@/server/cv-routes";
import { db } from "@/server/db";

/** Download photo (issue #164): the photo in the submitted answers, as a download. Admins only, through `readStaffCv`, so a held player is a 404. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await cvUser(request, "cv.review");
    const { id } = await params, database = await db();
    if (!CONTACT_ID.test(id) || !(await readStaffCv(database, id))) return cvPhotoNotFound();
    return await serveCvPhoto(await cvFiles(), await submittedPhotoKey(database, id), { download: "cv-photo" });
  } catch (error) { return cvFailure(error, "cv_review_photo_failed", "The photo could not be opened. Try again."); }
}
