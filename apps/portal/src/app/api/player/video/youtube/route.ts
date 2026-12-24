import { SETTING_NOT_FOUND } from "@/lib/shortlist";
import { withinRateLimit } from "@/server/onboarding";
import { secondPaymentWaiting } from "@/server/second-payment";
import { SETTING_UP, withOwnVideo } from "@/server/player-video-route";
import { ShortlistError, saveYoutube, shortlistEnabled } from "@/server/shortlist";
import { videoAnswer } from "@/server/videos-route";

const YOUTUBE_RATE_LIMIT = 30;

/**
 * Issue #297: the player's YouTube link for their approved highlights video (`{ url }`). Optional; it does not change readiness. The video is the session's own (`withOwnVideo`):
 * no contact or video ID comes from the request. 404 while `shortlist_v1` is off; at most 30 an hour.
 */
export async function PUT(request: Request) {
  return withOwnVideo(request, async (own, actor, database) => {
    if (own.status !== "ready") return videoAnswer({ error: SETTING_UP }, 409);
    try {
      const url = await saveYoutube(database, own.contactId, actor, await request.json().catch(() => undefined));
      // Issue #758: with a second payment to make, the page opens the payment step next. The link is saved either way.
      return videoAnswer({ url, ...(await secondPaymentWaiting(database, actor.id).catch(() => false) ? { payment: true } : {}) });
    } catch (error) {
      if (error instanceof ShortlistError) return videoAnswer({ error: error.message }, error.status);
      throw error;
    }
  }, async (actor, database) => {
    if (!(await shortlistEnabled(database))) return videoAnswer({ error: SETTING_NOT_FOUND }, 404);
    return await withinRateLimit(database, actor.id, Date.now(), "player-youtube", YOUTUBE_RATE_LIMIT) ? undefined : videoAnswer({ error: "Too many attempts. Try again later." }, 429);
  });
}
