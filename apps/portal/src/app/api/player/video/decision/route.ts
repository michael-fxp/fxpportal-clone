import { decisionSchema } from "@/lib/video";
import { SETTING_UP, withOwnVideo } from "@/server/player-video-route";
import { cvFiles } from "@/server/cv-routes";
import { resolveFootage } from "@/server/video-files";
import { decidePlayerVideo } from "@/server/videos";
import { secondPaymentWaiting } from "@/server/second-payment";
import { shortlistEnabled } from "@/server/shortlist";
import { parsedBody, videoAnswer, videoMailDeps } from "@/server/videos-route";

/**
 * The player approves their own video or asks for a revision (plan 0076 PR B). The limit of 3 is enforced on the server, and the video is found from the session's contact. No GHL
 * write. Issue #363: an approval delivers the video, which opens the Two Window upgrade offer (email 23) for a One Window plan.
 */
export async function POST(request: Request) {
  return withOwnVideo(request, async (own, actor, database) => {
    const input = await parsedBody(request, decisionSchema);
    if (own.status !== "ready") return videoAnswer({ error: SETTING_UP }, 409);
    // Clips added with a revision (plan 0096) must be the player's own uploads, as on submit.
    const stored = input.decision === "revise" && input.clips?.length ? { ...input, clips: (await resolveFootage(await cvFiles(), own.contactId, { photos: [], clips: input.clips }, database)).clips } : input;
    await decidePlayerVideo(database, own.contactId, actor, stored, undefined, input.decision === "approve" ? await videoMailDeps(request).catch(() => undefined) : undefined);
    if (input.decision !== "approve") return videoAnswer({ ok: true });
    // Issue #769: with `shortlist_v1` on, an approval opens the Shortlist form, whatever is owed. Issue #758: with it off, an approval with a second payment to make opens the payment step.
    if (await shortlistEnabled(database)) return videoAnswer({ ok: true, form: true });
    const payment = await secondPaymentWaiting(database, actor.id).catch(() => false);
    return videoAnswer({ ok: true, ...(payment ? { payment: true } : {}) });
  });
}
