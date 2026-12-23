/**
 * Voiceover: one WAV per step from script.md with the local Kokoro TTS (~/.local/share/claude-tts/speak, or the kokoro-tts CLI on Linux; voice af_heart), loudness normalised (EBU R128, -16 LUFS).
 * Each sentence is spoken on its own and joined with a short pause, so the build can show one caption per sentence at the time it is said.
 * A line may have parts, split with ` // `: each part is its own file. A part that begins with `[[Marker label]]` starts at that capture marker (the label is not spoken);
 * a part without one starts when the next person acts in that step (the next role marker).
 * Writes assets/vo/step-<n>.wav (or step-<n>-<k>.wav per part) and assets/vo/lines.json
 * ({ n, text, seconds, groups: [{ file, text, anchor?, seconds, parts: [{ text, start, seconds }] }] }). Run: node scripts/voiceover.mjs
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SPEAK = process.env.SPEAK ?? path.join(os.homedir(), ".local/share/claude-tts/speak"), VOICE = process.env.VOICE ?? "af_heart", GAP = 0.3;
/** Linux: no `speak` wrapper, so the kokoro-tts CLI is called with the model files in ~/.local/share/kokoro-tts (KOKORO_DIR). */
const KOKORO = process.env.KOKORO_DIR ?? path.join(os.homedir(), ".local/share/kokoro-tts");
function tts(text, out) {
  if (fs.existsSync(SPEAK)) return execFileSync(SPEAK, [text, "--voice", VOICE, "--save", out], { stdio: "ignore" });
  const txt = `${out}.txt`; fs.writeFileSync(txt, `${text}\n`);
  execFileSync("kokoro-tts", [txt, out, "--voice", VOICE, "--lang", "en-us", "--model", path.join(KOKORO, "kokoro-v1.0.onnx"), "--voices", path.join(KOKORO, "voices-v1.0.bin")], { stdio: "ignore" });
  fs.rmSync(txt);
}
const rows = fs.readFileSync(path.join(ROOT, "script.md"), "utf8").split("\n").filter(line => /^\| \d+ /.test(line))
  .map(line => line.split("|").map(cell => cell.trim())).map(cells => ({ n: Number(cells[1].split(" ")[0]), role: cells[2], text: cells[3] }));
const spoken = text => text.replace(/€([\d,]+)\.00/g, (_, n) => `${Number(n.replace(/,/g, "")).toLocaleString("en-US")} euros`).replace(/2,500 euros/g, "two thousand five hundred euros");
const sentences = text => text.split(/(?<=[.?!])\s+(?=[A-Z])/).map(s => s.trim()).filter(Boolean);
const duration = file => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" }).trim());
const r2 = n => Math.round(n * 100) / 100;
const dir = path.join(ROOT, "assets/vo"); fs.mkdirSync(dir, { recursive: true });
/** Speaks `text` sentence by sentence into `out`, GAP seconds apart, normalised once. Returns the sentences' start times and lengths. */
function speak(text, out, tag) {
  const parts = [], raws = []; let at = 0;
  for (const [k, sentence] of sentences(text).entries()) {
    const raw = path.join(dir, `raw-${tag}-${k}.wav`);
    tts(spoken(sentence), raw);
    const seconds = duration(raw); parts.push({ text: sentence, start: r2(at), seconds: r2(seconds) }); raws.push(raw); at += seconds + GAP;
  }
  const chain = raws.map((_, k) => `[${k}]aresample=48000,aformat=channel_layouts=stereo${k < raws.length - 1 ? `,apad=pad_dur=${GAP}` : ""}[a${k}]`).join(";");
  const filter = `${chain};${raws.map((_, k) => `[a${k}]`).join("")}concat=n=${raws.length}:v=0:a=1,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000`;
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...raws.flatMap(raw => ["-i", raw]), "-filter_complex", filter, "-ac", "2", out]);
  for (const raw of raws) fs.rmSync(raw);
  return { seconds: r2(duration(out)), parts };
}
for (const old of fs.readdirSync(dir).filter(f => /^step-.*\.wav$/.test(f))) fs.rmSync(path.join(dir, old));
const lines = [];
for (const row of rows) {
  const texts = row.text.split(/\s+\/\/\s+/), groups = texts.map((raw, k) => {
    const anchor = raw.match(/^\[\[(.+?)\]\]\s*/), text = anchor ? raw.slice(anchor[0].length) : raw;
    // An anchor counts only at the start of a part; anywhere else it would be spoken and captioned as text.
    if (text.includes("[[")) throw new Error(`step ${row.n}: a [[marker]] is only allowed at the start of a part: "${raw.slice(0, 60)}"`);
    const file = `assets/vo/step-${row.n}${texts.length > 1 ? `-${k + 1}` : ""}.wav`;
    return { file, text, ...(anchor ? { anchor: anchor[1] } : {}), ...speak(text, path.join(ROOT, file), `${row.n}-${k}`) };
  });
  const text = groups.map(g => g.text).join(" "), seconds = r2(groups.reduce((n, g) => n + g.seconds, 0));
  lines.push({ n: row.n, role: row.role, text, seconds, groups }); console.log(row.n, seconds.toFixed(2), groups.map(g => g.parts.length).join("+"));
}
fs.writeFileSync(path.join(dir, "lines.json"), JSON.stringify(lines, null, 2) + "\n");
