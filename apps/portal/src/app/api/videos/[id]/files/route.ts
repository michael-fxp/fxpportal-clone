import { editFileSchema, ITEM_STATUSES } from "@/lib/video";
import { isEditKind } from "@/lib/video-files";
import { cvFiles } from "@/server/cv-routes";
import { EDIT_MESSAGES, editTarget, startEditUpload } from "@/server/video-files";
import { editRateLimited } from "@/server/video-edit-route";
import { parsedBody, videoAnswer, withVideoAccess } from "@/server/videos-route";

/**
 * Starts an upload of one of the five items for this video (plan 0094, issue #699): `?kind=` is `final`, `capcut`, `ig_reel`, `ig_thumbnail` or `yt_cover`; `{ size, name }` in, `{ id, uploadId, partSize }` out.
 * Same origin, the assigned editor or an admin, the rate limit, and the video at an editing step (the CapCut zip also later, as before). The type and size are checked before anything is stored.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withVideoAccess(request, "editing", async (actor, database) => {
    const limited = await editRateLimited(database, actor);
    if (limited) return limited;
    const kind = new URL(request.url).searchParams.get("kind");
    if (!isEditKind(kind)) return videoAnswer({ error: EDIT_MESSAGES.kind }, 400);
    const contactId = await editTarget(database, (await params).id, actor, kind === "capcut" ? undefined : ITEM_STATUSES);
    return videoAnswer(await startEditUpload(await cvFiles(), contactId, kind, await parsedBody(request, editFileSchema)));
  });
}
