import { checkSchema } from "@/lib/video";
import { cvFiles } from "@/server/cv-routes";
import { regenerateCvForApprovedVideo } from "@/server/cv-versions";
import { finalCheck } from "@/server/videos";
import { parsedBody, videoAnswer, videoMailDeps, withVideoAccess } from "@/server/videos-route";

/**
 * Final check, step 5a: pass to the player, or return to the editor with a note. Admins only, so editors cannot pass their own check.
 * Issue #182: when admin approves the highlight video (`decision === "pass"`), its link fills the CV slot and the FXP CV regenerates automatically.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withVideoAccess(request, "admin", async (actor, database) => {
    const id = (await params).id, input = await parsedBody(request, checkSchema);
    // Issue #337: a pass sends email 22. Issue #363: the upgrade offer (email 23) waits for the player to approve the final video.
    await finalCheck(database, id, actor, input, undefined, input.decision === "pass" ? await videoMailDeps(request).catch(() => undefined) : undefined);
    if (input.decision === "pass") {
      try { await regenerateCvForApprovedVideo(database, await cvFiles(), id, actor.id); }
      catch { console.error(JSON.stringify({ event: "cv_video_regenerate_failed" })); }
    }
    return videoAnswer({ ok: true });
  });
}
