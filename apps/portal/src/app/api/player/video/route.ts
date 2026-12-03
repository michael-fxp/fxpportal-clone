import { footageLinkProblem, playerCvLink, submissionSchema } from "@/lib/video";
import { contactApplicationVideo } from "@/lib/cv-prefill";
import type { PlayerVideoCardData } from "@/lib/video";
import { readCv } from "@/server/cv";
import { withinRateLimit } from "@/server/onboarding";
import { SETTING_UP, playerVideoMail, withOwnVideo } from "@/server/player-video-route";
import { envValue } from "@/server/runtime-env";
import { cvFiles } from "@/server/cv-routes";
import { resolveFootage } from "@/server/video-files";
import { cvLabelFor, readPlayerVideo, submitPlayerVideo } from "@/server/videos";
import { parsedBody, videoAnswer } from "@/server/videos-route";
import { withdrawPlayerVideo } from "@/server/withdrawals";
import { WITHDRAW_MESSAGES } from "@/lib/withdrawals";
import { contactYoutube, shortlistEnabled } from "@/server/shortlist";

const SUBMIT_RATE_LIMIT = 30, WITHDRAW_RATE_LIMIT = 10;

/** The player's card (plan 0076 PR B): an open or finished video, else a GHL video link means complete (decision 5), else the form. */
export async function GET(request: Request) {
  return withOwnVideo(request, async (own, actor, database) => {
    if (own.status !== "ready") return videoAnswer({ state: "not_ready" } satisfies PlayerVideoCardData);
    const cv = await readCv(database, own.contactId), cvUrl = playerCvLink(own.player, cv), video = await readPlayerVideo(database, own.contactId, actor.id);
    // Issue #367: the label the CV gives now, read only in the footage form (a send stores it).
    const label = await cvLabelFor(database, own.contactId, own.player.name);
    if (video) {
      const support = video.revisionsLeft === 0 && video.status === "player_review" ? await envValue("SUPPORT_CONTACT").catch(() => undefined) : undefined;
      // Issue #297: the YouTube field, once the video is approved and the Shortlist is on. A failed read hides it.
      const youtube = video.status === "done" && await shortlistEnabled(database) ? await contactYoutube(database, own.contactId).then(url => ({ url }), () => undefined) : undefined;
      return videoAnswer({ state: "video", cvUrl, video, label, ...(support ? { support } : {}), ...(youtube ? { youtube } : {}) } satisfies PlayerVideoCardData);
    }
    if (own.player.videoUrl) return videoAnswer({ state: "complete", cvUrl, videoUrl: own.player.videoUrl } satisfies PlayerVideoCardData);
    // Issue #334 (decision 6): the Application's video link from the contact already read (no extra GHL call), only when it is a good clip link.
    const applicationVideo = contactApplicationVideo(own.contact, own.fields);
    return videoAnswer({ state: "form", cvUrl, label, ...(applicationVideo && footageLinkProblem(applicationVideo, "clip") === "" ? { applicationVideo } : {}) } satisfies PlayerVideoCardData);
  });
}

/**
 * A new submission (links, or files uploaded first to `/api/player/video/upload`), or the corrected links after files were marked missing. The body names no contact and no video:
 * a strict schema refuses anything else. No GHL write. Issue #337: email 21 (footage received), at most one a day.
 */
export async function POST(request: Request) {
  return withOwnVideo(request, async (own, actor, database) => {
    const input = await parsedBody(request, submissionSchema);
    if (own.status !== "ready") return videoAnswer({ error: SETTING_UP }, 409);
    // `cv_url` stays a copy of GHL's link; the admin board reads an approved CV from `player_cvs` itself.
    // Uploaded files are looked up in the player's own folder only, so another player's file ID is refused as missing.
    const stored = { ...input, ...await resolveFootage(await cvFiles(), own.contactId, input, database) };
    // Issue #367: the label is the CV's at this send; the body's own label text is ignored (only a suggestion is taken). The 2:00 minimum is in `submissionSchema`.
    const label = await cvLabelFor(database, own.contactId, own.player.name);
    await submitPlayerVideo(database, { contactId: own.contactId, name: own.player.name, cvUrl: playerCvLink(own.player), videoUrl: own.player.videoUrl, label }, actor, stored, undefined, await playerVideoMail(request));
    return videoAnswer({ ok: true });
  }, async (actor, database) => (await withinRateLimit(database, actor.id, Date.now(), "player-video", SUBMIT_RATE_LIMIT) ? undefined : videoAnswer({ error: "Too many attempts. Try again later." }, 429)));
}

/**
 * Issue #163: the player withdraws their own submission while it waits on the admin (`admin_review`, `files_missing`, no editor). Body `{ id }` only (strict). The video is
 * looked up under the session's contact, so another player's ID is a 404. Its photos and clips are deleted; the card then shows the form again. At most 10 an hour.
 */
export async function DELETE(request: Request) {
  return withOwnVideo(request, async (own, actor, database) => {
    const body = await request.json().catch(() => undefined);
    if (own.status !== "ready") return videoAnswer({ error: SETTING_UP }, 409);
    await withdrawPlayerVideo(database, await cvFiles(), own.contactId, actor, body);
    return videoAnswer({ ok: true });
  }, async (actor, database) => (await withinRateLimit(database, actor.id, Date.now(), "player-video-withdraw", WITHDRAW_RATE_LIMIT) ? undefined : videoAnswer({ error: WITHDRAW_MESSAGES.tooMany }, 429)));
}
