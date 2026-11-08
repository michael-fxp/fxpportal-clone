import { reviewSchema } from "@/lib/video";
import { markFilesMissing } from "@/server/videos";
import { parsedBody, videoAnswer, withVideoAccess } from "@/server/videos-route";

/** Admin review, step 2b: mark the files missing, with a note. A review passes by assigning an editor (`/assign`). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withVideoAccess(request, "admin", async (actor, database) => {
    const input = await parsedBody(request, reviewSchema);
    await markFilesMissing(database, (await params).id, actor, input.note);
    return videoAnswer({ ok: true });
  });
}
