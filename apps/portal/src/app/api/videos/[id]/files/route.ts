import { editFileSchema } from "@/lib/video";
import { cvFiles } from "@/server/cv-routes";
import { editTarget, startEditUpload } from "@/server/video-files";
import { editRateLimited } from "@/server/video-edit-route";
import { parsedBody, videoAnswer, withVideoAccess } from "@/server/videos-route";

/**
 * Starts an upload of the final video (`?kind=final`) or the CapCut zip (`?kind=capcut`) for this video (plan 0094): `{ size, name }` in, `{ id, uploadId, partSize }` out.
 * Same origin, the assigned editor or an admin, the rate limit, and the video at an editing step. The type and size are checked before anything is stored.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withVideoAccess(request, "editing", async (actor, database) => {
    const limited = await editRateLimited(database, actor);
    if (limited) return limited;
    const kind = new URL(request.url).searchParams.get("kind");
    if (kind !== "final" && kind !== "capcut") return videoAnswer({ error: "Choose the final video or the CapCut file." }, 400);
    const contactId = await editTarget(database, (await params).id, actor);
    return videoAnswer(await startEditUpload(await cvFiles(), contactId, kind, await parsedBody(request, editFileSchema)));
  });
}
