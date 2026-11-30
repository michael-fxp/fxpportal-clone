import { loadOwnAnswers, saveOwnAnswers } from "@/server/cv-answers";
import { cvAnswer, cvFailure, cvFiles, cvUser } from "@/server/cv-routes";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { withinRateLimit } from "@/server/onboarding";
import { requireSameOrigin } from "@/server/security";

/** Autosave is debounced in the browser; this caps a runaway client. */
const SAVE_RATE_LIMIT = 600;

/** The player's CV answers (issue #164): the draft and its revision, prefilled from the GHL contact before the first save. The contact comes from the session. */
export async function GET(request: Request) {
  try {
    const user = await cvUser(request, "player.self");
    return cvAnswer(await loadOwnAnswers(await ghlConfig(), await db(), user));
  } catch (error) { return cvFailure(error, "player_cv_answers_failed", "Your answers could not be loaded. Try again."); }
}

/** Autosave `{ answers, revision }`: written only at the stored revision (else 409) and only while the form is open. */
export async function PUT(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await cvUser(request, "player.self"), database = await db();
    if (!(await withinRateLimit(database, user.id, Date.now(), "player-cv-answers", SAVE_RATE_LIMIT))) return cvAnswer({ error: "Too many saves. Try again later." }, 429);
    return cvAnswer(await saveOwnAnswers(await ghlConfig(), database, await cvFiles(), user, await request.json().catch(() => undefined)));
  } catch (error) { return cvFailure(error, "player_cv_answers_save_failed", "Your answers could not be saved. Try again."); }
}
