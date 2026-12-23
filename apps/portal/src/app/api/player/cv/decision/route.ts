import { actorIdOf } from "@/lib/portal-context";
import { decideCv } from "@/server/cv";
import { afterApproveHook, cvAnswer, cvFailure, cvMailDeps, cvUser } from "@/server/cv-routes";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { requireSameOrigin } from "@/server/security";

/** The player approves the PDF, or asks for a revision with a note (plan 0075). There is no limit on revisions. */
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await cvUser(request, "player.self");
    return cvAnswer(await decideCv(await ghlConfig(), await db(), user, () => cvMailDeps(request), await request.json().catch(() => undefined), await afterApproveHook(actorIdOf(user)).catch(() => undefined)));
  } catch (error) { return cvFailure(error, "player_cv_decision_failed", "Your answer could not be saved. Try again."); }
}
