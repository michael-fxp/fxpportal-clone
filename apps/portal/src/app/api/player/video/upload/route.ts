import { CLIPS_MAX, PHOTOS_MAX } from "@/lib/video";
import { withinRateLimit } from "@/server/onboarding";
import { cvFiles } from "@/server/cv-routes";
import { SETTING_UP, withOwnVideo } from "@/server/player-video-route";
import { storeFootage } from "@/server/video-files";
import { videoAnswer } from "@/server/videos-route";

/** Uploads an hour: a full send (issue #820: 80 clips and 3 photos), and every file once more for the ones that fail or are replaced. */
const UPLOAD_RATE_LIMIT = 2 * (CLIPS_MAX + PHOTOS_MAX);

/**
 * One photo or clip of the player's own (issue #88): the raw file is the body and its type the `content-type`. Same origin, a signed-in player and the rate limit come before the body is read;
 * the contact is the session's, never the URL's. Answers `{ id, url, kind }`; the file is only linked to the video when the form is sent.
 */
export async function POST(request: Request) {
  return withOwnVideo(request, async own => {
    if (own.status !== "ready") return videoAnswer({ error: SETTING_UP }, 409);
    return videoAnswer(await storeFootage(await cvFiles(), own.contactId, request));
  }, async (actor, database) => (await withinRateLimit(database, actor.id, Date.now(), "player-video-upload", UPLOAD_RATE_LIMIT) ? undefined : videoAnswer({ error: "Too many uploads. Try again later." }, 429)));
}
