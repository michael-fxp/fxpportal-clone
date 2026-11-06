import { chooseCvForm, cvFormUrl } from "@/server/cv";
import { cvAnswer, cvFailure, cvUser } from "@/server/cv-routes";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { requireSameOrigin } from "@/server/security";

/** The player chooses the CV form (plan 0075). Refused, with no status change, while `CV_FORM_URL` is unset. The address is answered exactly as set: no contact ID, email or session is added to it. */
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await cvUser(request, "player");
    return cvAnswer(await chooseCvForm(await ghlConfig(), await db(), user, await cvFormUrl()));
  } catch (error) { return cvFailure(error, "player_cv_choice_failed", "Your choice could not be saved. Try again."); }
}
