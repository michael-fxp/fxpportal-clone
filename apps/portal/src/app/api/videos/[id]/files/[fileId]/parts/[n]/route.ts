import { cvFiles } from "@/server/cv-routes";
import { editTarget, uploadEditPart } from "@/server/video-files";
import { editRateLimited } from "@/server/video-edit-route";
import { videoAnswer, withVideoAccess } from "@/server/videos-route";

/** One part of an upload (plan 0094), the raw bytes as the body, at most 50 MB. Answers `{ partNumber, etag }`. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string; fileId: string; n: string }> }) {
  return withVideoAccess(request, "editing", async (actor, database) => {
    const limited = await editRateLimited(database, actor);
    if (limited) return limited;
    const { id, fileId, n } = await params;
    const contactId = await editTarget(database, id, actor);
    const part = await uploadEditPart(await cvFiles(), contactId, fileId, /^\d{1,5}$/.test(n) ? Number(n) : NaN, new URL(request.url).searchParams.get("uploadId") ?? "", request, new URL(request.url).searchParams.get("kind"));
    return videoAnswer({ partNumber: part.partNumber, etag: part.etag });
  });
}
