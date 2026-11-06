/** Pure pieces of the demo video made by helium.ts for the `fxp-qa` skill: frame timing, the ffmpeg arguments and the blur style sheet. */
export type VideoFrame = { file: string; seconds: number };

const LAST_FRAME_MINIMUM_SECONDS = 0.1;

/**
 * ffconcat list that shows each frame until the next one arrived, so the video keeps real time even though a screencast sends frames only when the page paints.
 * ffmpeg ignores the duration of the final entry, so the last file is listed twice.
 */
export const concatList = (frames: readonly VideoFrame[], endSeconds: number): string => {
  const ordered = [...frames].sort((a, b) => a.seconds - b.seconds);
  const last = ordered.at(-1);
  if (!last) throw new Error("No frames were recorded.");
  const lines = ["ffconcat version 1.0"];
  ordered.forEach((frame, index) => {
    const next = ordered[index + 1]?.seconds ?? Math.max(endSeconds, frame.seconds + LAST_FRAME_MINIMUM_SECONDS);
    lines.push(`file '${frame.file}'`, `duration ${(next - frame.seconds).toFixed(3)}`);
  });
  lines.push(`file '${last.file}'`);
  return `${lines.join("\n")}\n`;
};

/** H.264 without an audio track, on a fixed canvas so a viewport change mid-run (1440 to 390 px) is letterboxed, not stretched. Plays in a browser, and starts before the download ends. */
export const ffmpegArgs = (list: string, output: string): string[] => [
  "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", list,
  "-an",
  "-vf", "scale=1600:900:force_original_aspect_ratio=decrease:out_range=tv,pad=1600:900:(ow-iw)/2:(oh-ih)/2,format=yuv420p",
  "-r", "12", "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-movflags", "+faststart",
  output
];

/** Runs in the page. An adopted style sheet leaves the DOM alone, so it cannot cause a hydration warning that would read as an app error. An invalid selector throws here rather than silently leaving data unblurred. */
export const applyBlur = (selector: string) => {
  document.querySelector(selector);
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`${selector} { filter: blur(6px) !important; }`);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
};
