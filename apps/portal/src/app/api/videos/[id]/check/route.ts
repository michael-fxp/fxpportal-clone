import { checkSchema } from "@/lib/video";
import { finalCheck } from "@/server/videos";
import { parsedBody, videoAnswer, videoMailDeps, withVideoAccess } from "@/server/videos-route";

/**
 * Final check, step 5a: pass to the player, or return to the editor with a note. Admins only, so editors cannot pass their own check.
 * Issue #695: approving a highlight video no longer touches the CV. The portal makes no CV PDF, so the CV file and its versions stay as the admin's upload left them.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withVideoAccess(request, "admin", async (actor, database) => {
    const id = (await params).id, input = await parsedBody(request, checkSchema);
    // Issue #337: a pass sends email 22. Issue #363: the upgrade offer (email 23) waits for the player to approve the final video.
    await finalCheck(database, id, actor, input, undefined, input.decision === "pass" ? await videoMailDeps(request).catch(() => undefined) : undefined);
    return videoAnswer({ ok: true });
  });
}
