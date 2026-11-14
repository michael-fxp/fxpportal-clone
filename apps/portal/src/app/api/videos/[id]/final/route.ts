import { finalSchema } from "@/lib/video";
import { cvFiles } from "@/server/cv-routes";
import { saveCapcut, submitFinal } from "@/server/videos";
import { parsedBody, videoAnswer, withVideoAccess } from "@/server/videos-route";

/**
 * The final video, an upload or a link (it goes to Final Check), with the CapCut zip or link, required unless the video already has one (plan 0094);
 * or a CapCut item alone, with no move. Only the assigned editor, or an admin.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withVideoAccess(request, "editing", async (actor, database) => {
    const input = await parsedBody(request, finalSchema), id = (await params).id, files = await cvFiles();
    if (input.finalUrl) await submitFinal(database, id, actor, { finalUrl: input.finalUrl, capcutUrl: input.capcutUrl }, undefined, files);
    else if (input.capcutUrl) await saveCapcut(database, id, actor, input.capcutUrl, undefined, files);
    return videoAnswer({ ok: true });
  });
}
