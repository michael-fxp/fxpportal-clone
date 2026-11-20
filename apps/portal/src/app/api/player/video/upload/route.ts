import { CV_REQUIRED_MESSAGE, videoUnlocked } from "@/lib/video-gate";
import { readCv } from "@/server/cv";
import { withinRateLimit } from "@/server/onboarding";
import { readPlayerVideo } from "@/server/videos";
import { cvFiles } from "@/server/cv-routes";
import { SETTING_UP, withOwnVideo } from "@/server/player-video-route";
import { storeFootage } from "@/server/video-files";
import { videoAnswer } from "@/server/videos-route";

const UPLOAD_RATE_LIMIT = 60;

/**
 * One photo or clip of the player's own (issue #88): the raw file is the body and its type the `content-type`. Same origin, a signed-in player and the rate limit come before the body is read;
 * the contact is the session's, never the URL's. Answers `{ id, url, kind }`; the file is only linked to the video when the form is sent.
 */
export async function POST(request: Request) {
  return withOwnVideo(request, async (own, actor, database) => {
    if (own.status !== "ready") return videoAnswer({ error: SETTING_UP }, 409);
    // Issue #164: checked before any R2 write. A player with a video row can still upload replacement footage.
    if (videoUnlocked(own.player, await readCv(database, own.contactId), await readPlayerVideo(database, own.contactId, actor.id)) === "cv_required") return videoAnswer({ error: CV_REQUIRED_MESSAGE }, 409);
    return videoAnswer(await storeFootage(await cvFiles(), own.contactId, request));
  }, async (actor, database) => (await withinRateLimit(database, actor.id, Date.now(), "player-video-upload", UPLOAD_RATE_LIMIT) ? undefined : videoAnswer({ error: "Too many uploads. Try again later." }, 429)));
}
