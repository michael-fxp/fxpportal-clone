import { completeSchema } from "@/lib/video";
import { cvFiles } from "@/server/cv-routes";
import { completeEditUpload, editTarget } from "@/server/video-files";
import { editRateLimited } from "@/server/video-edit-route";
import { parsedBody, videoAnswer, withVideoAccess } from "@/server/videos-route";

/** Finishes an upload (plan 0094; `?kind=` names the item, issue #699): `{ uploadId, size, parts }` in, `{ id, url, kind }` out. The file is linked to the video only when the final form is sent. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string; fileId: string }> }) {
  return withVideoAccess(request, "editing", async (actor, database) => {
    const limited = await editRateLimited(database, actor);
    if (limited) return limited;
    const { id, fileId } = await params;
    const contactId = await editTarget(database, id, actor);
    return videoAnswer(await completeEditUpload(await cvFiles(), contactId, fileId, await parsedBody(request, completeSchema), new URL(request.url).searchParams.get("kind")));
  });
}
