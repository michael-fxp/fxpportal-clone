import { storeOwnCvPhoto } from "@/server/cv-answers";
import { cvAnswer, cvFailure, cvFiles, cvUser } from "@/server/cv-routes";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { withinRateLimit } from "@/server/onboarding";
import { requireSameOrigin } from "@/server/security";

const PHOTO_RATE_LIMIT = 60;

/** The player's CV photo (issue #164): the raw image as the body, JPG, PNG or WebP up to 10 MB, stored straight away. Answers `{ id }`. Session and rate limit come before the body. */
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await cvUser(request, "player.self"), database = await db();
    if (!(await withinRateLimit(database, user.id, Date.now(), "player-cv-photo", PHOTO_RATE_LIMIT))) return cvAnswer({ error: "Too many uploads. Try again later." }, 429);
    return cvAnswer(await storeOwnCvPhoto(await ghlConfig(), database, await cvFiles(), user, request));
  } catch (error) { return cvFailure(error, "player_cv_photo_failed", "Your photo could not be uploaded. Try again."); }
}
