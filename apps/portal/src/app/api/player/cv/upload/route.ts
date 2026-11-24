import { CV_OWN_UPLOAD_REMOVED } from "@/lib/cv";
import { cvAnswer, cvFailure, cvUser } from "@/server/cv-routes";
import { requireSameOrigin } from "@/server/security";

/** Issue #182: "Upload my own CV" is removed. Every player fills in the FXP CV form; no player CV files are accepted. */
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    await cvUser(request, "player");
    return cvAnswer({ error: CV_OWN_UPLOAD_REMOVED }, 410);
  } catch (error) { return cvFailure(error, "player_cv_upload_failed", "Uploading your own CV is no longer accepted."); }
}
