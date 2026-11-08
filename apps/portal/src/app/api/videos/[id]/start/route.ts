import { startEditing } from "@/server/videos";
import { videoAnswer, withVideoAccess } from "@/server/videos-route";

/** The editor starts, step 5. Only the assigned editor, or an admin; another editor's video answers 404. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withVideoAccess(request, "editing", async (actor, database) => {
    await startEditing(database, (await params).id, actor);
    return videoAnswer({ ok: true });
  });
}
