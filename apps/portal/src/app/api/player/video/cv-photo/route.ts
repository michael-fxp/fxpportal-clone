import { CV_REQUIRED_MESSAGE, videoUnlocked } from "@/lib/video-gate";
import { readCv } from "@/server/cv";
import { cvFiles } from "@/server/cv-routes";
import { cvPhotoAsFootage } from "@/server/cv-photo-footage";
import { SETTING_UP, withOwnVideo } from "@/server/player-video-route";
import { readPlayerVideo } from "@/server/videos";
import { videoAnswer } from "@/server/videos-route";

/**
 * Issue #365: the player's CV photo as photo 1 of their footage (`cvPhotoAsFootage`). Same gate as the upload route: same origin, the signed-in player's own contact, and the
 * video step open. Answers `{ id, url, kind }` like an upload, or 404 when there is no CV photo to reuse. The file is only linked to the video when the form is sent.
 */
export async function POST(request: Request) {
  return withOwnVideo(request, async (own, actor, database) => {
    if (own.status !== "ready") return videoAnswer({ error: SETTING_UP }, 409);
    if (videoUnlocked(own.player, await readCv(database, own.contactId), await readPlayerVideo(database, own.contactId, actor.id)) === "cv_required") return videoAnswer({ error: CV_REQUIRED_MESSAGE }, 409);
    const photo = await cvPhotoAsFootage(await cvFiles(), database, own.contactId);
    return photo ? videoAnswer(photo) : videoAnswer({ error: "No CV photo to use." }, 404);
  });
}
