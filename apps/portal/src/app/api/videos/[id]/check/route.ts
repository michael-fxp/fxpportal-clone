import { checkSchema } from "@/lib/video";
import { finalCheck } from "@/server/videos";
import { parsedBody, videoAnswer, withVideoAccess } from "@/server/videos-route";

/** Final check, step 5a: pass to the player, or return to the editor with a note. Admins only, so editors cannot pass their own check. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withVideoAccess(request, "admin", async (actor, database) => {
    await finalCheck(database, (await params).id, actor, await parsedBody(request, checkSchema));
    return videoAnswer({ ok: true });
  });
}
