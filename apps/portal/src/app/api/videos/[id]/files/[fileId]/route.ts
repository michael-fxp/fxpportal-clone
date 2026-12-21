import { cvFiles } from "@/server/cv-routes";
import { abortEditUpload, editTarget } from "@/server/video-files";
import { videoAnswer, withVideoAccess } from "@/server/videos-route";

/** Cancel (plan 0094): aborts the multipart upload `?uploadId=`, so nothing is stored. The assigned editor or an admin. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string; fileId: string }> }) {
  return withVideoAccess(request, "editing", async (actor, database) => {
    const { id, fileId } = await params;
    await abortEditUpload(await cvFiles(), await editTarget(database, id, actor), fileId, new URL(request.url).searchParams.get("uploadId") ?? "", new URL(request.url).searchParams.get("kind"));
    return videoAnswer({ ok: true });
  });
}
