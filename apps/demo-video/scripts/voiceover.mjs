/**
 * Voiceover: one WAV per step from script.md with the local Kokoro TTS (~/.local/share/claude-tts/speak, voice af_heart), loudness normalised (EBU R128, -16 LUFS).
 * Writes assets/vo/step-<n>.wav and assets/vo/lines.json ({ n, text, seconds }). Run: node scripts/voiceover.mjs
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SPEAK = process.env.SPEAK ?? path.join(os.homedir(), ".local/share/claude-tts/speak"), VOICE = process.env.VOICE ?? "af_heart";
const rows = fs.readFileSync(path.join(ROOT, "script.md"), "utf8").split("\n").filter(line => /^\| \d /.test(line))
  .map(line => line.split("|").map(cell => cell.trim())).map(cells => ({ n: Number(cells[1].split(" ")[0]), text: cells[3] }));
const spoken = text => text.replace(/€([\d,]+)\.00/g, (_, n) => `${Number(n.replace(/,/g, "")).toLocaleString("en-US")} euros`).replace(/2,500 euros/g, "two thousand five hundred euros");
const dir = path.join(ROOT, "assets/vo"); fs.mkdirSync(dir, { recursive: true });
const lines = [];
for (const row of rows) {
  const raw = path.join(dir, `raw-${row.n}.wav`), out = path.join(dir, `step-${row.n}.wav`);
  execFileSync(SPEAK, [spoken(row.text), "--voice", VOICE, "--save", raw], { stdio: "ignore" });
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", raw, "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "48000", "-ac", "2", out]);
  fs.rmSync(raw);
  const seconds = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out], { encoding: "utf8" }).trim());
  lines.push({ ...row, seconds: Math.round(seconds * 100) / 100 }); console.log(row.n, seconds.toFixed(2));
}
fs.writeFileSync(path.join(dir, "lines.json"), JSON.stringify(lines, null, 2) + "\n");
