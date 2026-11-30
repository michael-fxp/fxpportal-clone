import { chooseCvForm } from "@/server/cv";
import { cvAnswer, cvFailure, cvUser } from "@/server/cv-routes";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { requireSameOrigin } from "@/server/security";

/** The player chooses Create CV with us (plan 0075, issue #164): `form_sent` and their answers row, prefilled from GHL, in one batch. `CV_FORM_URL` is not needed. */
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const user = await cvUser(request, "player.self");
    return cvAnswer(await chooseCvForm(await ghlConfig(), await db(), user));
  } catch (error) { return cvFailure(error, "player_cv_choice_failed", "Your choice could not be saved. Try again."); }
}
