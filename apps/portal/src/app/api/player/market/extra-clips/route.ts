import { videoActorId } from "@/lib/video";
import { withinRateLimit } from "@/server/onboarding";
import { cvFiles } from "@/server/cv-routes";
import { MarketError, submitExtraClips } from "@/server/market";
import { SETTING_UP, withOwnVideo } from "@/server/player-video-route";
import { videoAnswer } from "@/server/videos-route";

const RATE_LIMIT = 30;

/**
 * Issue #230: the player's extra clips for a club feedback card (`{ feedbackId, clips }`), uploaded first to /api/player/video/upload or as links. They wait for an admin's review.
 * The contact and the account are the session's (`withOwnVideo`), never the body's.
 */
export async function POST(request: Request) {
  return withOwnVideo(request, async (own, actor, database) => {
    if (own.status !== "ready") return videoAnswer({ error: SETTING_UP }, 409);
    const body = await request.json().catch(() => undefined);
    try { return videoAnswer({ ok: true, ...await submitExtraClips({ database, files: await cvFiles() }, { accountId: actor.id, contactId: own.contactId, actorId: videoActorId(actor) }, body) }); }
    catch (error) { if (error instanceof MarketError) return videoAnswer({ error: error.message }, error.status); throw error; }
  }, async (actor, database) => (await withinRateLimit(database, actor.id, Date.now(), "player-extra-clips", RATE_LIMIT) ? undefined : videoAnswer({ error: "Too many attempts. Try again later." }, 429)));
}
