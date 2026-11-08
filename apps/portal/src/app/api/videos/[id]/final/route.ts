import { finalSchema } from "@/lib/video";
import { saveCapcut, submitFinal } from "@/server/videos";
import { parsedBody, videoAnswer, withVideoAccess } from "@/server/videos-route";

/** The final video link (it goes to Final Check), with a CapCut link if there is one; or a CapCut link alone, with no move. Only the assigned editor, or an admin. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withVideoAccess(request, "editing", async (actor, database) => {
    const input = await parsedBody(request, finalSchema), id = (await params).id;
    if (input.finalUrl) await submitFinal(database, id, actor, { finalUrl: input.finalUrl, capcutUrl: input.capcutUrl });
    else if (input.capcutUrl) await saveCapcut(database, id, actor, input.capcutUrl);
    return videoAnswer({ ok: true });
  });
}
