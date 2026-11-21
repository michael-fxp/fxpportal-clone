/**
 * Sample media for the CV and Video Highlights steps, made at capture time in a temporary folder (never committed): the player's own CV (one-page PDF), two photos (JPG) and
 * one short clip (WebM, under a minute, so it needs a title). Uses only macOS tools (qlmanage, sips) and FFmpeg. Everything shown is test data.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** A one-page A4 PDF built by hand: a dark header band with the name, then the sections as plain lines (Helvetica, ASCII only). */
function cvPdf(file, p) {
  const esc = s => s.replace(/[\\()]/g, c => `\\${c}`);
  const ops = ["0.11 0.23 0.36 rg 0 722 595 120 re f", "0.89 0.71 0.35 rg 48 736 60 4 re f", "BT 1 1 1 rg /F2 30 Tf 48 780 Td (" + esc(p.name) + ") Tj ET", "BT 0.85 0.89 0.93 rg /F1 13 Tf 48 756 Td (" + esc(p.headline) + ") Tj ET"];
  let y = 680;
  for (const [title, rows] of p.sections) {
    ops.push(`BT 0.11 0.23 0.36 rg /F2 14 Tf 48 ${y} Td (${esc(title.toUpperCase())}) Tj ET`, `0.85 0.87 0.9 rg 48 ${y - 8} 499 1 re f`); y -= 28;
    for (const row of rows) { ops.push(`BT 0.1 0.1 0.12 rg /F1 11.5 Tf 48 ${y} Td (${esc(row)}) Tj ET`); y -= 19; }
    y -= 16;
  }
  ops.push("BT 0.5 0.5 0.55 rg /F1 9 Tf 48 40 Td (Sample CV for a product demo. Test data only.) Tj ET");
  const stream = ops.join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let out = "%PDF-1.4\n"; const offsets = [];
  objects.forEach((body, i) => { offsets.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  fs.writeFileSync(file, out, "latin1");
}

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
  execFileSync("qlmanage", ["-t", "-s", "1200", "-o", dir, svgFile], { stdio: "ignore" });
  execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "85", `${svgFile}.png`, "--out", path.join(dir, `${name}.jpg`)], { stdio: "ignore" });
  fs.rmSync(svgFile); fs.rmSync(`${svgFile}.png`);
  return path.join(dir, `${name}.jpg`);
}

/** Eight seconds of a striped pitch with a ball that crosses it (VP9 WebM, which every Chromium plays). */
function clip(dir, name) {
  const file = path.join(dir, `${name}.webm`);
  const stripes = Array.from({ length: 6 }, (_, i) => `drawbox=x=${i * 160}:y=0:w=80:h=540:color=0x2a7330:t=fill`).join(",");
  const vf = `[0]${stripes},drawbox=x=476:y=0:w=4:h=540:color=0xe8f5e9:t=fill[bg];[1]format=rgba,geq=r=255:g=255:b=255:a='if(lte(hypot(X-14,Y-14),13),255,0)'[ball];[bg][ball]overlay=x='40+t*105':y='250+70*sin(t*1.6)':shortest=1,format=yuv420p`;
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=0x2f7d32:s=960x540:r=30:d=8", "-f", "lavfi", "-i", "color=c=white:s=28x28:r=30:d=8", "-filter_complex", vf, "-c:v", "libvpx-vp9", "-b:v", "600k", file]);
  return file;
}

/** Writes the samples for this player into `dir` and returns their paths. */
export function makeSamples(dir, player) {
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const cv = path.join(dir, `${player.first}-${player.last}-CV.pdf`);
  cvPdf(cv, {
    name: player.name, headline: `Striker  |  Born 2005  |  ${player.level}  |  ${player.email}`,
    sections: [
      ["Profile", ["Left-footed striker. Quick in behind, strong in the air, presses from the front.", `Goal: ${player.goal}.`]],
      ["Clubs", ["2024 to now    College first team, 21 games, 14 goals, 6 assists", "2022 to 2024   Regional academy U19, 38 games, 22 goals", "2019 to 2022   Youth club U16 and U17, captain"]],
      ["Strengths", ["Finishing with both feet  |  Movement in the box  |  Aerial duels", "Work rate: 11.4 km per game on average"]],
      ["Contact", [`Email: ${player.email}`, `WhatsApp: ${player.whatsapp}`]],
    ],
  });
  const photos = [
    photo(dir, "photo-1", { shirt: "#f5f5f5", number: 9, skin: "#c68b59", sky: ["#1d3b5c", "#3f6f8f"], pose: "down" }),
    photo(dir, "photo-2", { shirt: "#f5f5f5", number: 9, skin: "#c68b59", sky: ["#2b2350", "#5b4b8a"], pose: "up" }),
  ];
  return { cv, photos, clip: clip(dir, "clip-1") };
}
