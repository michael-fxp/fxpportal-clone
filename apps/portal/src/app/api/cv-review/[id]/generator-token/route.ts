import { CONTACT_ID } from "@/server/own-contact";
import { issueGeneratorToken } from "@/server/cv-generator";
import { cvAnswer, cvFailure, cvUser } from "@/server/cv-routes";
import { db } from "@/server/db";
import { requireSameOrigin } from "@/server/security";

/** A one-time CV Generator token for this player's submitted answers (issue #164). Admin, same origin, a portal CV the team is working on (the table `CV_RULES`, action `open_generator`). The token is only in the response body, never logged. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireSameOrigin(request);
    const user = await cvUser(request, "cv.review"), { id } = await params;
    if (!CONTACT_ID.test(id)) return cvAnswer({ error: "CV not found." }, 404);
    return cvAnswer(await issueGeneratorToken(await db(), id, user.id));
  } catch (error) { return cvFailure(error, "cv_generator_token_failed", "The generator could not be opened. Try again."); }
}
