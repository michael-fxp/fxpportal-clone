/**
 * Phase B: writes index.html (the HyperFrames root) from capture/marks.json and assets/vo/lines.json.
 *
 * - Each contiguous device segment (`assets/seg-<n>.mp4`) is mounted at its native resolution inside its matching
 *   reusable HyperFrames frame component:
 *     - Desktop (closer, admin, email): `compositions/macos-browser-frame.html` (traffic lights, tab title, neutral/masked URL)
 *     - Phone (player): `compositions/iphone11-frame.html` (414x896 @2x = 828x1792 screen, notch, bezel, side buttons)
 * - Brand palette: dark #091418 canvas with warm gold #C9A050 accents.
 * - Speed map: clicks and hovers at 1x, moves faster, typing and waits faster; each voiceover span slows smoothly (to 0.25x min)
 *   so no spoken sentence is ever cut.
 * - Overlays: the info card (sized to its content, centred at the very top), the step stepper directly under it, burned-in captions (bottom-centre,
 *   below the frames), and bank-number redaction boxes over full IBAN/account/routing numbers on the payment screen.
 * - Brisk markers (the closer form and the CV form, `brisk: true` in marks.json) get a shorter 1x window, so those forms move quickly.
 *
 * Run: node scripts/build.mjs   (then: npx hyperframes check)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const marks = JSON.parse(fs.readFileSync(path.join(ROOT, "capture/marks.json"), "utf8"));
const lines = JSON.parse(fs.readFileSync(path.join(ROOT, "assets/vo/lines.json"), "utf8"));

const W = 1920, H = 1080, TITLE = 3.0, OUTRO = 3.2, VO_LEAD = 0.45, VO_TAIL = 1.25;
const RATE = { idle: 1.85, focus: 1, typing: 3.6, wait: 8 }, FOCUS_BEFORE = 0.25, FOCUS_AFTER = 0.85, MIN_RATE = 0.25;
const BRISK_BEFORE = 0.08, BRISK_AFTER = 0.32; // owner change 2: short 1x windows on the closer form
const r2 = n => Math.round(n * 1000) / 1000;
const sec = ms => ms / 1000;
const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const escAttr = t => esc(t).replace(/'/g, "&#39;");

// ---------- Canvas geometry (1920x1080, zero overlap between info card, stepper, frame and captions) ----------
// Info card (content width, centred, max 1200px): y = 8..46. Stepper directly under it: y = 50..94.
// macOS browser window: 1480 x 874 at (220, 100), toolbar = 42px -> viewport (220, 142, 1480, 832), bottom at 974.
// Captions: bottom-centre, 12px from the bottom; two lines reach up to about y = 986, clear of the window.
const INFO = { top: 8, h: 38 }, STEPPER = { top: 50, h: 44 }, FRAME_TOP = 100;
const MAC = { x: 220, y: FRAME_TOP, w: 1480, h: 874, barH: 42, screenX: 220, screenY: FRAME_TOP + 42, screenW: 1480, screenH: 832 };
// iPhone 11 frame: SVG viewBox 462x924 rendered at 434x868 centered at (743, FRAME_TOP); scale = 868/924
const IP_SCALE = 868 / 924;
const IP = {
  x: 743, y: FRAME_TOP, w: 434, h: 868,
  screenX: 743 + 24 * IP_SCALE,
  screenY: FRAME_TOP + 14 * IP_SCALE,
  screenW: 414 * IP_SCALE,
  screenH: 896 * IP_SCALE,
  scale: IP_SCALE,
};

// ---------- Speed map ----------
const spans = {
  focus: marks.markers.filter(m => m.kind !== "role").map(m => m.brisk ? [sec(m.t) - BRISK_BEFORE, sec(m.t) + BRISK_AFTER] : [sec(m.t) - FOCUS_BEFORE, sec(m.t) + FOCUS_AFTER]),
  typing: marks.typing.map(s => [sec(s.tStart), sec(s.tEnd)]),
  wait: marks.waits.map(s => [sec(s.tStart), sec(s.tEnd)]),
};
const inAny = (list, t) => list.some(([a, b]) => t >= a && t < b);
const rateAt = t => inAny(spans.wait, t) ? RATE.wait : inAny(spans.typing, t) ? RATE.typing : inAny(spans.focus, t) ? RATE.focus : RATE.idle;

const rawSegs = marks.segments ?? [{
  id: 1, device: "desktop", file: "assets/raw.mp4",
  logical: marks.size, physical: marks.size,
  tStart: 0, tEnd: marks.durationMs, durationMs: marks.durationMs,
}];
const segBounds = rawSegs.map(s => sec(s.tStart)).filter(t => t > 0);

function segmentsOf(a, b, minPiece) {
  // Split at capture-segment boundaries so no speed piece spans two different device videos.
  const inner = segBounds.filter(t => t > a + 1e-4 && t < b - 1e-4);
  const subRanges = [a, ...inner, b];
  const all = [];
  for (let rIdx = 0; rIdx < subRanges.length - 1; rIdx++) {
    const sa = subRanges[rIdx], sb = subRanges[rIdx + 1];
    const out = [];
    for (let t = sa; t < sb - 1e-6; t += 0.05) {
      const end = Math.min(t + 0.05, sb), r = rateAt(t);
      const last = out.at(-1);
      if (last && last.rate === r) last.b = end; else out.push({ a: t, b: end, rate: r });
    }
    for (let i = 0; i < out.length; i++) {
      if (out.length > 1 && out[i].b - out[i].a < minPiece) {
        const j = i > 0 ? i - 1 : i + 1;
        out[j].a = Math.min(out[j].a, out[i].a);
        out[j].b = Math.max(out[j].b, out[i].b);
        out.splice(i, 1);
        i = -1;
      }
    }
    all.push(...out);
  }
  return all;
}

const roleMarks = n => marks.markers.filter(m => m.kind === "role" && m.step === n && m.caption);
const steps = marks.steps.map((s, i) => {
  const vo = lines.find(l => l.n === s.n), a = i === 0 ? 0 : sec(s.tStart), b = sec(s.tEnd);
  const groups = vo ? (vo.groups ?? [{ file: `assets/vo/step-${s.n}.wav`, text: vo.text, seconds: vo.seconds, parts: vo.parts }]) : [];
  const cuts = [];
  for (const g of groups.slice(1)) {
    const after = cuts.at(-1) ?? a;
    const m = marks.markers.find(x => x.step === s.n && sec(x.t) > after && (g.anchor ? x.label === g.anchor : x.kind === "role" && x.caption));
    if (!m) throw new Error(`step ${s.n}: no ${g.anchor ? `marker "${g.anchor}"` : "role marker"} after ${after.toFixed(2)} s for "${g.text.slice(0, 40)}"`);
    cuts.push(sec(m.t));
  }
  const edges = [a, ...cuts, b];
  const stepSpans = edges.slice(0, -1).map((x, k) => ({ a: x, b: edges[k + 1], vo: groups[k] }));
  return { ...s, a, b, vo, groups, spans: stepSpans };
});

function ramp(minPiece) {
  let outT = TITLE;
  const piecesAll = [];
  for (const s of steps) {
    s.outStart = outT;
    for (const span of s.spans) {
      let pieces = segmentsOf(span.a, span.b, minPiece);
      const dur = () => pieces.reduce((n, p) => n + (p.b - p.a) / p.rate, 0);
      const need = VO_LEAD + (span.vo?.seconds ?? 0) + VO_TAIL;
      for (let k = 0; k < 30 && dur() < need && pieces.some(p => p.rate > MIN_RATE); k++) {
        const f = need / dur();
        pieces = pieces.map(p => ({ ...p, rate: Math.max(MIN_RATE, p.rate / f) }));
      }
      if (dur() < need - 0.01) throw new Error(`step ${s.n}: a voice part needs ${need.toFixed(2)} s but its footage gives at most ${dur().toFixed(2)} s at ${MIN_RATE}x`);
      span.outStart = outT;
      for (const p of pieces) {
        const d = (p.b - p.a) / p.rate;
        piecesAll.push({ ...p, outA: outT, outB: outT + d });
        outT += d;
      }
      span.outEnd = outT;
    }
    s.outEnd = outT;
  }
  return { pieces: piecesAll, end: outT };
}

// Ensure every individual video clip stays well under the 512-point rate lane limit.
let minPiece = 0.25, built = ramp(minPiece);
const segClipsOf = pieces => rawSegs.map(seg => {
  const sa = sec(seg.tStart), sb = sec(seg.tEnd);
  const mine = pieces.filter(p => (p.a + p.b) / 2 >= sa && (p.a + p.b) / 2 < sb);
  if (!mine.length) return null;
  const outStart = mine[0].outA, outEnd = mine.at(-1).outB;
  const points = [];
  for (const g of mine) {
    points.push({ t: r2(g.outA - outStart), v: r2(g.rate) });
    points.push({ t: r2(Math.max(g.outA, g.outB - 0.001) - outStart), v: r2(g.rate) });
  }
  return { ...seg, outStart, outEnd, outDur: outEnd - outStart, points };
}).filter(Boolean);

let videoClips = segClipsOf(built.pieces);
while (videoClips.some(c => c.points.length > 512)) {
  minPiece = r2(minPiece + 0.05);
  built = ramp(minPiece);
  videoClips = segClipsOf(built.pieces);
}

const FOOT_END = built.end, TOTAL = r2(FOOT_END + OUTRO);
const toOut = t => {
  const s = built.pieces.find(g => t >= g.a && t < g.b) ?? (t < built.pieces[0].a ? built.pieces[0] : built.pieces.at(-1));
  return s.outA + (Math.min(Math.max(t, s.a), s.b) - s.a) / s.rate;
};

// ---------- Overlays (info cards, bank masks, voiceovers, captions) ----------
const cards = [];
for (const s of steps) {
  const roles = roleMarks(s.n), id = k => roles.length ? `info-${s.n}${"abcdefgh"[k]}` : `info-${s.n}`;
  let a = s.outStart, role = s.role, caption = s.caption;
  roles.forEach((m, k) => {
    const cut = toOut(sec(m.t));
    if (cut > a + 0.05) cards.push({ id: id(k), role, caption, a, b: cut });
    a = cut; role = m.label; caption = m.caption;
  });
  cards.push({ id: id(roles.length), role, caption, a, b: s.outEnd });
}

// ---------- Device frames (macOS browser frame per URL change on desktop, iPhone 11 frame on phone) ----------
const chromeEvents = (marks.chrome ?? []).slice().sort((a, b) => a.t - b.t);
const frameClips = [];
const roleAt = t => (cards.find(cd => t >= cd.a - 0.01 && t < cd.b) ?? {}).role ?? "";
let macIdx = 0, phoneIdx = 0;

for (const vc of videoClips) {
  if (vc.device === "phone") {
    frameClips.push({
      kind: "phone",
      id: `iphone-frame-${++phoneIdx}`,
      src: "compositions/iphone11-frame.html",
      a: vc.outStart,
      b: vc.outEnd,
      vars: { time: "9:41", finish: "graphite" },
    });
  } else {
    // Split desktop chrome frames cleanly whenever the neutral URL or tab title changes inside this segment.
    const sa = vc.tStart, sb = vc.tEnd;
    const initial = [...chromeEvents].reverse().find(e => e.t <= sa + 50) ?? { url: "portal-staging.futxperform1.workers.dev", title: "FUTXPERFORM Portal", theme: "dark" };
    const inside = chromeEvents.filter(e => e.t > sa + 50 && e.t < sb - 50);
    const cuts = [{ tOut: vc.outStart, url: initial.url, title: initial.title, theme: initial.theme ?? "dark" }];
    for (const ev of inside) {
      const tOut = toOut(sec(ev.t));
      if (tOut > cuts.at(-1).tOut + 0.15 && tOut < vc.outEnd - 0.1) {
        cuts.push({ tOut, url: ev.url, title: ev.title, theme: ev.theme ?? "dark" });
      }
    }
    // Also cut at every role change so the toolbar shows who is using the portal.
    for (const cd of cards) if (cd.a > vc.outStart + 0.15 && cd.a < vc.outEnd - 0.1) {
      const prev = [...cuts].reverse().find(c => c.tOut <= cd.a);
      if (Math.abs(prev.tOut - cd.a) > 0.05) cuts.push({ ...prev, tOut: cd.a });
    }
    cuts.sort((x, y) => x.tOut - y.tOut);
    for (let k = 0; k < cuts.length; k++) {
      const a = cuts[k].tOut, b = k + 1 < cuts.length ? cuts[k + 1].tOut : vc.outEnd;
      if (b - a < 0.05) continue;
      // Double-check safety: never allow any invite token query string in the address bar.
      const safeUrl = cuts[k].url.replace(/token=[^&\s]+/gi, "token=••••");
      frameClips.push({
        kind: "desktop",
        id: `macos-frame-${++macIdx}`,
        src: "compositions/macos-browser-frame.html",
        a,
        b,
        vars: { url: safeUrl, title: cuts[k].title, theme: cuts[k].theme, role: roleAt(a) },
      });
    }
  }
}

const masks = [];
for (let i = 0; i < marks.masks.length; i++) {
  const m = marks.masks[i], next = marks.masks[i + 1];
  if (!m.rects.length) continue;
  const a = toOut(sec(m.t) - 0.18), b = toOut(sec(next ? next.t : m.t + 1000) + 0.18);
  const isPhone = m.device === "phone";
  const ox = isPhone ? IP.screenX : MAC.screenX;
  const oy = isPhone ? IP.screenY : MAC.screenY;
  const sc = isPhone ? IP.scale : MAC.screenW / marks.size.w;
  m.rects.forEach((r, k) => masks.push({
    id: `mask-${i}-${k}`,
    a, b,
    x: ox + (r[0] - 4) * sc,
    y: oy + (r[1] - 2) * sc,
    w: (r[2] + 8) * sc,
    h: (r[3] + 4) * sc,
  }));
}

const voices = steps.flatMap(s => s.spans.filter(span => span.vo).map((span, k) => ({
  id: s.groups.length > 1 ? `vo-${s.n}-${k + 1}` : `vo-${s.n}`,
  src: span.vo.file,
  a: span.outStart + VO_LEAD,
  seconds: span.vo.seconds,
  span,
})));

let capN = 0;
const caps = voices.flatMap(v => {
  const parts = v.span.vo.parts?.length ? v.span.vo.parts : [{ text: v.span.vo.text ?? "", start: 0, seconds: v.seconds }];
  return parts.map((p, k) => ({
    id: `cap-${++capN}`,
    text: p.text,
    a: v.a + p.start - 0.08,
    b: parts[k + 1] ? v.a + parts[k + 1].start - 0.1 : Math.min(v.a + v.seconds + 0.35, v.span.outEnd - 0.05),
  }));
});

const LABELS = marks.steps.map(s => s.label);

const css = `
  :root {
    --ground: #091418;
    --surface: #0f1e23;
    --ink: #f7f4ec;
    --muted: rgba(247, 244, 236, 0.68);
    --accent: #c9a050;
    --accent-hi: #e3c27a;
    --line: rgba(201, 160, 80, 0.22);
    --font: "Inter", -apple-system, BlinkMacSystemFont, sans-serif;
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: var(--ground); }
  body > #root {
    position: relative;
    width: ${W}px;
    height: ${H}px;
    font-family: var(--font);
    color: var(--ink);
    background:
      radial-gradient(960px 580px at 50% 42%, rgba(201, 160, 80, 0.11) 0%, rgba(201, 160, 80, 0) 68%),
      radial-gradient(880px 540px at 18% 12%, rgba(36, 98, 104, 0.16) 0%, rgba(9, 20, 24, 0) 65%),
      radial-gradient(820px 520px at 84% 86%, rgba(201, 160, 80, 0.08) 0%, rgba(9, 20, 24, 0) 64%),
      var(--ground);
  }
  /* Footage screen wrappers (z-index 2, seated cleanly inside the macOS window / iPhone 11 aperture) */
  .screen-desktop-wrap {
    position: absolute;
    left: ${MAC.screenX}px;
    top: ${MAC.screenY}px;
    width: ${MAC.screenW}px;
    height: ${MAC.screenH}px;
    border-radius: 0 0 13px 13px;
    overflow: hidden;
    z-index: 2;
  }
  .screen-phone-wrap {
    position: absolute;
    left: ${r2(IP.screenX - 0.5)}px;
    top: ${r2(IP.screenY - 0.5)}px;
    width: ${r2(IP.screenW + 1)}px;
    height: ${r2(IP.screenH + 1)}px;
    border-radius: 37px;
    overflow: hidden;
    z-index: 2;
  }
  .screen-video {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
  }
  /* Reusable HyperFrames device-frame hosts (z-index 4, transparent viewport over the video) */
  .frame-desktop {
    position: absolute;
    left: ${MAC.x}px;
    top: ${MAC.y}px;
    width: ${MAC.w}px;
    height: ${MAC.h}px;
    z-index: 4;
    pointer-events: none;
  }
  .frame-phone {
    position: absolute;
    left: ${IP.x}px;
    top: ${IP.y}px;
    width: ${IP.w}px;
    height: ${IP.h}px;
    z-index: 4;
    pointer-events: none;
  }
  /* Bank-number redaction boxes (z-index 3, over video, beneath phone bezel) */
  .mask {
    position: absolute;
    z-index: 3;
    border-radius: 6px;
    background: #14272d;
    box-shadow: inset 0 0 0 1px rgba(201, 160, 80, 0.35);
  }
  .mask span {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    padding-right: 8px;
    color: rgba(247, 244, 236, 0.72);
    font: 600 12px/1 var(--font);
    letter-spacing: 0.16em;
  }
  /* Step stepper, directly under the info card */
  #stepper {
    position: absolute;
    left: 28px;
    right: 28px;
    top: ${STEPPER.top}px;
    height: ${STEPPER.h}px;
    z-index: 10;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .st {
    display: flex;
    align-items: center;
    gap: 6px;
    opacity: 0.3;
    font: 600 13.5px/1 var(--font);
    white-space: nowrap;
    color: var(--ink);
  }
  .st b {
    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    border: 1.5px solid rgba(247, 244, 236, 0.55);
    font: 700 11.5px/1 var(--font);
  }
  .st.on b {
    background: var(--accent);
    border-color: var(--accent);
    color: #091418;
  }
  .st.on { color: var(--ink); }
  /* Info card: sized to its content and centred directly above the stepper, above both device frames */
  .info {
    position: absolute;
    left: 28px;
    right: 28px;
    top: ${INFO.top}px;
    height: ${INFO.h}px;
    z-index: 12;
    display: flex;
    justify-content: center;
  }
  .info .box {
    width: fit-content;
    max-width: 1200px;
    height: 100%;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    padding: 0 18px 0 8px;
    border-radius: 10px;
    background: rgba(15, 30, 35, 0.9);
    border: 1px solid var(--line);
    font: 500 15px/1 var(--font);
    color: rgba(247, 244, 236, 0.94);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    opacity: 0;
  }
  .info .role {
    display: inline-block;
    margin-right: 7px;
    padding: 2px 9px;
    border-radius: 999px;
    background: rgba(201, 160, 80, 0.22);
    color: var(--accent-hi);
    font-weight: 700;
    font-size: 12px;
    letter-spacing: 0.02em;
  }
  /* Burned-in voiceover captions (bottom-centre, completely below both device frames) */
  .cap {
    position: absolute;
    left: 300px;
    right: 300px;
    bottom: 12px;
    z-index: 11;
    display: flex;
    justify-content: center;
    align-items: flex-end;
  }
  .cap p {
    max-width: 1280px;
    padding: 7px 18px;
    border-radius: 10px;
    background: rgba(9, 20, 24, 0.86);
    border: 1px solid rgba(201, 160, 80, 0.22);
    font: 500 23px/1.3 var(--font);
    color: var(--ink);
    text-align: center;
    opacity: 0;
  }
  /* Title & Outro cards */
  .card {
    position: absolute;
    inset: 0;
    z-index: 20;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 18px;
    background:
      radial-gradient(900px 540px at 50% 42%, rgba(201, 160, 80, 0.16) 0%, rgba(9, 20, 24, 0) 68%),
      var(--ground);
  }
  .card .eyebrow { font: 700 18px/1 var(--font); letter-spacing: 0.32em; color: var(--accent); opacity: 0; }
  .card h1 { font: 800 84px/1.05 var(--font); letter-spacing: -0.035em; text-align: center; opacity: 0; }
  .card p { font: 500 25px/1.4 var(--font); color: var(--muted); text-align: center; opacity: 0; }
`;

const html = `<!doctype html>
<html lang="en" data-resolution="landscape">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${W}, height=${H}" />
    <!-- Generated by scripts/build.mjs from capture/marks.json (seed ${marks.seed}) and assets/vo/lines.json. Edit the script, not this file. -->
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>${css}</style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${TOTAL}" data-width="${W}" data-height="${H}">
      <div id="title" class="card clip" data-start="0" data-duration="${TITLE}" data-track-index="20" data-track-kind="graphics">
        <div class="eyebrow" id="title-eyebrow">FUTXPERFORM PORTAL</div>
        <h1 id="title-h">Player onboarding</h1>
        <p id="title-p">Closer setup to Video Highlights. Test data.</p>
      </div>
${videoClips.map(vc => `      <div class="${vc.device === "phone" ? "screen-phone-wrap" : "screen-desktop-wrap"}">
        <video id="seg-${vc.id}" class="screen-video clip" src="${vc.file}" muted data-start="${r2(vc.outStart)}" data-duration="${r2(vc.outDur)}" data-media-start="0" data-track-index="0" data-automation='${JSON.stringify({ version: 1, lanes: [{ target: "rate", points: vc.points }] })}'></video>
      </div>`).join("\n")}
${masks.map(m => `      <div id="${m.id}" class="mask clip" data-start="${r2(m.a)}" data-duration="${r2(m.b - m.a)}" data-track-index="3" style="left:${r2(m.x)}px;top:${r2(m.y)}px;width:${r2(m.w)}px;height:${r2(m.h)}px"><span>••••</span></div>`).join("\n")}
${frameClips.map(fc => `      <div id="${fc.id}" class="${fc.kind === "phone" ? "frame-phone" : "frame-desktop"} clip" data-composition-id="${fc.id}" data-composition-src="${fc.src}" data-variable-values='${escAttr(JSON.stringify(fc.vars))}' data-start="${r2(fc.a)}" data-duration="${r2(fc.b - fc.a)}" data-track-index="4" data-track-kind="graphics"></div>`).join("\n")}
      <div id="stepper" class="clip" data-start="${TITLE}" data-duration="${r2(FOOT_END - TITLE)}" data-track-index="10" data-track-kind="graphics">
${LABELS.map((l, i) => `        <div class="st" id="st-${i + 1}"><b>${i + 1}</b>${esc(l)}</div>`).join("\n")}
      </div>
${cards.map(c => `      <div id="${c.id}" class="info clip" data-start="${r2(c.a)}" data-duration="${r2(c.b - c.a)}" data-track-index="12" data-track-kind="graphics"><div class="box"><span class="role">${esc(c.role)}</span>${esc(c.caption)}</div></div>`).join("\n")}
      <div id="captions" data-track-kind="captions">
${caps.map(c => `        <div id="${c.id}" class="cap clip" data-start="${r2(c.a)}" data-duration="${r2(c.b - c.a)}" data-track-index="11"><p>${esc(c.text)}</p></div>`).join("\n")}
      </div>
${voices.map(v => `      <audio id="${v.id}" class="clip" src="${v.src}" data-start="${r2(v.a)}" data-duration="${v.seconds}" data-track-index="30"></audio>`).join("\n")}
      <div id="outro" class="card clip" data-start="${r2(FOOT_END)}" data-duration="${OUTRO}" data-track-index="20" data-track-kind="graphics">
        <div class="eyebrow" id="outro-eyebrow">FUTXPERFORM PORTAL</div>
        <h1 id="outro-h">CV approved. Video in review.</h1>
        <p id="outro-p">Next: Shortlist and Opportunities.</p>
      </div>
    </div>
    <script>
      const tl = gsap.timeline({ paused: true });
      const ease = "power3.out";
      tl.fromTo("#title-eyebrow", { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.5, ease }, 0.15);
      tl.fromTo("#title-h", { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.7, ease: "expo.out" }, 0.3);
      tl.fromTo("#title-p", { opacity: 0 }, { opacity: 1, duration: 0.5, ease }, 0.75);
      tl.to(["#title-eyebrow", "#title-h", "#title-p"], { opacity: 0, duration: 0.3, ease: "power2.in" }, ${TITLE - 0.35});
      tl.fromTo("#outro-eyebrow", { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.5, ease }, ${r2(FOOT_END + 0.15)});
      tl.fromTo("#outro-h", { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.7, ease: "expo.out" }, ${r2(FOOT_END + 0.3)});
      tl.fromTo("#outro-p", { opacity: 0 }, { opacity: 1, duration: 0.5, ease }, ${r2(FOOT_END + 0.75)});
      const STEPS = ${JSON.stringify(steps.map(s => ({ n: s.n, a: r2(s.outStart) })))};
      for (const s of STEPS) {
        tl.to(".st", { opacity: 0.3, duration: 0.25, ease: "power2.out" }, s.a);
        tl.to("#st-" + s.n, { opacity: 1, duration: 0.25, ease: "power2.out" }, s.a);
        tl.set(".st", { className: "st" }, s.a);
        tl.set("#st-" + s.n, { className: "st on" }, s.a);
      }
      const fade = (sel, a, b) => {
        tl.fromTo(sel, { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 0.28, ease }, a + 0.04);
        tl.to(sel, { opacity: 0, duration: 0.2, ease: "power2.in" }, Math.max(a + 0.32, b - 0.22));
        tl.set(sel, { opacity: 0 }, b);
      };
${cards.map(c => `      fade("#${c.id} .box", ${r2(c.a)}, ${r2(c.b)});`).join("\n")}
${caps.map(c => `      fade("#${c.id} p", ${r2(c.a)}, ${r2(c.b)});`).join("\n")}
      window.__timelines = window.__timelines || {};
      window.__timelines["main"] = tl;
      tl.seek(0);
    </script>
  </body>
</html>
`;

fs.writeFileSync(path.join(ROOT, "index.html"), html);
const fmtTime = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
console.log(JSON.stringify({
  total: TOTAL,
  footage: r2(FOOT_END - TITLE),
  videoClips: videoClips.length,
  frameClips: frameClips.length,
  maxLanePoints: Math.max(...videoClips.map(v => v.points.length)),
  minPiece,
  masks: masks.length,
  steps: steps.map(s => ({ n: s.n, label: s.label, at: fmtTime(s.outStart), start: r2(s.outStart), out: r2(s.outEnd - s.outStart), vo: s.vo?.seconds })),
}, null, 2));
