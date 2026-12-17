/**
 * Sample media for the CV form photo and the Video Highlights step, made at capture time in a temporary folder (never committed): two photos (JPG) and
 * one or more clips (WebM; the staging capture makes two of 65 seconds, so the footage total passes 2:00) and, with `final`, the editor's final video (a 20-second MP4).
 * Uses macOS tools (qlmanage, sips) or, on Linux, ImageMagick (convert), and FFmpeg. Everything shown is test data.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** A flat illustration of the player (square: qlmanage renders SVG thumbnails square), turned into a JPG. */
function photo(dir, name, { shirt, number, skin, sky, pose }) {
  const stripes = Array.from({ length: 8 }, (_, i) => `<rect x="${i * 150}" y="760" width="75" height="440" fill="#2a7330"/>`).join("");
  const arms = pose === "up" ? `<path d="M-150 -40 L-260 -260" stroke="${skin}" stroke-width="46" stroke-linecap="round"/><path d="M150 -40 L260 -260" stroke="${skin}" stroke-width="46" stroke-linecap="round"/>`
    : `<path d="M-150 -40 L-210 170" stroke="${skin}" stroke-width="46" stroke-linecap="round"/><path d="M150 -40 L210 170" stroke="${skin}" stroke-width="46" stroke-linecap="round"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs>
<rect width="1200" height="1200" fill="url(#s)"/><rect y="760" width="1200" height="440" fill="#2f7d32"/>${stripes}<rect y="760" width="1200" height="6" fill="#e8f5e9" opacity=".75"/>
<g transform="translate(600 560)">${arms}<rect x="-110" y="250" width="90" height="300" rx="30" fill="#1b1b1f"/><rect x="20" y="250" width="90" height="300" rx="30" fill="#1b1b1f"/>
<path d="M-160 -60 Q-140 -110 -70 -120 L70 -120 Q140 -110 160 -60 L135 280 L-135 280 Z" fill="${shirt}"/><circle cy="-210" r="82" fill="${skin}"/>
<text y="130" text-anchor="middle" font-family="Helvetica" font-weight="700" font-size="170" fill="#1d3b5c">${number}</text></g>
<circle cx="930" cy="1080" r="56" fill="#fff" stroke="#222" stroke-width="6"/></svg>`;
  const svgFile = path.join(dir, `${name}.svg`); fs.writeFileSync(svgFile, svg);
  if (process.platform === "darwin") {
    execFileSync("qlmanage", ["-t", "-s", "1200", "-o", dir, svgFile], { stdio: "ignore" });
    execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "85", `${svgFile}.png`, "--out", path.join(dir, `${name}.jpg`)], { stdio: "ignore" });
    fs.rmSync(`${svgFile}.png`);
  } else execFileSync("convert", [svgFile, "-quality", "85", path.join(dir, `${name}.jpg`)], { stdio: "ignore" }); // Linux: ImageMagick
  fs.rmSync(svgFile);
  return path.join(dir, `${name}.jpg`);
}

/** `seconds` (default 8) of a striped pitch with a ball that crosses it again and again (VP9 WebM, which every Chromium plays). The footage rule needs 2:00 in total on staging. */
function clip(dir, name, seconds = 8, variant = 0) {
  const file = path.join(dir, `${name}.webm`);
  const stripes = Array.from({ length: 6 }, (_, i) => `drawbox=x=${i * 160}:y=0:w=80:h=540:color=0x2a7330:t=fill`).join(",");
  const vf = `[0]${stripes},drawbox=x=476:y=0:w=4:h=540:color=0xe8f5e9:t=fill[bg];[1]format=rgba,geq=r=255:g=255:b=255:a='if(lte(hypot(X-14,Y-14),13),255,0)'[ball];[bg][ball]overlay=x='40+mod(t*105\,880)':y='250+70*sin(t*${(1.6 + variant * 0.5).toFixed(1)})':shortest=1,format=yuv420p`;
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", `color=c=0x2f7d32:s=960x540:r=30:d=${seconds}`, "-f", "lavfi", "-i", `color=c=white:s=28x28:r=30:d=${seconds}`, "-filter_complex", vf, "-c:v", "libvpx-vp9", "-b:v", seconds > 30 ? "250k" : "600k", "-deadline", "realtime", "-cpu-used", "8", file]);
  return file;
}

/** The editor's final video: a 20-second H.264 MP4 of the same test pitch (the Editor Task Modal takes MP4, MOV or WebM). */
function finalVideo(dir) {
  const webm = clip(dir, "final-src", 20, 2), file = path.join(dir, "final-highlights.mp4");
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", webm, "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-pix_fmt", "yuv420p", "-movflags", "+faststart", file]);
  fs.rmSync(webm);
  return file;
}

/** Writes the samples for this player into `dir` and returns their paths. */
export function makeSamples(dir, player, { clipSeconds = 8, clips = 1, final = false } = {}) {
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const photos = [
    photo(dir, "photo-1", { shirt: "#f5f5f5", number: 9, skin: "#c68b59", sky: ["#1d3b5c", "#3f6f8f"], pose: "down" }),
    photo(dir, "photo-2", { shirt: "#f5f5f5", number: 9, skin: "#c68b59", sky: ["#2b2350", "#5b4b8a"], pose: "up" }),
  ];
  const files = Array.from({ length: clips }, (_, i) => clip(dir, `clip-${i + 1}`, clipSeconds, i));
  return { photos, clip: files[0], clips: files, ...(final ? { final: finalVideo(dir) } : {}) };
}
