import { assignSchema } from "@/lib/video";
import { assignEditor } from "@/server/videos";
import { parsedBody, videoAnswer, withVideoAccess } from "@/server/videos-route";

/** Admin-only random initial assignment or explicit guarded handover to eligible staff. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withVideoAccess(request, "admin", async (actor, database) => {
    const input = await parsedBody(request, assignSchema);
    await assignEditor(database, (await params).id, actor, input);
    return videoAnswer({ ok: true });
  });
}
