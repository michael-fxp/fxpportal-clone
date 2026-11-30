import { WITHDRAW_MESSAGES } from "@/lib/withdrawals";
import { cvAnswer, cvFailure, cvFiles, cvUser } from "@/server/cv-routes";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { withinRateLimit } from "@/server/onboarding";
import { requireSameOrigin } from "@/server/security";
import { deleteOwnCv } from "@/server/withdrawals";

const DELETE_RATE_LIMIT = 10;

/**
 * Issue #163: the signed-in player deletes their own uploaded CV while the team has not checked it (`own_check`) or it failed the check (`own_failed`).
 * Body `{ fileId }` only (strict); the contact comes from the session. Same origin, at most 10 an hour. The card then shows "Add your CV".
 */
export async function DELETE(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await cvUser(request, "player.self"), database = await db();
    if (!(await withinRateLimit(database, user.id, Date.now(), "player-cv-delete", DELETE_RATE_LIMIT))) return cvAnswer({ error: WITHDRAW_MESSAGES.tooMany }, 429);
    const body = await request.json().catch(() => undefined);
    await deleteOwnCv(await ghlConfig(), database, await cvFiles(), user, body);
    return cvAnswer({ ok: true, status: "not_started" });
  } catch (error) { return cvFailure(error, "player_cv_delete_failed", "Your CV could not be deleted. Try again."); }
}
