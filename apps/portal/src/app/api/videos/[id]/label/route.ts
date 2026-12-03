import { labelDecisionSchema } from "@/lib/video";
import { decideVideoLabel } from "@/server/videos";
import { parsedBody, videoAnswer, withVideoAccess } from "@/server/videos-route";

/** Issue #367: the admin doing the footage check approves or declines the player's suggested on-screen label. Body `{ decision: "approve" | "decline" }` (strict). No GHL call. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withVideoAccess(request, "admin", async (actor, database) => {
    const input = await parsedBody(request, labelDecisionSchema);
    await decideVideoLabel(database, (await params).id, actor, input.decision);
    return videoAnswer({ ok: true });
  });
}
