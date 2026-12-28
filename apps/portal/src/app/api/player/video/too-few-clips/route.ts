import { runEffectRoute } from "@/server/effect-http";
import { withinRateLimit } from "@/server/onboarding";
import { SETTING_UP, withOwnVideo } from "@/server/player-video-route";
import { markTooFewClips } from "@/server/too-few-clips";
import { videoAnswer } from "@/server/videos-route";

const RATE_LIMIT = 10;

/**
 * Issue #822: "I don't have enough clips yet", confirmed. Body `{ tooFewClips: true }` only (strict). The session's own player, or the child of the guardian who acts for them; nobody else
 * can mark a player. Allowed while the filming guide locks the form.
 */
export async function POST(request: Request) {
  return withOwnVideo(request, async (own, actor, database) => {
    const body = await request.json().catch(() => undefined);
    if (own.status !== "ready") return videoAnswer({ error: SETTING_UP }, 409);
    return runEffectRoute(markTooFewClips({ database }, { contactId: own.contactId, name: own.player.name, videoUrl: own.player.videoUrl }, actor, body), { event: "too_few_clips_failed" });
  }, async (actor, database) => (await withinRateLimit(database, actor.id, Date.now(), "too-few-clips", RATE_LIMIT) ? undefined : videoAnswer({ error: "Too many attempts. Try again later." }, 429)));
}
