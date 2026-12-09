import { playerCvLink, submissionSchema } from "@/lib/video";
import { SELF_SERVICE_NOT_LIVE } from "@/lib/live-self-service";
import { GUIDE_REQUIRED } from "@/lib/filming-guide";
import { cvFiles } from "@/server/cv-routes";
import { guideBlocks } from "@/server/filming-guide";
import { ghlConfig } from "@/server/ghl";
import { ownLive } from "@/server/live-self-service";
import { withinRateLimit } from "@/server/onboarding";
import { SETTING_UP, playerVideoMail, withOwnVideo } from "@/server/player-video-route";
import { resolveFootage } from "@/server/video-files";
import { cvLabelFor, submitPlayerVideo } from "@/server/videos";
import { parsedBody, videoAnswer } from "@/server/videos-route";

const SUBMIT_RATE_LIMIT = 30;

/**
 * Issue #490: Send new footage, for a live player whose newest video is done (or who has a GHL highlight link and no video). The same body as the footage form (strict
 * `submissionSchema`), the same filming guide gate and the same upload folder; it makes a new video marked as an update, which starts in Review on the normal board.
 * 403 when the player is not live; 409 for a Paused or Completed membership (issue #502, the read-only guard in `withOwnVideo`), while a video is open, before a video is done, or while the guide is not watched. The previous final video stays public until this one is done.
 */
export async function POST(request: Request) {
  return withOwnVideo(request, async (own, actor, database, account) => {
    const input = await parsedBody(request, submissionSchema);
    if (own.status !== "ready") return videoAnswer({ error: SETTING_UP }, 409);
    if (!(await ownLive(await ghlConfig(), database, account, own))) return videoAnswer({ error: SELF_SERVICE_NOT_LIVE }, 403);
    if (await guideBlocks(database, actor.id)) return videoAnswer({ error: GUIDE_REQUIRED }, 409);
    const stored = { ...input, ...await resolveFootage(await cvFiles(), own.contactId, input, database) };
    const label = await cvLabelFor(database, own.contactId, own.player.name);
    await submitPlayerVideo(database, { contactId: own.contactId, name: own.player.name, cvUrl: playerCvLink(own.player), videoUrl: own.player.videoUrl, label, update: true }, actor, stored, undefined, await playerVideoMail(request));
    return videoAnswer({ ok: true });
  }, async (actor, database) => (await withinRateLimit(database, actor.id, Date.now(), "player-video", SUBMIT_RATE_LIMIT) ? undefined : videoAnswer({ error: "Too many attempts. Try again later." }, 429)));
}
