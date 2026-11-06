import { uploadOwnCv } from "@/server/cv";
import { cvAnswer, cvFailure, cvFiles, cvUser, readCvUpload } from "@/server/cv-routes";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { requireSameOrigin } from "@/server/security";

/** The player uploads their own CV for the quick check (plan 0075). PDF only. The session is checked before the body is read. */
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await cvUser(request, "player");
    return cvAnswer(await uploadOwnCv(await ghlConfig(), await db(), await cvFiles(), user, await readCvUpload(request)));
  } catch (error) { return cvFailure(error, "player_cv_upload_failed", "Your CV could not be uploaded. Try again."); }
}
