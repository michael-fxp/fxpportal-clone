import { finalSchema } from "@/lib/video";
import { cvFiles } from "@/server/cv-routes";
import { saveCapcut, submitFinal } from "@/server/videos";
import { parsedBody, videoAnswer, withVideoAccess } from "@/server/videos-route";

/**
 * Send for final check (issue #699): `{}` sends the items already saved (`PUT /api/videos/<id>/items/<item>`) and answers 409 until all 5 are attached. A body with the final video, and the
 * CapCut zip or link if it is not attached yet, saves them in the same move (plan 0094); a CapCut item alone is saved with no move. Only the assigned editor, or an admin.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withVideoAccess(request, "editing", async (actor, database) => {
    const input = await parsedBody(request, finalSchema), id = (await params).id, files = await cvFiles();
    if (input.capcutUrl && !input.finalUrl) await saveCapcut(database, id, actor, input.capcutUrl, undefined, files);
    else await submitFinal(database, id, actor, input, undefined, files);
    return videoAnswer({ ok: true });
  });
}
