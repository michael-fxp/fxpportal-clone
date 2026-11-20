/**
 * Phase B: writes index.html (the HyperFrames root) from capture/marks.json and assets/vo/lines.json.
 *
 * - raw.mp4 plays once, under one `rate` automation lane: clicks and hovers at 1x, moves between them faster, typing and waits much faster. Each step lasts at least its
 *   voiceover plus a short tail (the footage slows down rather than cutting a sentence).
 * - Overlays: the 8-step stepper (top-left), the info card (bottom-right), the burned-in voiceover line (bottom-centre) and redaction boxes over full bank numbers.
 * Run: node scripts/build.mjs   (then: npx hyperframes check)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const marks = JSON.parse(fs.readFileSync(path.join(ROOT, "capture/marks.json"), "utf8"));
const lines = JSON.parse(fs.readFileSync(path.join(ROOT, "assets/vo/lines.json"), "utf8"));
const W = 1920, H = 1080, TITLE = 3, OUTRO = 3.2, VO_LEAD = 0.35, VO_TAIL = 0.9;
// Footage frame: the window keeps its aspect, below a 72 px band for the stepper.
const FRAME = { x: 116, y: 72, w: 1688, h: Math.round(1688 * marks.size.h / marks.size.w) };
const SCALE = FRAME.w / marks.size.w;
const RATE = { idle: 4, focus: 1, typing: 7, wait: 8 }, FOCUS_BEFORE = 0.25, FOCUS_AFTER = 0.85, MIN_RATE = 0.4;
const r2 = n => Math.round(n * 1000) / 1000;

// ---------- Speed map ----------
const sec = ms => ms / 1000;
const spans = { focus: marks.markers.filter(m => m.kind !== "role").map(m => [sec(m.t) - FOCUS_BEFORE, sec(m.t) + FOCUS_AFTER]), typing: marks.typing.map(s => [sec(s.tStart), sec(s.tEnd)]), wait: marks.waits.map(s => [sec(s.tStart), sec(s.tEnd)]) };
const inAny = (list, t) => list.some(([a, b]) => t >= a && t < b);
const rateAt = t => inAny(spans.wait, t) ? RATE.wait : inAny(spans.typing, t) ? RATE.typing : inAny(spans.focus, t) ? RATE.focus : RATE.idle;
function segmentsOf(a, b) { // constant-rate pieces of [a, b), 50 ms resolution
  const out = []; for (let t = a; t < b - 1e-6; t += 0.05) { const end = Math.min(t + 0.05, b), r = rateAt(t); const last = out.at(-1); if (last && last.rate === r) last.b = end; else out.push({ a: t, b: end, rate: r }); }
  // Fold pieces shorter than 0.25 s of source into their neighbour, so the lane stays small and the speed does not flicker.
  for (let i = 0; i < out.length; i++) if (out.length > 1 && out[i].b - out[i].a < 0.25) { const j = i > 0 ? i - 1 : i + 1; out[j].a = Math.min(out[j].a, out[i].a); out[j].b = Math.max(out[j].b, out[i].b); out.splice(i, 1); i = -1; }
  return out;
}
const steps = marks.steps.map((s, i) => ({ ...s, a: i === 0 ? 0 : sec(s.tStart), b: sec(s.tEnd), vo: lines.find(l => l.n === s.n) }));
let outT = TITLE; const segs = [];
for (const s of steps) {
  let pieces = segmentsOf(s.a, s.b); const dur = () => pieces.reduce((n, p) => n + (p.b - p.a) / p.rate, 0);
  const need = VO_LEAD + (s.vo?.seconds ?? 0) + VO_TAIL;
  if (dur() < need) { const f = need / dur(); pieces = pieces.map(p => ({ ...p, rate: Math.max(MIN_RATE, p.rate / f) })); }
  s.outStart = outT;
  for (const p of pieces) { const d = (p.b - p.a) / p.rate; segs.push({ ...p, outA: outT, outB: outT + d }); outT += d; }
  s.outEnd = outT;
}
const FOOT_END = outT, TOTAL = r2(FOOT_END + OUTRO);
const toOut = t => { const s = segs.find(g => t >= g.a && t < g.b) ?? (t < segs[0].a ? segs[0] : segs.at(-1)); return s.outA + (Math.min(Math.max(t, s.a), s.b) - s.a) / s.rate; };
// The lane: t in clip seconds (the clip starts at TITLE), a step change in speed is two points 1 ms apart.
const points = []; for (const g of segs) { points.push({ t: r2(g.outA - TITLE), v: g.rate }); points.push({ t: r2(Math.max(g.outA, g.outB - 0.001) - TITLE), v: g.rate }); }
if (points.length > 512) throw new Error(`rate lane has ${points.length} points (max 512)`);
const roleAdmin = marks.markers.find(m => m.kind === "role");

// ---------- Overlays ----------
const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const cards = [];
for (const s of steps) {
  if (s.n === 1 && roleAdmin) {
    const cut = toOut(sec(roleAdmin.t));
    cards.push({ id: "info-1a", role: s.role, caption: s.caption, a: s.outStart, b: cut });
    cards.push({ id: "info-1b", role: "Admin", caption: "Registered: Onboarding done, Payment is current", a: cut, b: s.outEnd });
  } else cards.push({ id: `info-${s.n}`, role: s.role, caption: s.caption, a: s.outStart, b: s.outEnd });
}
const masks = [];
for (let i = 0; i < marks.masks.length; i++) {
  const m = marks.masks[i], next = marks.masks[i + 1]; if (!m.rects.length) continue;
  const a = toOut(sec(m.t) - 0.25), b = toOut(sec(next ? next.t : m.t + 1000) + 0.25);
  m.rects.forEach((r, k) => masks.push({ id: `mask-${i}-${k}`, a, b, x: FRAME.x + (r[0] - 6) * SCALE, y: FRAME.y + (r[1] - 3) * SCALE, w: (r[2] + 12) * SCALE, h: (r[3] + 6) * SCALE }));
}
const capEnd = s => Math.min(s.outStart + VO_LEAD + s.vo.seconds + 0.35, s.outEnd - 0.05);
const LABELS = ["Closer setup", "Letter email", "Acceptance Letter PDF", "Set password", "Payment", "Proof sent", "Funds received", "You're in"];

const css = `
  :root { --ground: #0b0b0c; --ink: #f5f3ee; --muted: rgba(245,243,238,.62); --accent: #e3b45a; --font: "Inter", sans-serif; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: var(--ground); }
  #root { position: relative; width: ${W}px; height: ${H}px; font-family: var(--font); color: var(--ink); background: radial-gradient(1200px 700px at 30% 0%, #17171a 0%, var(--ground) 70%); }
  #frame { position: absolute; left: ${FRAME.x}px; top: ${FRAME.y}px; width: ${FRAME.w}px; height: ${FRAME.h}px; border-radius: 14px; overflow: hidden; box-shadow: 0 0 0 1px rgba(255,255,255,.08), 0 24px 60px rgba(0,0,0,.5); background: #111; }
  #raw { width: 100%; height: 100%; display: block; object-fit: cover; }
  .mask { position: absolute; z-index: 5; border-radius: 6px; background: #2a2a2e; box-shadow: inset 0 0 0 1px rgba(255,255,255,.06); }
  .mask span { position: absolute; inset: 0; display: flex; align-items: center; justify-content: flex-end; padding-right: 10px; color: rgba(245,243,238,.55); font: 600 13px/1 var(--font); letter-spacing: .18em; }
  #stepper { position: absolute; left: ${FRAME.x}px; top: 0; height: ${FRAME.y}px; z-index: 10; display: flex; align-items: center; gap: 26px; }
  .st { display: flex; align-items: center; gap: 9px; opacity: .25; font: 600 17px/1 var(--font); white-space: nowrap; }
  .st b { display: inline-grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; border: 1.5px solid rgba(245,243,238,.7); font: 700 13px/1 var(--font); }
  .st.on b { background: var(--accent); border-color: var(--accent); color: #17140c; }
  .st.on { color: var(--ink); }
  .info { position: absolute; right: 16px; bottom: 16px; z-index: 12; }
  .info .box { max-width: 380px; padding: 11px 14px; border-radius: 12px; background: rgba(18,18,20,.72); border: 1px solid rgba(255,255,255,.12); box-shadow: 0 8px 24px rgba(0,0,0,.35); font: 500 14px/1.4 var(--font); color: rgba(245,243,238,.9); opacity: 0; }
  .info .role { display: inline-block; margin-right: 8px; padding: 2px 9px; border-radius: 999px; background: rgba(227,180,90,.2); color: #f6dfad; font-weight: 700; font-size: 12.5px; letter-spacing: .02em; }
  .cap { position: absolute; left: 0; right: 0; bottom: 104px; z-index: 11; display: flex; justify-content: center; }
  .cap p { max-width: 1240px; padding: 10px 18px; border-radius: 10px; background: rgba(10,10,12,.62); font: 500 27px/1.35 var(--font); color: #fff; text-align: center; opacity: 0; }
  .card { position: absolute; inset: 0; z-index: 20; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; background: radial-gradient(900px 520px at 50% 40%, #1c1a16 0%, var(--ground) 72%); }
  .card .eyebrow { font: 700 18px/1 var(--font); letter-spacing: .32em; color: var(--accent); opacity: 0; }
  .card h1 { font: 800 86px/1.05 var(--font); letter-spacing: -.035em; text-align: center; opacity: 0; }
  .card p { font: 500 26px/1.4 var(--font); color: var(--muted); text-align: center; opacity: 0; }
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
        <h1 id="title-h">Onboarding: full payment</h1>
        <p id="title-p">Closer setup to "You're in". Test data.</p>
      </div>
      <div id="frame">
        <video id="raw" class="clip" src="assets/raw.mp4" muted data-start="${TITLE}" data-duration="${r2(FOOT_END - TITLE)}" data-media-start="0" data-track-index="0"
          data-automation='${JSON.stringify({ version: 1, lanes: [{ target: "rate", points }] })}'></video>
      </div>
${masks.map(m => `      <div id="${m.id}" class="mask clip" data-start="${r2(m.a)}" data-duration="${r2(m.b - m.a)}" data-track-index="5" style="left:${r2(m.x)}px;top:${r2(m.y)}px;width:${r2(m.w)}px;height:${r2(m.h)}px"><span>••••</span></div>`).join("\n")}
      <div id="stepper" class="clip" data-start="${TITLE}" data-duration="${r2(FOOT_END - TITLE)}" data-track-index="10" data-track-kind="graphics">
${LABELS.map((l, i) => `        <div class="st" id="st-${i + 1}"><b>${i + 1}</b>${esc(l)}</div>`).join("\n")}
      </div>
${cards.map(c => `      <div id="${c.id}" class="info clip" data-start="${r2(c.a)}" data-duration="${r2(c.b - c.a)}" data-track-index="12" data-track-kind="graphics"><div class="box"><span class="role">${esc(c.role)}</span>${esc(c.caption)}</div></div>`).join("\n")}
      <div id="captions" data-track-kind="captions">
${steps.filter(s => s.vo).map(s => `        <div id="cap-${s.n}" class="cap clip" data-start="${r2(s.outStart + VO_LEAD - 0.1)}" data-duration="${r2(capEnd(s) - (s.outStart + VO_LEAD - 0.1))}" data-track-index="11"><p>${esc(s.vo.text)}</p></div>`).join("\n")}
      </div>
${steps.filter(s => s.vo).map(s => `      <audio id="vo-${s.n}" class="clip" src="assets/vo/step-${s.n}.wav" data-start="${r2(s.outStart + VO_LEAD)}" data-duration="${s.vo.seconds}" data-track-index="30"></audio>`).join("\n")}
      <div id="outro" class="card clip" data-start="${r2(FOOT_END)}" data-duration="${OUTRO}" data-track-index="20" data-track-kind="graphics">
        <div class="eyebrow" id="outro-eyebrow">FUTXPERFORM PORTAL</div>
        <h1 id="outro-h">You're in.</h1>
        <p id="outro-p">Closer setup, one letter email, payment, Funds received.</p>
      </div>
    </div>
    <script>
      const tl = gsap.timeline({ paused: true });
      const ease = "power3.out";
      // Title and outro.
      tl.fromTo("#title-eyebrow", { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.5, ease }, 0.15);
      tl.fromTo("#title-h", { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.7, ease: "expo.out" }, 0.3);
      tl.fromTo("#title-p", { opacity: 0 }, { opacity: 1, duration: 0.5, ease }, 0.75);
      tl.to(["#title-eyebrow", "#title-h", "#title-p"], { opacity: 0, duration: 0.3, ease: "power2.in" }, ${TITLE - 0.35});
      tl.fromTo("#outro-eyebrow", { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.5, ease }, ${r2(FOOT_END + 0.15)});
      tl.fromTo("#outro-h", { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.7, ease: "expo.out" }, ${r2(FOOT_END + 0.3)});
      tl.fromTo("#outro-p", { opacity: 0 }, { opacity: 1, duration: 0.5, ease }, ${r2(FOOT_END + 0.75)});
      // Stepper: the current step at full opacity with the accent, the others at 0.25.
      const STEPS = ${JSON.stringify(steps.map(s => ({ n: s.n, a: r2(s.outStart) })))};
      for (const s of STEPS) {
        tl.to(".st", { opacity: 0.25, duration: 0.25, ease: "power2.out" }, s.a);
        tl.to("#st-" + s.n, { opacity: 1, duration: 0.25, ease: "power2.out" }, s.a);
        tl.set(".st", { className: "st" }, s.a); tl.set("#st-" + s.n, { className: "st on" }, s.a);
      }
      // Info cards and captions fade in and out inside their own clip time.
      const fade = (sel, a, b) => { tl.fromTo(sel, { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 0.3, ease }, a + 0.05); tl.to(sel, { opacity: 0, duration: 0.2, ease: "power2.in" }, b - 0.22); tl.set(sel, { opacity: 0 }, b); };
${cards.map(c => `      fade("#${c.id} .box", ${r2(c.a)}, ${r2(c.b)});`).join("\n")}
${steps.filter(s => s.vo).map(s => `      fade("#cap-${s.n} p", ${r2(s.outStart + VO_LEAD - 0.1)}, ${r2(capEnd(s))});`).join("\n")}
      window.__timelines["main"] = tl;
      tl.seek(0);
    </script>
  </body>
</html>
`;
fs.writeFileSync(path.join(ROOT, "index.html"), html);
console.log(JSON.stringify({ total: TOTAL, footage: r2(FOOT_END - TITLE), lanePoints: points.length, masks: masks.length, steps: steps.map(s => ({ n: s.n, out: r2(s.outEnd - s.outStart), vo: s.vo?.seconds })) }));
