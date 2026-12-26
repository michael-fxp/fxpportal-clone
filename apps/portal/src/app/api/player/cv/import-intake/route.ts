import { cvAi } from "@/server/cv-ai-runtime";
import { importIntakeCv } from "@/server/cv-import";
import { cvAnswer, cvFailure, cvFiles, cvUser } from "@/server/cv-routes";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { withinRateLimit } from "@/server/onboarding";
import { requireSameOrigin } from "@/server/security";

/** Each player may ask for the pre-call PDF this often an hour (the form asks once per browser session and file). */
const INTAKE_RATE_LIMIT = 20;

/**
 * Issue #334 (PR B): the CV form reads the pre-call CV PDF on the player's own contact (`contact.intake_cv_upload`) and gets its facts, to fill only blank fields.
 * Checks in this order: same origin, the player, the rate limit (before any GHL read), then the contact and the work gate (`ownContactOf`). The body is ignored: no link is
 * ever taken from the request. A file that cannot be read answers `{ facts: {} }`.
 */
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await cvUser(request, "player.self"), database = await db();
    if (!(await withinRateLimit(database, user.id, Date.now(), "player-cv-intake", INTAKE_RATE_LIMIT))) return cvAnswer({ error: "Too many requests. Try again later." }, 429);
    return cvAnswer(await importIntakeCv(await ghlConfig(), database, await cvFiles(), user, { ai: await cvAi() }));
  } catch (error) { return cvFailure(error, "player_cv_intake_failed", "Your pre-call CV could not be read."); }
}
