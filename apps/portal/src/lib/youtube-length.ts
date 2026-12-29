import { taskLane } from "./task-lane";

/**
 * Issue #877: the length of a YouTube video, read in the browser with YouTube's embed player (IFrame Player API). There is no API key and no server lookup (owner decision).
 * Nothing here runs, and YouTube is not contacted, until a caller asks for a video. YouTube gets the video's id and the page's origin, nothing about the player.
 *
 * What the player really answers (measured 30 Dec 2026):
 * - a finished video has its length as soon as the player is ready, so nothing plays;
 * - a live stream answers 0 then, and the time streamed so far once it plays. `isLive` in `getVideoData()` is already true at that moment. That field is not in YouTube's reference,
 *   so a length that came only after playing is taken only while the field says the video is not live;
 * - a private, a deleted and a non-embeddable video all give error 150 with the same data, so one message has to cover the three.
 */
const API_URL = "https://www.youtube.com/iframe_api", EMBED_HOST = "https://www.youtube-nocookie.com";
/** Players open at once: a form takes 80 links, and a phone cannot run 80 players. */
const PLAYERS_AT_ONCE = 4;
const GIVE_UP_MS = 15_000, LOOK_AGAIN_MS = 250;
const VIDEO_ID = /^[\w-]{11}$/;

/** Why a length could not be read. `unavailable`: no such public video. `closed`: YouTube does not open it here. `unread`: no answer, or an error that may pass. */
export type LengthProblem = "unavailable" | "closed" | "live" | "unread";
export type VideoLength = { state: "reading" } | { state: "read"; seconds: number } | { state: "failed"; problem: LengthProblem };
export const READING: VideoLength = { state: "reading" };
const failed = (problem: LengthProblem): VideoLength => ({ state: "failed", problem });
/** YouTube's error codes: 2 a bad id, 100 removed or private, 101 and 150 not allowed in an embed. Any other (5, 153) may pass. */
const PROBLEM_OF_ERROR: Record<number, LengthProblem> = { 2: "unavailable", 100: "unavailable", 101: "closed", 150: "closed" };

type EmbedPlayer = { getDuration(): number; getVideoData?(): { isLive?: boolean }; mute(): void; playVideo(): void; destroy(): void };
type EmbedApi = { Player: new (slot: HTMLElement, options: {
  host: string; width: number; height: number; videoId: string; playerVars: Record<string, string | number>;
  events: { onReady: (event: { target: EmbedPlayer }) => void; onError: (event: { data: number }) => void };
}) => EmbedPlayer };
declare global { interface Window { YT?: Partial<EmbedApi>; onYouTubeIframeAPIReady?: () => void } }

let api: Promise<EmbedApi> | null = null;
/** YouTube's script, added to the page once. A load that fails is forgotten, so the next read tries again. */
function embedApi(): Promise<EmbedApi> {
  if (window.YT?.Player) return Promise.resolve(window.YT as EmbedApi);
  api ??= new Promise<EmbedApi>((resolve, reject) => {
    const script = document.createElement("script");
    const giveUp = () => { clearTimeout(timer); script.remove(); api = null; window.YT = undefined; reject(new Error("The YouTube player did not load.")); };
    const timer = setTimeout(giveUp, GIVE_UP_MS);
    window.onYouTubeIframeAPIReady = () => { clearTimeout(timer); resolve(window.YT as EmbedApi); };
    script.src = API_URL; script.async = true; script.onerror = giveUp;
    document.head.appendChild(script);
  });
  return api;
}

/** One hidden player for one video, gone as soon as it answered. */
function askPlayer(youtube: EmbedApi, videoId: string, signal: AbortSignal): Promise<VideoLength> {
  return new Promise(resolve => {
    const box = document.createElement("div"), slot = document.createElement("div");
    box.inert = true; box.setAttribute("aria-hidden", "true");
    box.style.cssText = "position:fixed;top:0;left:-9999px;width:200px;height:200px";
    box.appendChild(slot); document.body.appendChild(box);
    let player: EmbedPlayer | null = null, again: ReturnType<typeof setInterval> | undefined, settled = false;
    const finish = (answer: VideoLength) => {
      if (settled) return;
      settled = true; clearTimeout(timer); clearInterval(again); signal.removeEventListener("abort", stop);
      try { player?.destroy(); } catch { /* the player never started */ }
      box.remove(); resolve(answer);
    };
    const stop = () => finish(failed("unread")), timer = setTimeout(stop, GIVE_UP_MS);
    signal.addEventListener("abort", stop);
    /** `played`: the video had no length until it played, as a live stream has none. */
    const look = (target: EmbedPlayer, played: boolean) => {
      const seconds = Math.floor(target.getDuration()), live = target.getVideoData?.().isLive;
      if (live) finish(failed("live"));
      else if (seconds > 0 && Number.isFinite(seconds) && (!played || live === false)) finish({ state: "read", seconds });
    };
    player = new youtube.Player(slot, {
      host: EMBED_HOST, width: 200, height: 200, videoId, playerVars: { playsinline: 1, controls: 0, disablekb: 1, origin: window.location.origin },
      events: {
        onReady: ({ target }) => {
          if (settled) return;
          look(target, false);
          if (settled) return;
          target.mute(); target.playVideo();
          again = setInterval(() => look(target, true), LOOK_AGAIN_MS);
        },
        onError: ({ data }) => finish(failed(PROBLEM_OF_ERROR[data] ?? "unread")),
      },
    });
    // An answer that came while the player was still being made.
    if (settled) try { player.destroy(); } catch { /* already gone */ }
  });
}

const lane = taskLane(PLAYERS_AT_ONCE);
/** The video's length in whole seconds, or why there is none. Never throws. A read that is aborted while it waits opens no player. */
export async function readYoutubeLength(videoId: string, signal: AbortSignal): Promise<VideoLength> {
  if (!VIDEO_ID.test(videoId)) return failed("unavailable");
  try {
    const youtube = await embedApi();
    return await lane(async () => (signal.aborted ? failed("unread") : askPlayer(youtube, videoId, signal)));
  } catch { return failed("unread"); }
}
