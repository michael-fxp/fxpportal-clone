import { submitOwnAnswers } from "@/server/cv-answers";
import { cvAnswer, cvFailure, cvFiles, cvUser } from "@/server/cv-routes";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { withinRateLimit } from "@/server/onboarding";
import { requireSameOrigin } from "@/server/security";

const SUBMIT_RATE_LIMIT = 30;

/** Send to team `{ revision }` (issue #164): the stored answers at that revision must pass the submit rules (400 with `errors`); then For Review, one batch, or 409. */
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await cvUser(request, "player.self"), database = await db();
    if (!(await withinRateLimit(database, user.id, Date.now(), "player-cv-submit", SUBMIT_RATE_LIMIT))) return cvAnswer({ error: "Too many attempts. Try again later." }, 429);
    return cvAnswer(await submitOwnAnswers(await ghlConfig(), database, await cvFiles(), user, await request.json().catch(() => undefined)));
  } catch (error) { return cvFailure(error, "player_cv_submit_failed", "Your answers could not be sent. Try again."); }
}
