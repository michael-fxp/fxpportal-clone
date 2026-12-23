import { assignSchema } from "@/lib/video";
import { assignEditor } from "@/server/videos";
import { parsedBody, runAssignGhl, videoAnswer, withVideoAccess } from "@/server/videos-route";

/** Admin-only round-robin initial assignment (issue #696) or explicit guarded handover to eligible staff. Once saved, the GHL job of the video runs in the background. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withVideoAccess(request, "admin", async (actor, database) => {
    const input = await parsedBody(request, assignSchema);
    const id = (await params).id;
    await assignEditor(database, id, actor, input);
    await runAssignGhl(database, id);
    return videoAnswer({ ok: true });
  });
}
