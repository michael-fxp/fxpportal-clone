import { assignSchema } from "@/lib/video";
import { assignEditor } from "@/server/videos";
import { parsedBody, videoAnswer, withVideoAccess } from "@/server/videos-route";

/** Assign an editor, step 3: only active staff with the Highlight Editors hub. Admins only. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withVideoAccess(request, "admin", async (actor, database) => {
    const input = await parsedBody(request, assignSchema);
    await assignEditor(database, (await params).id, actor, input.editorId);
    return videoAnswer({ ok: true });
  });
}
