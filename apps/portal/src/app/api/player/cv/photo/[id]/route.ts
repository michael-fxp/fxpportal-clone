import { ownCvPhotoKey, serveCvPhoto } from "@/server/cv-answers";
import { cvFailure, cvFiles, cvUser } from "@/server/cv-routes";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";

/** The player's own CV photo, for the form's preview (issue #164). The folder is the session's contact, so another player's id is a 404. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await cvUser(request, "player.self");
    return await serveCvPhoto(await cvFiles(), await ownCvPhotoKey(await ghlConfig(), await db(), user, (await params).id));
  } catch (error) { return cvFailure(error, "player_cv_photo_read_failed", "Your photo could not be opened. Try again."); }
}
