import { z } from "zod";

/**
 * Issue #228 (epic #222, owner decision 2 Dec 2026, R2 §7): the filming guide gate on the footage form. Pure, so the form, the routes and the tests share one rule.
 * - The guide is a video file (MP4 or WebM) at the `filming_guide_video_url` setting (payment settings card). Empty: the gate is off and the form is open, as before.
 * - With the setting, a new footage form opens on the written instructions and the guide, above Photos, and the whole form stays locked (issue #821) until the player plays the
 *   guide to the end and ticks "I've watched this and understand what to send".
 *   The server stores that time once per player account (`player_filming_guide`, migration 0096) and writes a `plan_events` row when a registration exists.
 * - Never gated: a player with a video record (any status), a GHL video, a files-missing resubmission or a revision request.
 * - Clip links are YouTube only (watch, shorts, live, embed or youtu.be share links). Uploads stay. Photo links keep the old rule (any https link).
 */
export const FILMING_GUIDE_SETTING = "filming_guide_video_url";
export const FILMING_GUIDE_URL_MAX = 500;
const VIDEO_PAGE_HOSTS = ["youtube.com", "youtu.be", "vimeo.com"];
const hostIs = (host: string, base: string) => host === base || host.endsWith(`.${base}`);
/**
 * The guide video's link as stored, or null: an https link to the video file, or a path on the portal itself ("/media/filming-guide.mp4"). A YouTube or Vimeo page is
 * refused: the gate plays a file in a `<video>` element, so it can tell when the guide has played to the end.
 */
export function filmingGuideUrl(value: string | null | undefined): string | null {
  const text = value?.trim() ?? "";
  if (!text || text.length > FILMING_GUIDE_URL_MAX) return null;
  if (/^\/(?![/\\])/.test(text)) return /\s/.test(text) ? null : text;
  let url: URL;
  try { url = new URL(text); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  return VIDEO_PAGE_HOSTS.some(base => hostIs(host, base)) ? null : text;
}
export const FILMING_GUIDE_URL_ERROR = "Enter the filming guide video's file link (MP4 or WebM), starting with https://. A YouTube or Vimeo page cannot be used.";

/** What the footage form needs: the guide video, and when this player finished it (null: not yet). Absent from the card: the gate is off or does not apply. */
export type FilmingGuideGate = { videoUrl: string; watchedAt: string | null };
/** The form's state: `off` (no guide, or a player who is not gated), `locked` (nothing can be added or sent) or `open` (watched and ticked). */
export type FilmingGuideState = "off" | "locked" | "open";
export const filmingGuideState = (gate: FilmingGuideGate | null | undefined): FilmingGuideState => (!gate?.videoUrl ? "off" : gate.watchedAt ? "open" : "locked");

/** The body of POST /api/player/video/filming-guide: the player ticked the box after the guide ended. Nothing else is taken. */
export const filmingGuideSchema = z.strictObject({ watched: z.literal(true) });
export const FILMING_GUIDE_PATH = "/api/player/video/filming-guide";

/** What staff see on Player Detail and the admin video card. */
export type FilmingGuideStatus = { state: "off" } | { state: "not_watched" } | { state: "watched"; at: string };
export const filmingGuideStatus = (videoUrl: string | null, watchedAt: string | null | undefined): FilmingGuideStatus =>
  watchedAt ? { state: "watched", at: watchedAt } : videoUrl ? { state: "not_watched" } : { state: "off" };
/** "26/11/2026 14:05" in the business time zone; "" for a moment it cannot read. */
export function guideTime(iso: string, zone = "Asia/Manila"): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "";
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(time)).map(part => [part.type, part.value]));
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}
export const GUIDE_NOT_WATCHED = "Not watched";
export const GUIDE_OFF = "Gate off (no guide video set)";
/** The staff row's label and value: "Filming guide" · "Watched on 05/12/2026 14:30", "Not watched" or "Gate off (no guide video set)". A time watched before the setting was cleared still shows. */
export const GUIDE_STAFF_LABEL = "Filming guide";
export const filmingGuideText = (status: FilmingGuideStatus, zone?: string) =>
  status.state === "watched" ? `Watched on ${guideTime(status.at, zone)}` : status.state === "not_watched" ? GUIDE_NOT_WATCHED : GUIDE_OFF;

/* ---------- The player's copy (screen 06, reconciled with #367 and #368) ---------- */

export const GUIDE_TITLE = "How clubs watch your video";
export const GUIDE_CAPTION = "Watch to the end to unlock the form";
export const GUIDE_TICK = "I've watched this and understand what to send";
export const GUIDE_LOCKED_NOTE = "Unlocks after the guide";
export const GUIDE_TICK_FAILED = "We could not save your tick. Try again.";
export const GUIDE_REQUIRED = "Watch the filming guide to the end and tick the box before you send your clips.";
/** Screen 06's three rules. #367 set the minimum at 2:00 in total (not "3 to 5 minutes"), and uploads stay, so a link is the YouTube option. */
export const GUIDE_RULES = [
  { id: "best", icon: "star", text: "Best clips first, at least 2 minutes in total" },
  { id: "label", icon: "t-shirt", text: "Label every clip with date, opponent, your shirt" },
  { id: "youtube", icon: "youtube-logo", text: "Upload the file, or a YouTube link set to unlisted" },
] as const;

/* ---------- Clip links: YouTube only ---------- */

const YOUTUBE_HOSTS = ["youtube.com", "www.youtube.com", "m.youtube.com"];
const YOUTUBE_ID = /^[A-Za-z0-9_-]+$/;
/** The video's id in a YouTube watch, shorts, live, embed or share (youtu.be) link, https only; "" for any other link. The same video has one id however it is linked. */
export function youtubeVideoId(value: string): string {
  let url: URL;
  try { url = new URL(value.trim()); } catch { return ""; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return "";
  const host = url.hostname.toLowerCase(), parts = url.pathname.split("/").filter(Boolean);
  const id = host === "youtu.be" ? (parts.length === 1 ? parts[0] : "")
    : !YOUTUBE_HOSTS.includes(host) ? ""
    : parts.length === 1 && parts[0] === "watch" ? url.searchParams.get("v") ?? ""
    : parts.length === 2 && ["shorts", "live", "embed"].includes(parts[0]) ? parts[1] : "";
  return YOUTUBE_ID.test(id) ? id : "";
}
/** A link to one YouTube video. Unlisted cannot be checked from the link. */
export const isYoutubeClipLink = (value: string) => Boolean(youtubeVideoId(value));
export const YOUTUBE_CLIP_ERROR = "Paste a YouTube link (youtube.com or youtu.be), or upload the file. Links from other sites are not accepted.";
