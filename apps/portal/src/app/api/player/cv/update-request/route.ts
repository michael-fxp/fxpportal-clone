import { cvAnswer, cvFailure, cvUser } from "@/server/cv-routes";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { requestCvUpdate } from "@/server/live-self-service";
import { withinRateLimit } from "@/server/onboarding";
import { requireSameOrigin } from "@/server/security";

const RATE_LIMIT = 10;

/**
 * Issue #490: a live player asks for a CV update, `{ note }` (what should change, up to 1000 characters). Same origin, a player session, at most 10 tries an hour.
 * 200 `{ status: "open", requestedAt }`; 400 (no note), 403 (not live), 409 (a Paused or Completed membership, issue #502; no approved CV, or a request already open) with `{ error }`. The CV stays approved.
 */
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await cvUser(request, "player.self"), database = await db();
    if (!(await withinRateLimit(database, user.id, Date.now(), "player-cv-update", RATE_LIMIT))) return cvAnswer({ error: "Too many attempts. Try again later." }, 429);
    return cvAnswer(await requestCvUpdate(await ghlConfig(), database, user, await request.json().catch(() => undefined)));
  } catch (error) { return cvFailure(error, "player_cv_update_request_failed", "Your request could not be sent. Try again."); }
}
