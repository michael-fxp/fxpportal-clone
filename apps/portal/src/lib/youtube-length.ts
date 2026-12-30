import { taskLane } from "./task-lane";

/**
 * Issue #877: the length of a YouTube video, read in the browser from YouTube's embed player. There is no API key and no server lookup (owner decision).
 * Nothing here runs, and YouTube is not contacted, until a caller asks for a video.
 *
 * The player is a plain frame, without YouTube's widget script: that script puts the page's full address and the previous page's in the frame's request, and takes a message from any
 * frame that knows the widget's number. Here YouTube gets the video's id and the portal's origin, and only the clip's own frame can answer. No player method that starts playback is used.
 *
 * What the frame really answers, with nothing played (measured 30 Dec 2026):
 * - it answers only with a referrer: with `no-referrer` every video gives error 153, so the frame sends the origin alone;
 * - a finished video has its length in the first message, and the same length again within 0.3 seconds of a cue;
 * - a live or upcoming stream says 0 seconds, also after a cue, and `isLive: false`: YouTube sets that flag only once a stream plays. So "not live" alone proves nothing, and a loaded video
 *   that stays at 0 is taken for a stream;
 * - a private, a deleted and a non-embeddable video all give error 150 with the same data, so one message has to cover the three.
 */
const EMBED_HOST = "https://www.youtube-nocookie.com";
/** Frames open at once: a form takes 80 links, and a phone cannot run 80 players. */
const FRAMES_AT_ONCE = 4;
const GIVE_UP_MS = 15_000, GREET_AGAIN_MS = 250;
/** A length counts only when two answers agree: the first one, and the one to a cue `LOOK_AGAIN_MS` later, taken once the player has been quiet for `SETTLE_MS`. */
const LOOK_AGAIN_MS = 1_000, SETTLE_MS = 300;
/** The time of a stream goes up by at least a second in that time. */
const SAME_LENGTH = 0.5;
/** Answers of 0 seconds, after the first, before a loaded video is taken for a stream. */
const LOOKS_AT_ZERO = 3;
const VIDEO_ID = /^[\w-]{11}$/;
/** The player's state once a video's data is loaded and nothing plays. */
const CUED = 5;

/** Why a length could not be read. `unavailable`: no such public video. `closed`: YouTube does not open it here. `live`: a stream, which has no length yet. `unread`: no answer, or an error that may pass. */
export type LengthProblem = "unavailable" | "closed" | "live" | "unread";
/** `seconds` is what YouTube says, with its part seconds. */
export type VideoLength = { state: "reading" } | { state: "read"; seconds: number } | { state: "failed"; problem: LengthProblem };
export const READING: VideoLength = { state: "reading" };
const failed = (problem: LengthProblem): VideoLength => ({ state: "failed", problem });
/** YouTube's error codes: 2 a bad id, 100 removed or private, 101 and 150 not allowed in an embed. Any other (5, 153) may pass. */
const PROBLEM_OF_ERROR: Record<number, LengthProblem> = { 2: "unavailable", 100: "unavailable", 101: "closed", 150: "closed" };

const fields = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? value as Record<string, unknown> : {});
/** A message of the player, or nothing for any other text. */
function messageOf(data: unknown): Record<string, unknown> {
  try { return fields(JSON.parse(String(data))); } catch { return {}; }
}

/** One hidden frame for one video, gone as soon as it answered. */
function askFrame(videoId: string, signal: AbortSignal): Promise<VideoLength> {
  return new Promise(resolve => {
    const frame = document.createElement("iframe");
    frame.src = `${EMBED_HOST}/embed/${videoId}?enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`;
    frame.referrerPolicy = "origin"; frame.inert = true; frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;top:0;left:-9999px;width:200px;height:200px;border:0";
    /** What the player said since the frame loaded, or since the last cue: a message can hold only what changed. */
    let now: { duration?: number; state?: unknown; live?: boolean } = {};
    /** The length of the answer before, and if the player was asked again since. */
    let seen: number | null = null, asked = false, zeros = 0;
    let greeting: ReturnType<typeof setInterval> | undefined, next: ReturnType<typeof setTimeout> | undefined;
    const post = (message: object) => frame.contentWindow?.postMessage(JSON.stringify({ ...message, id: videoId, channel: "widget" }), EMBED_HOST);
    const greet = () => post({ event: "listening" });
    /** The one way out: every path ends here, so nothing of a clip stays behind. */
    const finish = (answer: VideoLength) => {
      clearTimeout(giveUp); clearTimeout(next); clearInterval(greeting);
      window.removeEventListener("message", hear); signal.removeEventListener("abort", stop); frame.removeEventListener("load", start);
      frame.remove(); resolve(answer);
    };
    const stop = () => finish(failed("unread")), giveUp = setTimeout(stop, GIVE_UP_MS);
    /** A frame can load more than once: each time it is a new player, and the reading starts over. */
    function start() {
      clearInterval(greeting); clearTimeout(next);
      now = {}; seen = null; asked = false; zeros = 0;
      greeting = setInterval(greet, GREET_AGAIN_MS); greet();
    }
    const loaded = () => now.live === false && now.state === CUED && now.duration !== undefined;
    function lookAgain() {
      seen = now.duration!; asked = false;
      next = setTimeout(() => { now = {}; asked = true; post({ event: "command", func: "cueVideoById", args: [videoId] }); }, LOOK_AGAIN_MS);
    }
    function compare() {
      if (!loaded()) return; // Its next message brings us back.
      const seconds = now.duration!;
      if (seconds > 0 && Math.abs(seconds - seen!) <= SAME_LENGTH) return finish({ state: "read", seconds });
      if (seconds <= 0 && ++zeros === LOOKS_AT_ZERO) return finish(failed("live"));
      lookAgain();
    }
    function hear(event: MessageEvent) {
      if (event.origin !== EMBED_HOST || event.source !== frame.contentWindow) return;
      const message = messageOf(event.data);
      if (!message.event) return;
      clearInterval(greeting);
      if (message.event === "onError") return finish(failed(PROBLEM_OF_ERROR[Number(message.info)] ?? "unread"));
      const info = fields(message.info), video = fields(info.videoData);
      if (video.video_id !== undefined && video.video_id !== videoId) return;
      if (typeof info.duration === "number") now.duration = info.duration;
      if (info.playerState !== undefined) now.state = info.playerState;
      if (typeof video.isLive === "boolean") now.live = video.isLive;
      if (now.live || (seen && now.duration! > seen + SAME_LENGTH)) return finish(failed("live"));
      if (!loaded()) return;
      if (seen === null) return lookAgain();
      if (asked) { clearTimeout(next); next = setTimeout(compare, SETTLE_MS); }
    }
    window.addEventListener("message", hear); signal.addEventListener("abort", stop); frame.addEventListener("load", start);
    document.body.appendChild(frame);
  });
}

const lane = taskLane(FRAMES_AT_ONCE);
/** The video's length, or why there is none. Never throws. A read that is aborted while it waits opens no frame. */
export async function readYoutubeLength(videoId: string, signal: AbortSignal): Promise<VideoLength> {
  if (!VIDEO_ID.test(videoId)) return failed("unavailable");
  return lane(async () => (signal.aborted ? failed("unread") : askFrame(videoId, signal)));
}
