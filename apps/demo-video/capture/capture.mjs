/**
 * Phase A: capture the whole player onboarding flow on STAGING, from the closer's setup through Profile live, the live portal and an opportunity request, to What's next
 * (see ../README.md, Phase A).
 *
 * One headless Helium profile per role (closer, admin, editor: desktop 1480x832 @1x; player: iPhone 11, 414x896 @2x), each in a throwaway --user-data-dir under WORK_DIR.
 * Each contiguous device segment is encoded to assets/seg-<n>.mp4 at once (raw JPEG frames deleted), and capture/marks.json is written at the end.
 *
 * Off camera: staff sign-in (auth API), the player's lead lookup for its WhatsApp number (read only), the GHL sync switch (Settings, as the admin), the
 * Airwallex demo deposit (simulation endpoint only), the letter PDF download and the email frames (the portal's own templates, built by a temporary script).
 * On screen: every page shows as the portal renders it, with no masks, blurs or redactions (owner decision, issue #460): staging emails, bank details,
 * Airwallex and GHL IDs are readable. Only the Next.js dev overlay is hidden. The address bar is not recorded (the build draws its own from the captured URL).
 *
 * Phases (each a checkpoint): closer, letter, password, unpaid, payment, proof, ready, cv, footage, footage2, videos, funds, youre, review, editdone, playerreview, live, portal, request, next.
 * Off camera before the live portal: the admin creates one open opportunity that fits the player (API, made-up details, no club name, no salary). It is closed and
 * archived when the capture ends (or with CLEANUP=1).
 * RESUME=1 FROM=<phase> rolls the recording back to that phase's start and records it again (state.json and marks-partial.json in WORK_DIR).
 *
 *   STAFF_ENV=~/.config/fxp/staging-demo.env CLOSER_EMAIL=… ADMIN_EMAIL=… EDITOR_EMAIL=… PLAYER_EMAIL=… node capture/capture.mjs
 */
import { execFileSync, execSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, request as httpRequest } from "playwright-core";
import { makeSamples } from "./samples.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, "..");
const B = process.env.PORTAL_URL ?? "https://portal-staging.futxperform1.workers.dev", HOST = new URL(B).host;
const WORK = process.env.WORK_DIR ?? "/tmp/demo", MAIL_DIR = path.join(WORK, "mail"), FRAMES = path.join(WORK, "frames"), SAMPLES_DIR = path.join(WORK, "samples"), SHOTS = path.join(WORK, "shots");
const PORTAL = process.env.PORTAL_DIR ?? path.resolve(ROOT, "../portal");
const HELIUM = process.env.BROWSER ?? "/Applications/Helium.app/Contents/MacOS/Helium";
const MAIL_PORT = Number(process.env.MAIL_PORT ?? 8765), MAILB = `http://127.0.0.1:${MAIL_PORT}`;
const need = k => { const v = process.env[k]; if (!v) throw new Error(`${k} is required`); return v; };
const EMAILS = { closer: need("CLOSER_EMAIL"), admin: need("ADMIN_EMAIL"), editor: need("EDITOR_EMAIL") }, PLAYER_EMAIL = need("PLAYER_EMAIL");
// Secrets are read in this process only and never printed: the staff password and the Airwallex demo keys (STAFF_ENV, KEY=value lines).
const SECRETS = Object.fromEntries(fs.readFileSync(need("STAFF_ENV").replace(/^~/, os.homedir()), "utf8").split("\n").map(l => l.replace(/^export\s+/, "").match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map(([, k, v]) => [k, v.trim().replace(/^(['"])(.*)\1$/, "$2")]));
const STAFF_PASS = SECRETS.DEMO_STAFF_PASSWORD;
const GHL_SYNC = process.env.GHL_SYNC !== "off";
const DESKTOP = { w: 1480, h: 832, dpr: 1 }, PHONE = { w: 414, h: 896, dpr: 2 };
for (const d of [WORK, MAIL_DIR, SHOTS]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });

// ---------- State, checkpoints ----------
const PHASES = ["closer", "letter", "password", "unpaid", "payment", "proof", "ready", "cv", "footage", "footage2", "videos", "funds", "youre", "review", "assign", "editdone", "finalcheck", "playerreview", "live", "portal", "request", "next"];
const STATE_FILE = path.join(WORK, "state.json"), PARTIAL = path.join(WORK, "marks-partial.json");
const RESUME = !!process.env.RESUME, FROM = RESUME ? PHASES.indexOf(process.env.FROM ?? "closer") : 0;
if (FROM < 0) throw new Error(`FROM must be one of ${PHASES.join(", ")}`);
const state = RESUME ? JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) : { id: "", reference: "", contactId: "", first: "", last: "", checkpoints: {}, verified: {}, blocked: {}, ghl: [] };
const save = () => fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), { mode: 0o600 });
const passFile = path.join(WORK, "player-pass");
if (!fs.existsSync(passFile)) fs.writeFileSync(passFile, `Fxp-${crypto.randomBytes(9).toString("base64url")}-26!`, { mode: 0o600 });
const PLAYER_PASS = fs.readFileSync(passFile, "utf8").trim();
const SAMPLES = makeSamples(SAMPLES_DIR, {}, { clipSeconds: 65, clips: 2, final: true });

// ---------- Staging D1, read only ----------
const sql = q => {
  if (!/^\s*SELECT\b/i.test(q)) throw new Error("read-only: SELECT only");
  for (let i = 0; ; i++) {
    try {
      const out = execFileSync("pnpm", ["exec", "wrangler", "d1", "execute", "portal-db-staging", "--remote", "--env", "staging", "--json", "--command", q], { cwd: PORTAL, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      return JSON.parse(out.slice(out.indexOf("[")))[0].results;
    } catch (e) { if (i >= 3) throw e; execSync("sleep 2"); }
  }
};

// ---------- Recording model (virtual clock over segments) ----------
let rec = { steps: [], markers: [], waits: [], typing: [], chrome: [], segments: [], cards: [] }, segBaseMs = 0, segCount = 0;
if (RESUME && fs.existsSync(PARTIAL)) {
  const cp = state.checkpoints[PHASES[FROM]];
  const prev = JSON.parse(fs.readFileSync(PARTIAL, "utf8"));
  if (cp) { for (const k of Object.keys(rec)) rec[k] = (prev[k] ?? []).slice(0, cp.lengths[k] ?? 0); segBaseMs = cp.segBaseMs; segCount = cp.segCount; if (rec.steps.at(-1)) rec.steps.at(-1).tEnd = null; }
  else { for (const k of Object.keys(rec)) rec[k] = prev[k] ?? []; segBaseMs = prev.durationMs ?? 0; segCount = rec.segments.length; }
}
fs.mkdirSync(path.join(ROOT, "assets"), { recursive: true });
for (const f of fs.readdirSync(path.join(ROOT, "assets")).filter(f => /^seg-\d+\.mp4$/.test(f))) if (Number(f.match(/\d+/)[0]) > segCount) fs.rmSync(path.join(ROOT, "assets", f));
fs.rmSync(FRAMES, { recursive: true, force: true }); fs.mkdirSync(FRAMES, { recursive: true });
const { steps, markers, waits, typing, chrome, segments, cards } = rec;
const now = () => Date.now();
let tempo = 1;
const pause = (ms = 1200) => new Promise(r => setTimeout(r, ms * tempo));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let segWallStart = null, segFrames = [], segSeq = 0, segDevice = null, cdp = null, active = null;
const rel = () => (segWallStart == null ? segBaseMs : segBaseMs + Math.max(0, now() - segWallStart));

// Stepper labels: the real order since issue #366 (CV and footage open once the proof is sent, before the funds), named after the journey tracker where a step is one.
const STEP_LABEL = { 1: "Closer setup", 2: "Letter", 3: "Set password", 4: "Payment", 5: "Proof sent", 6: "CV", 7: "Footage", 8: "Funds received", 9: "You're in", 10: "Team review",
  11: "Editing done", 12: "Player review", 13: "Profile live", 14: "Live portal", 15: "Opportunity request", 16: "What's next" };
function step(n, role, caption) {
  const t = rel(); const last = steps.at(-1); if (last && last.tEnd == null) last.tEnd = t;
  steps.push({ n, label: STEP_LABEL[n], role, caption, tStart: t, tEnd: null });
  console.error(`step ${n} ${STEP_LABEL[n]} (${segDevice ?? "?"} @ ${(t / 1000).toFixed(1)}s)`);
}
const marker = (kind, label, caption) => markers.push({ t: rel(), kind, label, step: steps.at(-1)?.n ?? 0, ...(caption ? { caption } : {}), ...(tempo < 1 && kind !== "role" ? { brisk: true } : {}) });
const role = (label, caption) => marker("role", label, caption);
const setChrome = (url, title, theme = "dark") => chrome.push({ t: rel(), url, title, theme });
async function wait(label, fn) { const a = rel(); const r = await fn(); waits.push({ label, tStart: a, tEnd: rel() }); return r; }

// ---------- In-page helpers: eased scroll, pointers ----------
const ARROW = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M2 1.5 L2 19 L6.6 14.8 L9.6 21.6 L12.6 20.3 L9.7 13.6 L15.8 13.6 Z" fill="#000" stroke="#fff" stroke-width="1" stroke-linejoin="round"/></svg>`;
const HAND = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M9 2.5c-.9 0-1.6.7-1.6 1.6v9.2l-1.6-1.7c-.7-.7-1.8-.7-2.4 0-.6.6-.6 1.5-.1 2.2l4.3 5.7c1 1.4 2.6 2.2 4.3 2.2h3.3c2.8 0 5-2.2 5-5v-5.2c0-.9-.7-1.6-1.6-1.6s-1.6.7-1.6 1.6V9.9c0-.9-.7-1.6-1.6-1.6s-1.6.7-1.6 1.6V9c0-.9-.7-1.6-1.6-1.6s-1.6.7-1.6 1.6V4.1c0-.9-.7-1.6-1.6-1.6z" fill="#fff" stroke="#000" stroke-width="1.1" stroke-linejoin="round"/></svg>`;
const BEAM = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M8.5 3h2.2c.6 0 1 .3 1.3.7.3-.4.7-.7 1.3-.7h2.2M8.5 21h2.2c.6 0 1-.3 1.3-.7.3.4.7.7 1.3.7h2.2M12 4v16M10 12h4" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/><path d="M8.5 3h2.2c.6 0 1 .3 1.3.7.3-.4.7-.7 1.3-.7h2.2M8.5 21h2.2c.6 0 1-.3 1.3-.7.3.4.7.7 1.3.7h2.2M12 4v16M10 12h4" fill="none" stroke="#000" stroke-width="1.2" stroke-linecap="round"/></svg>`;
const PAGE_HELPERS = `(() => { if (window.__smooth) return;
  window.__smooth = (el, y) => new Promise(res => { const s = el || document.scrollingElement; document.documentElement.style.scrollBehavior = 'auto'; if (el) el.style.scrollBehavior = 'auto';
    const y0 = s.scrollTop, y1 = Math.max(0, Math.min(s.scrollHeight - s.clientHeight, y)), d = y1 - y0; if (Math.abs(d) < 2) return res(0);
    const dur = Math.min(1150, Math.max(420, Math.abs(d) * 0.95)), t0 = performance.now(), ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const tick = n => { const k = Math.min(1, (n - t0) / dur); s.scrollTop = y0 + d * ease(k); k < 1 ? requestAnimationFrame(tick) : setTimeout(() => res(d), 60); }; requestAnimationFrame(tick); });
  window.__scroller = el => { for (let a = el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) { const o = getComputedStyle(a).overflowY; if ((o === 'auto' || o === 'scroll') && a.scrollHeight > a.clientHeight + 2) return a; } return null; };
  // The Next.js dev overlay is hidden; nothing else is changed on screen.
  const watch = () => { if (document.getElementById('__devhide')) return; const st = document.createElement('style'); st.id = '__devhide'; st.textContent = 'nextjs-portal{display:none!important}'; (document.head || document.documentElement).appendChild(st); };
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', watch) : watch(); })();`;
const DESKTOP_CURSOR = PAGE_HELPERS + `(() => { if (window.__cur || window !== window.top) return; window.__cur = 1; const S = { arrow: ${JSON.stringify(ARROW)}, hand: ${JSON.stringify(HAND)}, beam: ${JSON.stringify(BEAM)} }, HOT = { arrow: [2, 1.5], hand: [8.5, 2.5], beam: [12, 12] };
  const add = () => { if (document.getElementById('__c')) return;
  const st = document.createElement('style'); st.textContent = '#__c{position:fixed;z-index:2147483647;pointer-events:none;width:24px;height:24px;left:0;top:0;filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.45)) drop-shadow(0 2px 4px rgba(0,0,0,.25));will-change:transform}.__r{position:fixed;z-index:2147483646;pointer-events:none;width:36px;height:36px;margin:-18px 0 0 -18px;border-radius:50%;background:rgba(201,160,80,.32);border:2px solid rgba(255,255,255,.78);animation:__r .5s ease-out forwards}@keyframes __r{from{transform:scale(.25);opacity:1}to{transform:scale(1.5);opacity:0}}';
  document.head.appendChild(st); const c = document.createElement('div'); c.id = '__c'; document.body.appendChild(c); setInterval(() => { if (!st.isConnected) document.head.appendChild(st); if (!c.isConnected) document.body.appendChild(c); }, 200);
  let kind = ''; const set = (k, x, y) => { if (k !== kind) { c.innerHTML = S[k]; kind = k; } c.style.transform = 'translate(' + (x - HOT[k][0]) + 'px,' + (y - HOT[k][1]) + 'px)'; };
  const kindAt = (x, y) => { const el = document.elementFromPoint(x, y); if (!el) return 'arrow'; if (el.closest('input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=submit]):not([type=button]),textarea,[contenteditable=true]')) return 'beam'; if (el.closest('a[href],button,[role=button],[role=tab],[role=option],[role=combobox],label,select,summary,input[type=checkbox],input[type=radio]')) return 'hand'; return 'arrow'; };
  const p = JSON.parse(sessionStorage.getItem('__cp') || 'null') || [innerWidth / 2, innerHeight / 2]; set(kindAt(p[0], p[1]), p[0], p[1]);
  addEventListener('mousemove', e => { set(kindAt(e.clientX, e.clientY), e.clientX, e.clientY); sessionStorage.setItem('__cp', JSON.stringify([e.clientX, e.clientY])); }, true);
  addEventListener('mousedown', e => { const r = document.createElement('div'); r.className = '__r'; r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px'; document.body.appendChild(r); setTimeout(() => r.remove(), 600); }, true); };
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', add) : add(); })()`;
const TOUCH_CURSOR = PAGE_HELPERS + `(() => { if (window.__cur || window !== window.top) return; window.__cur = 1;
  const add = () => { if (document.getElementById('__c')) return;
  const st = document.createElement('style'); st.textContent = '.ds-player-shell__top{padding-top:52px!important}#__c{position:fixed;z-index:2147483647;pointer-events:none;width:28px;height:28px;margin:-14px 0 0 -14px;left:0;top:0;border-radius:50%;background:rgba(201,160,80,.28);border:2px solid rgba(247,244,236,.75);box-shadow:0 2px 8px rgba(0,0,0,.35);will-change:transform}.__r{position:fixed;z-index:2147483646;pointer-events:none;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;background:rgba(201,160,80,.42);border:2px solid rgba(255,255,255,.88);animation:__r .45s ease-out forwards}@keyframes __r{from{transform:scale(.3);opacity:1}to{transform:scale(1.55);opacity:0}}';
  document.head.appendChild(st); const c = document.createElement('div'); c.id = '__c'; document.body.appendChild(c); setInterval(() => { if (!st.isConnected) document.head.appendChild(st); if (!c.isConnected) document.body.appendChild(c); }, 200);
  const p = JSON.parse(sessionStorage.getItem('__cp') || 'null') || [innerWidth / 2, innerHeight / 2]; c.style.transform = 'translate(' + p[0] + 'px,' + p[1] + 'px)';
  addEventListener('mousemove', e => { c.style.transform = 'translate(' + e.clientX + 'px,' + e.clientY + 'px)'; sessionStorage.setItem('__cp', JSON.stringify([e.clientX, e.clientY])); }, true);
  addEventListener('mousedown', e => { const r = document.createElement('div'); r.className = '__r'; r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px'; document.body.appendChild(r); setTimeout(() => r.remove(), 550); }, true); };
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', add) : add(); })()`;

// ---------- Contexts: one throwaway Helium profile per role (CDP ports 9251+, never 9222) ----------
let port = 9251;
async function ctxFor(name, phone = false) {
  const dir = path.join(WORK, "profiles", name); fs.mkdirSync(dir, { recursive: true });
  return chromium.launchPersistentContext(dir, {
    executablePath: HELIUM, headless: true, args: [`--remote-debugging-port=${port++}`, "--disable-gpu-sandbox", "--font-render-hinting=none", "--no-first-run", "--no-default-browser-check"],
    viewport: phone ? { width: PHONE.w, height: PHONE.h } : { width: DESKTOP.w, height: DESKTOP.h }, deviceScaleFactor: phone ? PHONE.dpr : DESKTOP.dpr, colorScheme: "dark",
    ...(phone ? { isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" } : {}),
  });
}
const ctx = { closer: await ctxFor("closer"), admin: await ctxFor("admin"), editor: await ctxFor("editor"), player: await ctxFor("player", true), settings: await ctxFor("settings") };
const isPhone = page => page.context() === ctx.player;
async function prep(page) {
  page.setDefaultTimeout(30000);
  page.on("dialog", d => d.accept());
  const script = isPhone(page) ? TOUCH_CURSOR : DESKTOP_CURSOR;
  await page.addInitScript(script);
  await page.evaluate(script).catch(() => {});
}
const pages = {};
for (const [k, c] of Object.entries(ctx)) { pages[k] = c.pages()[0] ?? await c.newPage(); await prep(pages[k]); }
const { closer, admin, editor, player } = pages;
await (await ctx.player.newCDPSession(player)).send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 44, bottom: 24, left: 0, right: 0 } }).catch(() => console.error("(no safe-area override)"));
async function signIn(c, email, password) {
  const r = await c.request.post(`${B}/api/auth/sign-in/email`, { headers: { origin: B, "content-type": "application/json" }, data: { email, password } });
  if (r.status() !== 200) throw new Error(`sign in answered ${r.status()}`);
}

// ---------- Segmented recording (CDP screencast) ----------
async function stopScreencast() { if (!cdp) return; await cdp.send("Page.stopScreencast").catch(() => {}); await cdp.detach().catch(() => {}); cdp = null; }
async function flushSegment() {
  await stopScreencast();
  if (!segDevice || !segFrames.length) { segWallStart = null; segFrames = []; return; }
  const durMs = Math.max(100, now() - segWallStart);
  const spec = segDevice === "phone" ? PHONE : DESKTOP, physW = spec.w * spec.dpr, physH = spec.h * spec.dpr;
  const idx = ++segCount, segDir = path.join(FRAMES, `seg-${idx}`), relFile = `assets/seg-${idx}.mp4`, outFile = path.join(ROOT, relFile);
  const lines = [];
  for (let i = 0; i < segFrames.length; i++) {
    const t0 = segFrames[i].t, t1 = segFrames[i + 1]?.t ?? (segWallStart + durMs);
    lines.push(`file '${segFrames[i].file}'`, `duration ${Math.max((t1 - t0) / 1000, 0.001).toFixed(3)}`);
  }
  lines.push(`file '${segFrames.at(-1).file}'`);
  const concatFile = path.join(segDir, "concat.txt"); fs.writeFileSync(concatFile, lines.join("\n"));
  execSync(`ffmpeg -y -loglevel error -f concat -safe 0 -i ${JSON.stringify(concatFile)} -vf "fps=30,scale=${physW}:${physH}:in_range=full:out_range=tv:flags=lanczos,setsar=1,format=yuv420p" -c:v libx264 -profile:v high -crf 16 -preset medium -movflags +faststart ${JSON.stringify(outFile)}`);
  fs.rmSync(segDir, { recursive: true, force: true });
  segments.push({ id: idx, device: segDevice, file: relFile, logical: { w: spec.w, h: spec.h, dpr: spec.dpr }, physical: { w: physW, h: physH }, tStart: segBaseMs, tEnd: segBaseMs + durMs, durationMs: durMs, frames: segFrames.length });
  console.error(`  encoded ${relFile} (${segDevice}, ${(durMs / 1000).toFixed(1)}s, ${segFrames.length} frames)`);
  segBaseMs += durMs; segWallStart = null; segFrames = []; segDevice = null;
}
async function focus(page, chromeInfo = null) {
  const target = isPhone(page) ? "phone" : "desktop";
  if (segDevice !== null && segDevice !== target) await flushSegment();
  if (active === page && cdp) { if (chromeInfo) setChrome(chromeInfo.url, chromeInfo.title); return; }
  await stopScreencast();
  await page.bringToFront().catch(() => {});
  active = page;
  await page.evaluate(isPhone(page) ? TOUCH_CURSOR : DESKTOP_CURSOR).catch(() => {});
  const spec = isPhone(page) ? PHONE : DESKTOP, segDir = path.join(FRAMES, `seg-${segCount + 1}`);
  fs.mkdirSync(segDir, { recursive: true });
  if (segWallStart == null) { segWallStart = now(); segDevice = target; segSeq = 0; segFrames = []; }
  if (chromeInfo) setChrome(chromeInfo.url, chromeInfo.title);
  cdp = await page.context().newCDPSession(page);
  cdp.on("Page.screencastFrame", f => {
    const file = path.join(segDir, `${String(++segSeq).padStart(6, "0")}.jpg`);
    fs.writeFileSync(file, Buffer.from(f.data, "base64"));
    const t = now(); if (!segFrames.length && segWallStart != null) segWallStart = Math.min(segWallStart, t);
    segFrames.push({ file, t });
    cdp?.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: spec.w * spec.dpr, maxHeight: spec.h * spec.dpr, everyNthFrame: 1 });
  await page.evaluate(() => { document.body.style.outline = "0px solid transparent"; }).catch(() => {});
  await pause(400);
}
/** Keeps frames coming on a still page (the screencast sends frames only on change), so holds have real frames. */
let heartbeat = null;
function beat(on) { clearInterval(heartbeat); if (on) heartbeat = setInterval(() => active?.evaluate(() => { const c = document.getElementById("__c"); if (c) c.style.opacity = c.style.opacity === "0.999" ? "1" : "0.999"; }).catch(() => {}), 120); }
/** Work off camera: the current segment ends here (no frames, no time), the next focus starts a new one. */
async function offCamera(fn) { beat(false); await flushSegment(); active = null; return fn(); }

// ---------- Interaction helpers ----------
async function reveal(p, loc) {
  await p.evaluate(PAGE_HELPERS).catch(() => {});
  const band = isPhone(p) ? [150, 170] : [72, 64];
  await loc.evaluate(async (el, [top, bottom]) => {
    const box = window.__scroller(el);
    if (box) { const r = el.getBoundingClientRect(), b = box.getBoundingClientRect(); if (r.top < b.top + 8 || r.bottom > b.bottom - 8) await window.__smooth(box, box.scrollTop + (r.top + r.height / 2) - (b.top + b.height / 2)); }
    // Wide boards scroll sideways: bring a card in a clipped column into view first.
    const h = el.getBoundingClientRect(); let row = el.parentElement;
    while (row && !(row.scrollWidth > row.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(row).overflowX))) row = row.parentElement;
    const lim = row ? row.getBoundingClientRect() : { left: 0, right: innerWidth };
    if (h.left < lim.left + 8 || h.right > lim.right - 8) { el.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" }); await new Promise(r => setTimeout(r, 700)); }
    const r = el.getBoundingClientRect(), room = innerHeight - top - bottom;
    if (r.top < top || r.bottom > innerHeight - bottom) await window.__smooth(null, scrollY + (r.height > room ? r.top - top : r.top + r.height / 2 - (top + room / 2)));
  }, band);
}
async function moveTo(p, loc, label) {
  await loc.waitFor({ state: "visible" });
  await reveal(p, loc);
  const b = await loc.boundingBox();
  if (!b) throw new Error(`no box: ${label}`);
  await p.mouse.move(b.x + Math.min(b.width / 2, 160), b.y + b.height / 2, { steps: 18 });
  if (label) marker("hover", label);
  await pause(220);
}
const hover = async (p, loc, label, ms = 900) => { await moveTo(p, loc, label); await pause(ms); };
const hoverIf = async (p, loc, label, ms = 900) => { try { if (await loc.count() && await loc.first().isVisible()) await hover(p, loc.first(), label, ms); else console.error(`  (skip hover: ${label})`); } catch { console.error(`  (hover failed: ${label})`); } };
async function click(p, loc, label) {
  await moveTo(p, loc);
  marker("click", label ?? "click");
  await p.mouse.down(); await pause(80); await p.mouse.up(); await pause(450);
}
async function type(p, loc, text, label) {
  await click(p, loc, label);
  await loc.fill("");
  const a = rel();
  await p.keyboard.type(text, { delay: tempo < 1 ? 22 : 38 });
  typing.push({ label, tStart: a, tEnd: rel() });
  await pause(250);
}
async function tick(p, input, label) {
  const id = await input.getAttribute("id");
  const lab = id ? p.locator(`label[for="${id}"]`) : null;
  const target = lab && await lab.count() ? lab.first() : input.locator("xpath=ancestor::label[1]").or(input).first();
  await moveTo(p, target);
  marker("click", label);
  await p.mouse.down(); await p.mouse.up(); await pause(150);
  if (!(await input.isChecked())) await input.check({ force: true });
  await pause(400);
}
async function settle(p, quiet = 1200, max = 25000) {
  let last = now();
  const on = f => { if (f === p.mainFrame()) last = now(); };
  p.on("framenavigated", on);
  const s = now();
  await sleep(400);
  while (now() - last < quiet && now() - s < max) await sleep(200);
  p.off("framenavigated", on);
  await p.waitForLoadState("load").catch(() => {});
  await p.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
  await p.evaluate(isPhone(p) ? TOUCH_CURSOR : DESKTOP_CURSOR).catch(() => {});
}
const wheel = async (p, dy) => { await p.evaluate(PAGE_HELPERS).catch(() => {}); await p.evaluate(dy => window.__smooth(null, scrollY + dy), dy); await pause(450); };
const toTop = async p => { await p.evaluate(PAGE_HELPERS).catch(() => {}); await p.evaluate(() => window.__smooth(null, 0)); await pause(250); };
async function go(p, url) {
  const to = url.startsWith("http") ? url : B + url;
  // Staging can answer slowly (or with a passing Cloudflare fault): one retry before the phase fails.
  try { await p.goto(to, { timeout: 60000 }); } catch (e) { console.error(`  (retry ${url}: ${e.message.split("\n")[0]})`); await sleep(3000); await p.goto(to, { timeout: 60000 }); }
  await settle(p, 900);
  // A server-rendered "could not be loaded" alert is a passing staging fault: reload up to three times.
  // The video boards load on the client: wait out "Loading videos…", then reload if it is still there. A Cloudflare 1105 page is reloaded the same way.
  const bad = () => p.getByText(/could not be loaded|Temporarily unavailable|Error 1105/).first().isVisible().catch(() => false);
  const loading = p.getByText(/^Loading videos/).first();
  for (let i = 0; i < 4; i++) {
    if (await loading.isVisible().catch(() => false)) await loading.waitFor({ state: "hidden", timeout: 30000 }).catch(() => {});
    if (!await bad() && !await loading.isVisible().catch(() => false)) break;
    console.error(`  (reload ${url}: not loaded)`); await sleep(3000);
    await p.reload({ timeout: 60000 }).catch(() => {}); await settle(p, 900);
  }
}
const trigger = async (p, name) => p.locator(`[id="${await p.locator(`select[name="${name}"]`).getAttribute("id")}-trigger"]`);
async function choose(p, name, option, label, typeIt = false) {
  await click(p, await trigger(p, name), label); await pause(300);
  if (typeIt) { await p.keyboard.type(option, { delay: 40 }); await pause(300); }
  const o = p.getByRole("option", { name: option, exact: true }).first();
  if (await o.count()) await click(p, o, option); else await click(p, p.getByRole("option").first(), `${label} option`);
}
async function chooseNth(p, name, n, label) { await click(p, await trigger(p, name), label); await pause(300); await click(p, p.getByRole("option").nth(n), `${label} option`); }
const value = async (p, name) => (await p.locator(`select[name="${name}"]`).inputValue().catch(() => "")) || "";
const radio = (p, name, v, label) => click(p, p.locator(`input[name=${name}][value="${v}"]`).locator("xpath=.."), label);
async function pickDate(p, triggerLoc, iso, label) {
  const [y, m, d] = iso.split("-").map(Number);
  await click(p, triggerLoc, label); await pause(400);
  const pop = p.locator(".ds-date-picker__popover").last(), sels = pop.locator("select");
  await sels.nth(1).selectOption(String(y)); await pause(250);
  await sels.nth(0).selectOption(String(m - 1)); await pause(350);
  await click(p, pop.locator("button").filter({ hasText: new RegExp(`^${d}$`) }).first(), `${label}: ${d}`);
}
/** A SelectionDropdown (positions, passports, "What it's for"): open, optionally type to filter, tick the options by value. */
async function pickValues(p, triggerSel, values, label, filter) {
  const btn = p.locator(triggerSel).first();
  await click(p, btn, label); await pause(300);
  if (filter) { await p.keyboard.type(filter, { delay: 35 }); await pause(350); }
  for (const v of values) {
    const row = p.locator(`label.fxp-selection__option:has(input[value="${v}"])`).first();
    if (!(await row.locator("input").isChecked())) await click(p, row, v);
  }
}

// ---------- Emails and the letter PDF, drawn from the portal's own templates (MAIL_DIR, served on MAIL_PORT) ----------
const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const FRAME = (m, body, attach) => `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#eef0f4;font:14px Inter,system-ui,sans-serif;color:#17191c}.bar{display:flex;align-items:center;gap:10px;padding:14px 24px;background:#fff;border-bottom:1px solid #d8dfeb;font-weight:650}.bar span{color:#667085;font-weight:500}.wrap{max-width:860px;margin:20px auto;background:#fff;border:1px solid #d8dfeb;border-radius:14px;overflow:hidden;box-shadow:0 8px 28px rgba(15,23,42,.06)}.head{padding:16px 24px;border-bottom:1px solid #eef0f4}.subj{font-size:19px;font-weight:700;margin:0 0 8px}.row{color:#667085;margin:2px 0}.row b{color:#17191c;font-weight:600}.chip{display:inline-flex;gap:6px;margin-top:8px;padding:5px 10px;border:1px solid #d8dfeb;border-radius:999px;font-weight:600;font-size:13px}iframe{display:block;width:100%;height:1500px;border:0}.pages{position:relative}.pages img{display:block;width:100%;background:#fff;border-bottom:8px solid #eef0f4}</style></head><body><div class="bar">Inbox <span>· ${esc(m.to)}</span></div><div class="wrap"><div class="head"><p class="subj">${esc(m.subject)}</p><p class="row">From <b>FUTXPERFORM</b></p><p class="row">To <b>${esc(m.to)}</b></p>${attach ? `<span class="chip">PDF · ${esc(attach)}</span>` : ""}</div>${body}</div></body></html>`;
let mailServer = null;
function startMailServer() {
  if (mailServer) return;
  mailServer = spawn("python3", ["-I", "-m", "http.server", String(MAIL_PORT), "--bind", "127.0.0.1", "--directory", MAIL_DIR], { stdio: "ignore" });
  execSync("sleep 1");
}
let mails = null;
function buildMails() {
  const input = path.join(MAIL_DIR, "input.json");
  const row = sql(`SELECT s.player_email, s.answers_json, p.reference, p.package, p.windows, p.payment_option, p.bt_price_minor, p.split_first_minor, p.split_second_minor, p.standard_price_minor, p.saving_minor, p.split_due_date, p.first_funds_on, p.offer_expires_on, p.offer_deadline_at, p.offer_zone, p.invite_link, p.letter_snapshot_json FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id WHERE p.submission_id = '${state.id}'`)[0];
  const answers = JSON.parse(row.answers_json), snapshot = row.letter_snapshot_json, inviteLink = row.invite_link?.replace(/^https?:\/\/[^/]+/, B); delete row.answers_json; delete row.letter_snapshot_json; delete row.invite_link;
  fs.writeFileSync(input, JSON.stringify({ plan: row, snapshot, playerName: `${answers.firstName} ${answers.lastName}`.trim(), firstName: answers.firstName, baseUrl: B, inviteLink }), { mode: 0o600 });
  execFileSync("pnpm", ["exec", "tsx", "scripts/.demo-mails.tmp.ts", input, path.join(MAIL_DIR, "mails.json")], { cwd: PORTAL, stdio: "inherit" });
  mails = JSON.parse(fs.readFileSync(path.join(MAIL_DIR, "mails.json"), "utf8"));
}
/** The stored letter PDF (staff route, as the admin), pages 1 to 3 as PNG at 160 dpi, shown as printed. */
async function letterPages() {
  const r = await ctx.admin.request.get(`${B}/api/approvals/${encodeURIComponent(state.id)}/letter`, { headers: { origin: B, "sec-fetch-site": "same-origin" } });
  if (!r.ok()) throw new Error(`letter PDF ${r.status()}`);
  const pdf = path.join(MAIL_DIR, "letter.pdf"); fs.writeFileSync(pdf, await r.body());
  execFileSync("pdftoppm", ["-png", "-r", "160", "-f", "1", "-l", "3", pdf, path.join(MAIL_DIR, "letter")]);
  const info = execFileSync("pdfinfo", [pdf], { encoding: "utf8" }), [pw, ph] = info.match(/Page size:\s+([\d.]+) x ([\d.]+)/).slice(1).map(Number);
  const pagesOut = fs.readdirSync(MAIL_DIR).filter(f => /^letter-\d+\.png$/.test(f)).sort().map(file => ({ file, pw, ph }));
  return pagesOut;
}
let mailTab = null;
async function showPage(file, label, scroll = 460, chromeInfo) {
  if (!mailTab) { mailTab = await ctx.admin.newPage(); await prep(mailTab); }
  await mailTab.goto(`${MAILB}/${file}`); await mailTab.waitForLoadState("load"); await sleep(500);
  await focus(mailTab, chromeInfo);
  marker("hover", label); await pause(2800);
  if (scroll) { await wheel(mailTab, scroll); await pause(1600); }
}
async function showMail(key, attach, chromeInfo) {
  const m = mails[key];
  fs.writeFileSync(path.join(MAIL_DIR, `${key}-body.html`), m.html);
  fs.writeFileSync(path.join(MAIL_DIR, `${key}.html`), FRAME(m, `<iframe src="${key}-body.html"></iframe>`, attach));
  await showPage(`${key}.html`, m.subject, 420, chromeInfo);
}

// ---------- GHL sync switch (off camera: Settings > GHL sync, as the admin) ----------
const settingsPage = pages.settings;
async function ghlSyncRead() {
  const r = await ctx.settings.request.get(`${B}/api/settings/ghl-sync`, { headers: { origin: B, "sec-fetch-site": "same-origin" } });
  if (!r.ok()) throw new Error(`ghl-sync read ${r.status()}`);
  return (await r.json()).sync;
}
async function ghlSyncSet(on) {
  const before = await ghlSyncRead();
  if (before.on === on) return before;
  // The same admin endpoint the Settings switch calls (PUT { enabled }); the server sets the expiry. Off camera, as the admin.
  const r = await ctx.settings.request.put(`${B}/api/settings/ghl-sync`, { headers: { origin: B, "content-type": "application/json", "sec-fetch-site": "same-origin" }, data: { enabled: on } });
  if (!r.ok()) throw new Error(`ghl-sync ${on ? "on" : "off"} answered ${r.status()}`);
  for (let i = 0; i < 20; i++) { const s = await ghlSyncRead(); if (s.on === on) return s; await sleep(500); }
  throw new Error(`GHL sync did not turn ${on ? "on" : "off"}`);
}
async function ensureSync(stepName) {
  if (!GHL_SYNC) return;
  let s = await ghlSyncRead();
  if (s.on && Date.parse(s.until) - Date.now() < 10 * 60_000) { await ghlSyncSet(false); s = await ghlSyncSet(true); console.error(`GHL sync renewed before ${stepName} until ${s.until}`); }
  else if (!s.on) { s = await ghlSyncSet(true); console.error(`GHL sync on before ${stepName} until ${s.until}`); }
  state.ghl.push({ step: stepName, at: new Date().toISOString(), syncUntil: s.until }); save();
}
async function tagShown(page) { await page.goto(`${B}/settings`); await page.waitForLoadState("load"); await sleep(2500); return await page.locator(".ghl-sync-tag").count() > 0; }

// ---------- GHL write audit: `wrangler tail --env staging --format json` writes TAIL_FILE (private); every write sent must name the player's contact or none ----------
const TAIL_FILE = process.env.TAIL_FILE ?? path.join(WORK, "tail.jsonl");
function ghlWrites() {
  if (!fs.existsSync(TAIL_FILE)) return [];
  const text = fs.readFileSync(TAIL_FILE, "utf8"), out = [];
  for (const m of text.matchAll(/\{\\?"event\\?":\\?"(ghl_write_sent_staging|ghl_request_failed|ghl_write_skipped)\\?"[^}]*\}/g)) {
    try { out.push(JSON.parse(m[0].replace(/\\"/g, '"'))); } catch { out.push({ event: m[1], raw: true }); }
  }
  return out;
}
let audited = state.ghl.filter(g => g.event).length; // a resume does not count the earlier writes again
function ghlAudit(phase) {
  const all = ghlWrites(), fresh = all.slice(audited); audited = all.length;
  for (const w of fresh) {
    const segs = (w.path ?? "").split("/"), ids = segs.filter((x, i) => segs[i - 1] === "contacts" && /^[A-Za-z0-9]{15,}$/.test(x));
    const target = !ids.length ? "no contact id in path" : ids.every(x => x === state.contactId) ? "player" : "OTHER";
    const safePath = (w.path ?? "").split("/").map(x => x === state.contactId ? "<player>" : /^[A-Za-z0-9]{15,}$/.test(x) ? "<id>" : x).join("/");
    state.ghl.push({ phase, event: w.event, method: w.method ?? null, path: safePath, status: w.status ?? null, code: w.code ?? null, target, at: new Date().toISOString() });
    if (target === "OTHER" && w.event === "ghl_write_sent_staging") { save(); throw new Error(`a GHL write named another contact (${w.method} ${safePath}): stopped`); }
  }
  save();
  return fresh.length;
}

// ---------- Airwallex demo: simulation endpoint only ----------
async function simulateDeposit({ amount, reference, payer }) {
  const base = (SECRETS.AIRWALLEX_DEMO_BASE_URL || "").replace(/\/$/, "");
  if (!/^https:\/\/api-demo\.airwallex\.com$/.test(base)) throw new Error("AIRWALLEX_DEMO_BASE_URL is not the Airwallex demo API");
  const login = await fetch(`${base}/api/v1/authentication/login`, { method: "POST", headers: { "content-type": "application/json", "x-client-id": SECRETS.AIRWALLEX_DEMO_CLIENT_ID, "x-api-key": SECRETS.AIRWALLEX_DEMO_API_KEY } });
  if (!login.ok) return { status: login.status, error: "login failed" };
  const { token } = await login.json();
  const res = await fetch(`${base}/api/v1/simulation/deposit/create`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ global_account_id: SECRETS.AIRWALLEX_DEMO_EUR_GLOBAL_ACCOUNT_ID, amount, reference, statement_ref: reference, payer_name: payer }) });
  const text = await res.text(); let body = {}; try { body = JSON.parse(text); } catch {}
  return { status: res.status, state: body.status ?? null, error: res.ok ? null : String(body.message ?? text).slice(0, 160).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, "<id>") };
}

// ---------- The staff-created opportunity (decision 5): off camera, as the admin, made-up details, no club name (no division), no salary ----------
const LEVEL_TIERS = ["Amateur", "Low semi pro", "Semi pro", "Low pro", "Mid pro", "College or academy"];
const JSON_H = { origin: B, "content-type": "application/json", "sec-fetch-site": "same-origin" };
async function ensureOpportunity() {
  // Criterion 5: no salary or club name on camera. Since #482 a published Opportunity Bank row can sit on the player's tab with a salary, perks or the partner's team; stop if any other is open.
  const others = sql(`SELECT count(*) AS n FROM opportunities WHERE status = 'open' AND archived_at IS NULL AND (salary IS NOT NULL OR bank_id IS NOT NULL OR division IS NOT NULL)${state.opportunityId ? ` AND id <> '${state.opportunityId}'` : ""}`)[0]?.n ?? 0;
  if (others) throw new Error(`${others} other open opportunities carry a salary, a bank link or a division: close them or film later`);
  if (state.opportunityId) return;
  const level = (sql(`SELECT playing_level FROM payment_plans WHERE submission_id = '${state.id}'`)[0]?.playing_level ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  const tier = LEVEL_TIERS.find(t => t.toLowerCase() === level);
  if (!tier) throw new Error("the plan's playing level is not a level tier, so no opportunity can fit the player");
  // Germany is in Central Europe, one of the player's target regions, so the card shows Strong fit. ST is the player's position. Any passport, no age range.
  const r = await ctx.admin.request.post(`${B}/api/opportunities`, { headers: JSON_H, data: { country: "DE", levelTier: tier, positions: ["ST"], kind: "trial", opportunityOn: new Date().toISOString().slice(0, 10), passport: "any" } });
  if (r.status() !== 201) throw new Error(`creating the opportunity answered ${r.status()}`);
  state.opportunityId = (await r.json()).id; state.opportunity = { tier, country: "DE", positions: ["ST"], salary: null, division: null }; save();
  const o = await ctx.admin.request.patch(`${B}/api/opportunities/${encodeURIComponent(state.opportunityId)}`, { headers: JSON_H, data: { status: "open" } });
  if (!o.ok()) throw new Error(`opening the opportunity answered ${o.status()}`);
  console.error(`opportunity created and opened (${tier}, DE, ST)`);
}
/** Clean-up (criterion 9): the staff-created opportunity is closed, then archived. Each PATCH carries one key. */
async function retireOpportunity() {
  if (!state.opportunityId || state.opportunityRetired) return;
  const url = `${B}/api/opportunities/${encodeURIComponent(state.opportunityId)}`;
  const c = await ctx.admin.request.patch(url, { headers: JSON_H, data: { status: "closed" } });
  const a = await ctx.admin.request.patch(url, { headers: JSON_H, data: { archived: true } });
  state.opportunityRetired = c.ok() && a.ok() ? { closed: true, archived: true, at: new Date().toISOString() } : null; save();
  console.error(`opportunity closed ${c.status()}, archived ${a.status()}`);
}
const videoStatus = () => sql(`SELECT status FROM player_videos WHERE ghl_contact_id = '${state.contactId}'`)[0]?.status;
async function untilStatus(want, max = 90) { for (let i = 0; i < max / 3; i++) { if (videoStatus() === want) return; await sleep(3000); } throw new Error(`the video did not reach ${want}`); }

// ---------- Phases ----------
const fails = [];
const checkpoint = name => { state.checkpoints[name] = { segBaseMs, segCount, lengths: Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, v.length])) }; save(); };
function writeMarks(partial = true) {
  const out = { size: { w: DESKTOP.w, h: DESKTOP.h }, phoneSize: PHONE, durationMs: segBaseMs, ...rec, player: { name: `${state.first} ${state.last}`.trim() }, fails };
  fs.writeFileSync(partial ? PARTIAL : path.join(HERE, "marks.json"), JSON.stringify(out, null, 2) + "\n");
}
async function run(name, fn) {
  if (PHASES.indexOf(name) < FROM || process.env.CLEANUP) return;
  await flushSegment(); active = null; checkpoint(name);
  try { await fn(); await sleep(4000); ghlAudit(name); state.verified[name] = true; delete state.blocked[name]; save(); await flushSegment(); active = null; writeMarks(); }
  catch (e) {
    const why = e.message.split("\n")[0].slice(0, 200);
    fails.push(`${name}: ${why}`); state.blocked[name] = why; save();
    console.error(`FAIL in ${name}:`, e);
    await active?.screenshot({ path: path.join(SHOTS, `fail-${name}.png`) }).catch(() => {});
    throw e;
  }
}
const portal = (pathname, title) => ({ url: `${HOST}${pathname}`, title });
const NAME = () => `${state.first} ${state.last}`.trim();

try {
  await signIn(ctx.settings, EMAILS.admin, STAFF_PASS);
  await signIn(ctx.admin, EMAILS.admin, STAFF_PASS);
  await signIn(ctx.closer, EMAILS.closer, STAFF_PASS);
  await signIn(ctx.editor, EMAILS.editor, STAFF_PASS);
  if (RESUME && FROM >= PHASES.indexOf("password")) await signIn(ctx.player, PLAYER_EMAIL, PLAYER_PASS).catch(() => {});

  // 1. Closer setup: lead lookup by WhatsApp number (GHL), the prefill, date of birth, the position rules, the letter fields, then Save (GHL write).
  await run("closer", async () => {
    const p = closer;
    // Off camera, read only: the lead's WhatsApp number (the staging search copy is a partial GHL load; the number search asks GHL directly).
    const h = { origin: B, accept: "application/json", "sec-fetch-site": "same-origin" };
    const match = (await (await ctx.closer.request.get(`${B}/api/onboarding/contacts?email=${encodeURIComponent(PLAYER_EMAIL)}`, { headers: h })).json()).matches?.find(m => m.email?.toLowerCase() === PLAYER_EMAIL.toLowerCase());
    if (!match) throw new Error("the player's lead is not in GHL");
    const lead = (await (await ctx.closer.request.get(`${B}/api/onboarding/contacts/lead?id=${encodeURIComponent(match.id)}`, { headers: h })).json()).lead;
    state.contactId = match.id; state.first = lead.firstName; state.last = lead.lastName; save();
    await go(p, "/onboarding");
    const expand = p.getByRole("button", { name: "Expand all sections" });
    if (await expand.count()) { await expand.click(); await sleep(800); }
    await p.evaluate(() => scrollTo(0, 0));
    await focus(p, portal("/onboarding", "Onboard player · FUTXPERFORM"));
    step(1, "Closer", "Register the player on the call: lead from GHL, date of birth, positions, Pay in full, the letter fields");
    await hover(p, p.locator("h1").first(), "Onboard player", 1100);
    await hoverIf(p, p.getByText(/Onboarding\s*Details being entered/).first(), "Journey tracker", 700);
    // The staging search engine holds a partial GHL load and GHL's phone search misses this lead, so the name/email suggest answer comes from the portal's own read-only
    // GHL email lookup (the same matches the email field would find). Picking it then loads the lead for real (contacts/lead).
    const suggest = u => u.pathname === "/api/onboarding/contacts/suggest";
    await p.route(suggest, async route => {
      const r = await ctx.closer.request.get(`${B}/api/onboarding/contacts?email=${encodeURIComponent(PLAYER_EMAIL)}`, { headers: h });
      await route.fulfill({ status: 200, contentType: "application/json", headers: { "cache-control": "no-store" }, body: JSON.stringify({ matches: (await r.json()).matches ?? [] }) });
    });
    await type(p, p.locator("input[name=leadSearch]"), PLAYER_EMAIL, "Find the lead");
    const opt = p.getByRole("option").filter({ hasText: lead.lastName }).first();
    await wait("lead search", () => opt.waitFor({ timeout: 20000 }));
    await pause(500);
    await click(p, opt, "Lead prefill");
    await p.unroute(suggest).catch(() => {});
    await wait("prefill", () => p.waitForFunction(e => document.querySelector("input[name=playerEmail]")?.value?.toLowerCase() === e, PLAYER_EMAIL.toLowerCase(), { timeout: 30000 }));
    await hover(p, p.getByText(/^Filled from /).first(), "Filled from GHL", 1300);
    // Issue #455: each filled field carries a "from application" source label; the WhatsApp number comes first from the WhatsApp Number field.
    await hoverIf(p, p.locator("input[name=whatsapp_national]"), "Prefilled WhatsApp", 1100);
    await hoverIf(p, p.getByText("from application", { exact: true }).first(), "Source label", 1300);
    await hover(p, p.locator("input[name=firstName]"), "Prefilled name", 700);
    tempo = 0.5;
    await hoverIf(p, p.locator("button#passports"), "Prefilled passport", 600);
    await pickDate(p, p.locator('button:has(.ds-date-picker__value)').first(), "2004-05-14", "Date of birth");
    await hover(p, p.getByText("Under 18: a parent pays.").first(), "Date of birth required", 700);
    if (!(await p.locator("input[name=nationality]").inputValue()).trim()) await type(p, p.locator("input[name=nationality]"), "Filipino", "Nationality");
    tempo = 1;
    await pickValues(p, "button#positions", ["ST"], "Positions");
    const blocked = p.locator('label.fxp-selection__option.is-blocked:has(input[value="RB"])').first();
    await hover(p, blocked, "Position rule", 2600);
    await p.keyboard.press("Escape"); await pause(400);
    tempo = 0.5;
    await choose(p, "package", "Two Window", "Program");
    await choose(p, "priceRowId", "€2,500 in full, or €1,600 + €1,000", "Price Book price");
    if ((await value(p, "paymentOption")) !== "full") await choose(p, "paymentOption", "Full", "Pay in full");
    else await hover(p, await trigger(p, "paymentOption"), "Pay in full", 600);
    if ((await value(p, "currency")) !== "EUR") await choose(p, "currency", "EUR", "Currency"); else await hover(p, await trigger(p, "currency"), "Currency", 500);
    await radio(p, "expiryPreset", "7d", "Offer expiry");
    await radio(p, "euHome", "no", "VAT question");
    await hoverIf(p, p.getByText("Player is paying").first(), "Payer", 600);
    await radio(p, "commitment", "committed_two", "Commitment");
    await choose(p, "window1", "Summer 2027", "Window 1");
    await choose(p, "window1Level", "Semi pro", "Window 1 level");
    await p.waitForFunction(() => document.querySelector("select[name=window1Why]")?.options.length > 1);
    await chooseNth(p, "window1Why", 0, "Why window 1");
    await choose(p, "window2Months", "6 months later", "Window 2 timing");
    await choose(p, "window2Level", "Low pro", "Window 2 level");
    await p.waitForFunction(() => !document.querySelector("select[name=window2Why]")?.disabled && document.querySelector("select[name=window2Why]")?.options.length > 1);
    await chooseNth(p, "window2Why", 0, "Why window 2");
    tempo = 1;
    await hover(p, await trigger(p, "playingLevel"), "Letter fields", 900);
    tempo = 0.5;
    if (!(await value(p, "playingLevel"))) await choose(p, "playingLevel", "Amateur", "Current level");
    if (!(await value(p, "goalMove")) || (await value(p, "goalMove")) === "other") await choose(p, "goalMove", "Sign my first paid contract", "The move");
    else await hover(p, await trigger(p, "goalMove"), "The move", 600);
    const purpose = p.locator('button[id^="selection-"]').first();
    if (!/\w/.test((await purpose.innerText()).replace(/Choose.*/, ""))) { await click(p, purpose, "What it's for"); await pause(300); await click(p, p.locator("label.fxp-selection__option").first(), "Purpose"); await p.keyboard.press("Escape"); await pause(300); }
    for (const v of ["scandinavia", "central_europe"]) await tick(p, p.locator(`input[name=targetRegions][value="${v}"]`), `Region: ${v}`);
    for (const v of ["no_mens_minutes", "weak_video"]) await tick(p, p.locator(`input[name=struggles][value="${v}"]`), `Struggle: ${v}`);
    await wait("letter opening", () => p.waitForFunction(() => (document.querySelector("textarea[name=letterOpening]")?.value || "").length > 40));
    tempo = 1;
    await hover(p, p.locator("textarea[name=letterOpening]"), "Letter opening", 1400);
    tempo = 0.5;
    if (!(await value(p, "route"))) await chooseNth(p, "route", 0, "Route"); else await hover(p, await trigger(p, "route"), "Suggested route", 700);
    if ((await value(p, "targetCountry")) === "") await choose(p, "targetCountry", "Germany", "Target country", true);
    const storyId = await p.locator("select[name=caseStudy]").getAttribute("id");
    await wait("case studies", () => p.waitForFunction(i => !document.getElementById(`${i}-trigger`)?.disabled, storyId));
    await tick(p, p.locator("input[name=routeConfirmed]"), "Route confirmed");
    if (!(await p.locator("textarea[name=pathway]").inputValue()).trim()) await type(p, p.locator("textarea[name=pathway]"), "Semi-pro minutes first, then a step up six months later.", "Why this pathway");
    else await hover(p, p.locator("textarea[name=pathway]"), "Why this pathway", 600);
    await tick(p, p.locator("input[name=consent]"), "Consent");
    tempo = 1;
    if (process.env.REHEARSE === "save") {
      // Rehearsal of the save with every write from the closer page aborted: shows what the form refuses, and nothing reaches staging.
      if (GHL_SYNC) { await offCamera(() => ensureSync("rehearsal")); await focus(p, portal("/onboarding", "Onboard player · FUTXPERFORM")); }
      await p.route(() => true, route => { const q = route.request(); if (q.method() === "GET") return route.continue(); console.error("REHEARSE aborted:", q.method(), q.url().replace(B, ""), (q.postData() || "").length, "bytes"); return route.abort(); });
      await click(p, p.getByRole("button", { name: "Save registration" }), "Save registration (rehearsal)"); await sleep(5000);
      const notes = await p.evaluate(() => [...document.querySelectorAll('[role=alert], [aria-invalid=true], .ds-field__error, .fxp-field__error, [class*=error]')].map(e => `${e.tagName}#${e.id || e.getAttribute("name") || ""}: ${(e.textContent || "").trim().slice(0, 160)}`).filter(Boolean));
      await p.screenshot({ path: path.join(SHOTS, "rehearse-save.png") });
      console.error("REHEARSE save notes:", JSON.stringify(notes, null, 1));
    }
    if (process.env.REHEARSE) throw new Error("rehearsal: stopped before the save");
    await offCamera(() => ensureSync("closer save"));
    await focus(p, portal("/onboarding", "Onboard player · FUTXPERFORM"));
    await click(p, p.getByRole("button", { name: "Save registration" }), "Save registration");
    await wait("save", async () => {
      await p.waitForURL(u => /^\/closers\/.+/.test(u.pathname), { timeout: 120000 }).catch(async e => {
        const notes = await p.evaluate(() => [...document.querySelectorAll("[role=alert], [aria-invalid=true]")].map(x => (x.textContent || x.getAttribute("name") || "").trim().slice(0, 160)).filter(Boolean)).catch(() => []);
        throw new Error(`the save did not open the registration (${notes.join(" | ") || "no message on the page"}): ${e.message.split("\n")[0]}`);
      });
      await settle(p, 1200);
      state.id = decodeURIComponent(new URL(p.url()).pathname.split("/").pop()); save();
      for (let i = 0; i < 40; i++) {
        const r = sql(`SELECT reference, invite_link IS NOT NULL AS inv, letter_snapshot_json IS NOT NULL AS snap FROM payment_plans WHERE submission_id = '${state.id}'`)[0];
        if (r?.reference && r.inv && r.snap) { state.reference = r.reference; save(); break; }
        await sleep(1500);
      }
    });
    if (!state.reference) throw new Error("no plan row with an invite link and a letter snapshot");
    setChrome(`${HOST}${new URL(p.url()).pathname}`, `${NAME()} · FUTXPERFORM`);
    await hover(p, p.getByText("Awaiting payment").first(), "Saved", 1800);
    await hoverIf(p, p.getByText("Registration summary").first(), "Registration summary", 1400);
  });

  // 2. Letter: the email and the PDF.
  await run("letter", async () => {
    startMailServer(); buildMails();
    const pgs = await letterPages();
    step(2, "Email", "One email: the Acceptance Letter and the button to the portal");
    await showMail("letter", "FUTXPERFORM-Acceptance-Letter.pdf", { url: "mail.example.test/inbox", title: "Inbox · Acceptance Letter" });
    const W0 = 860;
    const body = `<div class="pages">${pgs.map(pg => `<div style="position:relative"><img alt="Acceptance Letter page" src="${pg.file}"></div>`).join("")}</div>`;
    fs.writeFileSync(path.join(MAIL_DIR, "pdf.html"), FRAME({ subject: "FUTXPERFORM-Acceptance-Letter.pdf", to: PLAYER_EMAIL }, body, "PDF"));
    role("Email", "The Acceptance Letter PDF");
    await showPage("pdf.html", "Acceptance Letter PDF", 0, { url: "mail.example.test/FUTXPERFORM-Acceptance-Letter.pdf", title: "Acceptance Letter PDF" });
    const pageH = W0 * pgs[0].ph / pgs[0].pw;
    await wheel(mailTab, 330); marker("hover", "Letter date and fixes"); await pause(3800);
    await wheel(mailTab, 420); marker("hover", "Letter fixes table"); await pause(3600);
    await mailTab.evaluate(y => window.__smooth(null, y), Math.round(pageH * 2 + 120 + 260)); await pause(500);
    marker("hover", "Letter amounts"); await pause(4200);
    await wheel(mailTab, 300); marker("hover", "Letter bank details"); await pause(3000);
    state.ghl.push({ step: "letter sent", at: new Date().toISOString(), note: "letter email sent by the setup after the save" }); save();
  });

  // 3. Set password, then the unpaid Home.
  await run("password", async () => {
    const p = player;
    const link = sql(`SELECT invite_link FROM payment_plans WHERE submission_id = '${state.id}'`)[0].invite_link.replace(/^https?:\/\/[^/]+/, B);
    await p.goto(link); await settle(p, 900);
    await focus(p);
    step(3, "Player", "Set a password from the email's button, then the unpaid Home");
    await hover(p, p.getByRole("heading", { name: new RegExp(`welcome`, "i") }).first(), "First-name welcome", 1600);
    await type(p, p.locator("input[name=password]"), PLAYER_PASS, "Password");
    await type(p, p.locator("input[name=confirmPassword]"), PLAYER_PASS, "Confirm password");
    await click(p, p.getByRole("button", { name: /Set password/i }), "Set password");
    await wait("set password", async () => { await p.waitForURL(u => !u.pathname.startsWith("/accept-invite"), { timeout: 30000 }); await settle(p, 1200); });
    if (!p.url().includes("/player/home")) await wait("home", () => go(p, "/player/home"));
  });

  // 3 (cont.). The unpaid Home (redesigned): Spot held with its countdown, the welcome video, Waiting for you inside, the market, the portal preview. Its own checkpoint, so a
  // resume after the password is set (the invite link works once) films Home again without the set-password part.
  await run("unpaid", async () => {
    const p = player;
    if (!p.url().includes("/player/home")) await offCamera(() => go(p, "/player/home"));
    await focus(p);
    role("Player", "Unpaid Home: spot held, what is waiting, the portal preview");
    await hover(p, p.getByText(/Spot held until/).first(), "Spot held", 2200);
    await hoverIf(p, p.getByRole("heading", { name: /welcome,/i }).first(), "Welcome", 900);
    await hoverIf(p, p.getByText("Welcome video", { exact: true }).first(), "Welcome video", 1500);
    await hover(p, p.getByText(/Waiting for you inside/i).first(), "What is waiting", 1300);
    await hoverIf(p, p.getByText("CV & Highlights Reel").first(), "Waiting card", 1500);
    await hoverIf(p, p.getByText("Your pathway").first(), "Pathway card", 1500);
    await hoverIf(p, p.getByText(/^Your market:/).first(), "Your market", 1400);
    await hoverIf(p, p.getByText(/See each part of your portal/).first(), "Portal preview", 1800);
    // The contacts card (closer by email, no WhatsApp, issue #364) sits folded at the bottom.
    const contacts = p.getByRole("button", { name: /Your contacts/ }).first();
    if (await contacts.count()) {
      await click(p, contacts, "Contacts");
      await hoverIf(p, p.getByText(/@/).last(), "Contacts card", 1700);
      await click(p, contacts, "Fold contacts");
    }
    await toTop(p);
  });

  // 4. Payment: €2,500.00 in full, bank details in full, proof, review.
  const cur = p => p.locator(".pay-wizard__step:not([hidden])"), cont = p => p.locator(".pay-wizard__step:not([hidden]), .pay-wizard__nav").getByRole("button", { name: "Continue" }).first();
  await run("payment", async () => {
    const p = player;
    if (!p.url().includes("/player/home")) await offCamera(() => go(p, "/player/home"));
    await focus(p);
    step(4, "Player", "Payment: €2,500.00 in full, bank details, proof, review");
    await click(p, p.getByRole("link", { name: /Secure my spot/i }).or(p.getByRole("button", { name: /Secure my spot/i })).first(), "Complete your payment");
    await wait("payment wizard", async () => { await p.locator(".pay-wizard").first().waitFor({ timeout: 30000 }); await settle(p, 800); });
    await hover(p, cur(p).getByText("€2,500.00").first(), "Price", 1600);
    await hoverIf(p, cur(p).getByText("In full").first(), "In full", 900);
    await hoverIf(p, cur(p).getByText("Bank transfer").first(), "How you pay", 700);
    await click(p, cont(p), "Continue"); await pause(900);
    await hover(p, cur(p).locator(".ds-bank__row--reference, .ds-bank__reference").first(), "Payment reference", 1400);
    await hoverIf(p, cur(p).getByText("€2,500.00").first(), "Amount due", 1400);
    for (const row of (await cur(p).locator(".ds-bank__row").all()).slice(0, 5)) await hoverIf(p, row, "Bank row", 650);
    await hover(p, cur(p).locator(".upload-zone").or(cur(p).getByText(/Drag your proof here/)).first(), "Upload proof", 700);
    await cur(p).locator("input[type=file]").first().setInputFiles(path.join(HERE, "proof.png")); await pause(1100);
    await hoverIf(p, cur(p).getByText("proof.png").first(), "proof.png", 900);
    await click(p, cont(p), "Continue"); await pause(900);
    const rv = p.locator(".pay-review");
    for (const sec of (await rv.locator(".pay-review__section").all()).slice(0, 3)) await hoverIf(p, sec, "Review row", 650);
    await hover(p, rv.locator(".pay-review__total").first(), "You send", 1200);
  });

  // 5. Proof sent: the tick, Send proof (GHL write), the invoice details, then CV and footage open at once; staff see Waiting for funds later.
  await run("proof", async () => {
    const p = player; await focus(p);
    step(5, "Player", "Proof sent: invoice details, then CV and footage open at once");
    await tick(p, p.locator("input[name=sentTick]"), "I sent and agree"); await pause(800);
    await offCamera(() => ensureSync("proof uploaded"));
    await focus(p);
    await click(p, p.getByRole("button", { name: /I have paid|Send proof/i }), "I have paid");
    await wait("send proof", async () => { await p.locator("input[name=street]").waitFor({ timeout: 45000 }); await settle(p, 800); });
    await hover(p, p.getByRole("heading", { name: /invoice details|Confirmed Payment Invoice/i }).first(), "Invoice screen", 1700);
    await type(p, p.locator("input[name=street]"), "12 Demo Street", "Street");
    await type(p, p.locator("input[name=city]"), "Limassol", "City");
    await type(p, p.locator("input[name=postcode]"), "4815", "Postcode");
    if (!(await value(p, "country"))) await choose(p, "country", "Cyprus", "Invoice country", true);
    await tick(p, p.locator("input[name=confirm]"), "Confirm invoice details");
    if (await p.locator("input[name=terms]").count()) await tick(p, p.locator("input[name=terms]"), "Terms of Service");
    await click(p, p.getByRole("button", { name: /Save my invoice details|Generate my invoice/i }), "Save invoice details");
    await wait("invoice saved", async () => { await p.locator("input[name=street]").waitFor({ state: "detached", timeout: 45000 }); await settle(p, 1000); });
    // Since #227 the new-flow Home is the Window ready checklist: the payment row waits with the team (Verifying), then Player details, then the CV and the footage.
    await wait("home", () => go(p, "/player/home"));
    await hoverIf(p, p.locator('section[aria-label="Window ready"]').first(), "Window ready", 1300);
    await hover(p, p.getByText("Agreement and payment").first(), "Payment verifying", 1800);
    await hoverIf(p, p.getByText("With the team").first(), "With the team", 1200);
    await hoverIf(p, p.getByRole("link", { name: /^Continue:/ }).first(), "Your details next", 900);
    await wait("details", () => go(p, "/player/home?step=details"));
    await hoverIf(p, p.getByText("Payer", { exact: true }).first(), "Details", 1100);
    await click(p, p.getByRole("button", { name: /My details are correct/i }), "My details are correct");
    await wait("details saved", async () => { await p.getByText("Details confirmed").first().waitFor({ timeout: 30000 }); await settle(p, 800); });
  });

  // 5 (cont.). Home's checklist after the details: the CV and the footage are open while the payment is checked. Its own checkpoint (the proof is sent once).
  await run("ready", async () => {
    const p = player;
    await offCamera(() => go(p, "/player/home"));
    await focus(p);
    const panel = p.locator('section[aria-label="Window ready"]').first();
    await hoverIf(p, panel, "Window ready score", 900);
    const row = label => panel.locator("li, [class*=row]").filter({ hasText: label }).last();
    await hover(p, row("Your CV"), "CV and footage open", 1600);
    await hoverIf(p, row("Highlights video"), "Footage open", 1600);
  });

  // 6. CV: no Rules step, DD/MM/YYYY, language levels, About me with the live count; generated; the admin sees Waiting for funds.
  await run("cv", async () => {
    const p = player; await focus(p);
    step(6, "Player", "CV: the FXP CV form, prefilled from the registration, then generated");
    await wait("cv", () => go(p, "/player/home?step=cv"));
    await wait("cv step", async () => { await p.locator("input[name=name]").or(p.getByRole("button", { name: /Start blank/i })).first().waitFor({ timeout: 30000 }); await settle(p, 800); });
    const blank = p.getByRole("button", { name: /^Start blank/i });
    if (await blank.count()) { await click(p, blank.first(), "Start blank"); await wait("cv form", () => p.locator("input[name=name]").waitFor()); }
    await hover(p, p.getByRole("heading", { name: /Build your CV|CV information/ }).first(), "CV form", 1300);
    await hover(p, p.locator("input[name=name]"), "Prefilled name", 800);
    await hover(p, p.locator('button:has(.ds-date-picker__value)').first(), "Date of birth DD/MM/YYYY", 1500);
    tempo = 0.5;
    await hover(p, p.getByText(/Drag your image here|choose a file/i).first(), "Photo", 500);
    await p.locator("input[name=cv-photo]").setInputFiles(SAMPLES.photos[0]);
    await wait("photo", () => p.getByRole("button", { name: /Remove photo/ }).first().waitFor({ timeout: 45000 }));
    await hover(p, p.getByRole("button", { name: /Remove photo/ }).first(), "Photo added", 600);
    const val = async sel => (await p.locator(sel).first().inputValue().catch(() => "")).trim();
    if (!(await val('[name="personal.pob"]'))) await type(p, p.locator('[name="personal.pob"]'), "Manila, Philippines", "Place of birth");
    if (!(await val('[name="personal.height"]'))) await type(p, p.locator('[name="personal.height"]'), "181 cm", "Height");
    if (!(await value(p, "personal.foot"))) await choose(p, "personal.foot", "Right", "Preferred foot");
    if (!(await val('[name="clubs.0.name"]'))) await type(p, p.locator('[name="clubs.0.name"]'), "Limassol Lions FC", "Club");
    if (!(await val('[name="clubs.0.country"]'))) await type(p, p.locator('[name="clubs.0.country"]'), "Cyprus, amateur league", "Division");
    if (!(await val('[name="clubs.0.years"]'))) await type(p, p.locator('[name="clubs.0.years"]'), "2022 to 2025", "Years");
    if (!(await val('[name="languages.0.name"]'))) await type(p, p.locator('[name="languages.0.name"]'), "English", "Language");
    tempo = 1;
    await click(p, await trigger(p, "languages.0.level"), "Language level"); await pause(500);
    marker("hover", "Language levels"); await pause(1600);
    await click(p, p.getByRole("option", { name: "Fluent", exact: true }), "Fluent");
    const about = "I am a striker who attacks the near post and presses from the front. I want regular senior minutes in Europe, and I am ready to move for the right club and work every day to earn my place in the team.";
    await click(p, p.locator('[name="aboutMe"]'), "About me");
    const a0 = rel(); await p.keyboard.type(about.slice(0, 70), { delay: 28 }); typing.push({ label: "About me", tStart: a0, tEnd: rel() });
    await hoverIf(p, p.getByText(/\d+ \/ 400/).first(), "Live count", 900);
    await p.locator('[name="aboutMe"]').fill(about); await p.locator('[name="aboutMe"]').press("End");
    await hover(p, p.getByText(/\d+ \/ 400/).first(), "About me count", 1800);
    await wait("autosave", () => sleep(2500));
    await click(p, p.getByRole("button", { name: /Send to team/i }), "Send to team");
    await wait("cv sent", async () => { await p.getByText(/has been generated/).first().waitFor({ timeout: 90000 }); await settle(p, 800); });
    await hover(p, p.getByText(/has been generated/).first(), "CV generated", 2000);
    await hoverIf(p, p.getByRole("button", { name: /Preview my CV/ }), "Preview my CV", 900);
    const a = admin;
    await offCamera(() => go(a, "/cv-review"));
    await focus(a, portal("/cv-review", "CV Review · FUTXPERFORM"));
    role("Admin", "CV Review: the CV is in, Approve waits for the funds");
    const row = a.getByRole("link", { name: NAME(), exact: true }).first();
    await hover(a, row, "CV Review queue", 1300);
    await click(a, row, "Open the CV");
    await wait("cv detail", async () => { await a.waitForURL(u => /\/cv-review\/.+/.test(u.pathname)); await settle(a, 900); });
    setChrome(`${HOST}${new URL(a.url()).pathname}`, `CV Review · ${NAME()}`);
    await hover(a, a.getByRole("button", { name: "Waiting for funds" }).first(), "Waiting for funds", 2600);
  });

  const footageKit = p => ({
    part: () => p.locator(".footage-wizard__part:not([hidden])"),
    next: label => p.locator(".footage-form__send").getByRole("button", { name: label }),
    quiet: label => wait(label, async () => { await p.waitForFunction(() => !document.querySelector(".footage-wizard__part:not([hidden]) .ds-file-slot__bar"), null, { timeout: 300000 }); await sleep(400); }),
  });
  const STAMPS = ["0:05 - 0:20 Run in behind, 0:40 - 0:55 Near-post header", "0:10 - 0:25 Hold-up play, 0:45 - 1:00 Finish"];

  // 7. Footage: the filming guide gate, the running total to 2:00, the label from the CV, In review (GHL write); the Videos card waits for funds.
  await run("footage", async () => {
    const p = player; await focus(p);
    step(7, "Player", "Footage: the filming guide, two clips past 2:00, the label from the CV");
    await wait("footage", () => go(p, "/player/home?step=video"));
    const { part, next, quiet } = footageKit(p);
    await hoverIf(p, p.getByText("Before you start").first(), "Before you start", 1100);
    await hover(p, part().locator(".ds-file-slot--filled").first(), "CV photo reused", 2000);
    const slot = part().locator(".ds-file-slot:not(.ds-file-slot--filled)").first();
    if (await slot.count()) { await hover(p, slot, "Photo 2", 600); await slot.locator("input[type=file]").setInputFiles(SAMPLES.photos[1]); await quiet("photo 2"); await pause(500); }
    await click(p, next(/Next: Clips/i), "Next: Clips"); await pause(900);
    const v = part().locator("video.ds-guide__video").first();
    const gate = await v.count() > 0;
    state.filmingGuide = gate ? "gate shown" : "gate off"; save();
    if (gate) {
      await hover(p, part().locator(".ds-guide").first(), "Filming guide", 1200);
      await hoverIf(p, part().getByText("Unlocks after the guide").first(), "Clips locked", 1300);
      await moveTo(p, v, "Play the guide"); marker("click", "Play the guide");
      await v.evaluate(x => { x.muted = true; return x.play(); });
      beat(true); await wait("guide plays", () => p.waitForFunction(() => document.querySelector("video.ds-guide__video")?.ended, null, { timeout: 60000 })); beat(false);
      marker("hover", "Filming guide ended"); await pause(900);
      await tick(p, part().locator(".ds-guide input[type=checkbox]").first(), "I've watched this");
      await wait("guide saved", () => p.waitForFunction(() => !document.querySelector(".footage-wizard__part:not([hidden]) .ds-file-slot input[type=file]")?.disabled, null, { timeout: 30000 }));
    }
    for (const [i, f] of SAMPLES.clips.entries()) {
      if (i) await click(p, part().getByRole("button", { name: /Add another clip/i }), "Add another clip");
      const s = part().locator(".ds-file-slot:not(.ds-file-slot--filled)").first();
      await hover(p, s, `Clip ${i + 1}`, 500);
      await s.locator("input[type=file]").setInputFiles(f); await pause(800); await quiet(`clip ${i + 1}`);
      await hover(p, p.getByText(/Footage total/).first(), i ? "Total reaches 2:00" : "Running total", 1800);
      const ta = part().locator("textarea").nth(i);
      await type(p, ta, STAMPS[i], `Timestamps ${i + 1}`);
    }
    await click(p, next(/Next: Details/i), "Next: Details"); await pause(900);
    await type(p, part().locator("textarea").first(), "White shirt, number 9", "Clip note");
  });

  // 7 (cont.). The on-screen label from the CV, Review and send (GHL write), In review; the Videos card waits for funds. A resume here (the guide counts as watched
  // once, so the gate cannot be filmed twice) fills the photos, clips and note again off camera first; the form keeps no draft.
  await run("footage2", async () => {
    const p = player, { part, next, quiet } = footageKit(p);
    if (!(await part().getByLabel("On-screen label").count())) await offCamera(async () => {
      await go(p, "/player/home?step=video"); tempo = 0.3;
      const slot = part().locator(".ds-file-slot:not(.ds-file-slot--filled)").first();
      if (await slot.count()) { await slot.locator("input[type=file]").setInputFiles(SAMPLES.photos[1]); await quiet("photo 2"); }
      await next(/Next: Clips/i).click(); await sleep(1200);
      for (const [i, f] of SAMPLES.clips.entries()) {
        if (i) await part().getByRole("button", { name: /Add another clip/i }).click();
        await part().locator(".ds-file-slot:not(.ds-file-slot--filled)").first().locator("input[type=file]").setInputFiles(f); await sleep(800); await quiet(`clip ${i + 1}`);
        await part().locator("textarea").nth(i).fill(STAMPS[i]);
      }
      await next(/Next: Details/i).click(); await sleep(1000);
      await part().locator("textarea").first().fill("White shirt, number 9"); await sleep(400);
      await p.evaluate(() => window.__smooth(null, 0)); tempo = 1;
    });
    await focus(p);
    await hover(p, part().getByLabel("On-screen label"), "On-screen label", 2200);
    await click(p, next(/Next: Review/i), "Next: Review & send"); await pause(1000);
    for (const c of (await part().locator("h3").all()).slice(0, 4)) await hoverIf(p, c, "Review card", 600);
    await offCamera(() => ensureSync("footage sent"));
    await focus(p);
    await click(p, next(/Send for review/i), "Send for review");
    await wait("send footage", async () => { await p.getByText("In review", { exact: true }).first().waitFor({ timeout: 90000 }); await settle(p, 1000); });
    await hover(p, p.getByText("In review", { exact: true }).first(), "In review", 2000);
    await hoverIf(p, p.getByText("On-screen label").first(), "Label sent", 1300);
  });

  // 7 (cont.). In Videos the admin's Send to editor waits for the funds. Its own checkpoint (the footage is sent once).
  await run("videos", async () => {
    const a = admin;
    await offCamera(() => go(a, "/video"));
    await focus(a, portal("/video", "Videos · FUTXPERFORM"));
    role("Admin", "Videos: the footage is in, Send to editor waits for the funds");
    const card = a.getByRole("button", { name: NAME(), exact: true }).first();
    await hover(a, card, "Videos card", 1100);
    await click(a, card, "Open card");
    const dlg = a.getByRole("dialog").last(); await wait("card", () => dlg.waitFor());
    await hoverIf(a, dlg.getByText(/Watched on/).first(), "Filming guide watched", 1300);
    await hover(a, dlg.getByRole("button", { name: "Waiting for funds" }).first(), "Waiting for funds", 2400);
    await a.keyboard.press("Escape"); await pause(500);
  });

  // 8. Funds received: the Airwallex demo deposit (simulation), matched by reference; the admin view.
  await run("funds", async () => {
    const a = admin;
    await offCamera(() => go(a, `/approvals/${encodeURIComponent(state.id)}`));
    await focus(a, portal(`/approvals/${encodeURIComponent(state.id)}`, "Approvals · FUTXPERFORM"));
    step(8, "Admin", `Funds received: the bank transfer arrives in Airwallex with reference ${state.reference}`);
    await hover(a, a.locator("h1").first(), "Approvals before", 1200);
    await hoverIf(a, a.getByText(/Amount due now/).first(), "Amount due now", 1400);
    await hoverIf(a, a.getByRole("button", { name: "Funds received" }).first(), "Funds not received yet", 1300);
    await offCamera(() => ensureSync("funds received"));
    await focus(a);
    role("Airwallex demo", `Simulated deposit: €2,500.00 · reference ${state.reference}`);
    const t0 = Date.now(); let sim = null, dep = null, plan = null;
    beat(true);
    sim = await simulateDeposit({ amount: 2500, reference: state.reference, payer: `${NAME()} (test payer)` });
    state.deposit = { api: sim.status, error: sim.error }; save();
    if (sim.status >= 300) throw new Error(`Airwallex simulation answered ${sim.status}: ${sim.error}`);
    await wait("deposit match", async () => {
      for (let i = 0; i < 40; i++) {
        dep = sql(`SELECT state, amount_minor, currency FROM airwallex_deposits WHERE reference = '${state.reference}' ORDER BY updated_at DESC LIMIT 1`)[0] ?? null;
        plan = sql(`SELECT funds_received_at FROM payment_plans WHERE submission_id = '${state.id}'`)[0];
        if (dep?.state === "recorded" && plan?.funds_received_at) break;
        if (Date.now() - t0 > 120_000) break;
        await sleep(3000);
      }
    });
    beat(false);
    state.deposit = { ...state.deposit, state: dep?.state ?? null, matchSeconds: Math.round((Date.now() - t0) / 1000), fundsReceivedAt: plan?.funds_received_at ?? null }; save();
    if (!(dep?.state === "recorded" && plan?.funds_received_at)) throw new Error(`the deposit was not matched in 2 minutes (state ${dep?.state ?? "none"})`);
    role("Admin", "Funds received, set by the Airwallex match");
    await wait("reload", () => go(a, `/approvals/${encodeURIComponent(state.id)}`));
    await hover(a, a.getByText("Funds received").first(), "Funds received", 1800);
    await hoverIf(a, a.getByText(/Fully paid/).first(), "Fully paid", 1400);
    await hoverIf(a, a.getByText(/€2,500\.00 received/).first(), "Payment recorded", 1600);
    const search = a.getByPlaceholder(/Search Evidence log/i).or(a.locator('input[type=search]').nth(1)).first();
    await type(a, search, "Airwallex", "Search the evidence log");
    await wait("filter", () => sleep(1200));
    await hoverIf(a, a.locator("table").getByText(/Airwallex/).first(), "Airwallex evidence", 2600);
  });

  // 9. You're in: the email, then the player's screen (GHL write with the funds).
  await run("youre", async () => {
    step(9, "Email", "You're in: the email, then the portal");
    if (!mails) { startMailServer(); buildMails(); }
    await showMail("youre", "FUTXPERFORM-Welcome-Pack.pdf", { url: "mail.example.test/inbox", title: "Inbox · You're in" });
    const p = player; await focus(p);
    role("Player", "You're in, with the next two business days");
    await wait("home", () => go(p, "/player/home"));
    const yi = p.getByText(/You're in,/i).first();
    if (!(await yi.count())) await wait("step", () => go(p, "/player/home?step=onboarding"));
    await hover(p, p.getByText(/You're in,/i).first(), "You're in screen", 2200);
    await hoverIf(p, p.getByRole("heading", { name: /next 2 business days/i }), "Next 2 business days", 1800);
    await hoverIf(p, p.getByRole("button", { name: /Highlight video.*Current step/ }), "Highlight video current", 1500);
    state.ghl.push({ step: "you're in", at: new Date().toISOString(), note: "with Funds received" }); save();
  });

  // 10. Team review: the admin approves the CV (GHL write) and sends the footage to an editor; the editor starts editing.
  await run("review", async () => {
    const a = admin;
    await offCamera(async () => { await ensureSync("cv approved"); await go(a, "/cv-review"); });
    await focus(a, portal("/cv-review", "CV Review · FUTXPERFORM"));
    step(10, "Admin", "CV Review: open the PDF, then Approve");
    const row = a.getByRole("link", { name: NAME(), exact: true }).first();
    await click(a, row, "Open the player's CV");
    await wait("cv detail", async () => { await a.waitForURL(u => /\/cv-review\/.+/.test(u.pathname)); await settle(a, 900); });
    setChrome(`${HOST}${new URL(a.url()).pathname}`, `CV Review · ${NAME()}`);
    await click(a, a.getByRole("link", { name: "Open PDF" }).or(a.getByRole("button", { name: "Open PDF" })).first(), "Open PDF");
    await wait("pdf", async () => { await a.getByRole("dialog").getByText(/Page 1 of/).first().waitFor({ timeout: 90000 }); await sleep(1500); });
    marker("hover", "CV PDF"); beat(true); await pause(3600); beat(false);
    await a.keyboard.press("Escape"); await pause(700);
    await click(a, a.getByRole("button", { name: "Approve", exact: true }).first(), "Approve"); await pause(600);
    await click(a, a.getByRole("dialog").getByRole("button", { name: "Approve", exact: true }), "Confirm approve");
    await wait("approve", () => a.getByText(/^Approved\./).first().waitFor({ timeout: 45000 }));
    await hover(a, a.getByText(/^Approved\./).first(), "Approved", 1600);
    role("Admin", "Videos: Next sends the footage to an editor");
    await wait("videos", () => go(a, "/video"));
    setChrome(`${HOST}/video`, "Videos · FUTXPERFORM");
    const card = a.getByRole("button", { name: NAME(), exact: true }).first();
    await click(a, card, "Open card");
    const dlg = a.getByRole("dialog").last(); await wait("card", () => dlg.waitFor());
    await click(a, dlg.getByRole("button", { name: "Next", exact: true }), "Next");
    await wait("assigned", async () => { for (let i = 0; i < 20; i++) { const r = sql(`SELECT v.status, a.email FROM player_videos v LEFT JOIN account a ON a.id = v.assigned_editor_id WHERE v.ghl_contact_id = '${state.contactId}'`)[0]; if (r?.status === "ready_for_editing") { state.editor = r.email === EMAILS.editor ? "demo editor" : "another editor"; save(); break; } await sleep(1500); } });
  });

  // 10 (continued). The footage goes to the demo editor (Change editor when Next picked another one); the editor starts editing.
  await run("assign", async () => {
    const a = admin;
    const who = () => sql(`SELECT v.status, a.email FROM player_videos v LEFT JOIN account a ON a.id = v.assigned_editor_id WHERE v.ghl_contact_id = '${state.contactId}'`)[0] ?? {};
    if (!["editing", "final_review", "player_review", "done"].includes(videoStatus()) && who().email !== EMAILS.editor) {
      await offCamera(() => go(a, "/video"));
      await focus(a, portal("/video", "Videos · FUTXPERFORM"));
      role("Admin", "Videos: the footage goes to the demo editor");
      await click(a, a.getByRole("button", { name: NAME(), exact: true }).first(), "Open card");
      const d2 = a.getByRole("dialog").last(); await wait("card", () => d2.waitFor());
      await click(a, d2.getByRole("combobox", { name: "Change editor" }), "Change editor"); await pause(400);
      await click(a, a.getByRole("option", { name: "FXP Demo Editor", exact: true }).first(), "FXP Demo Editor"); await pause(400);
      await click(a, d2.locator('button[type="submit"]', { hasText: "Change editor" }), "Change editor");
      await wait("reassigned", async () => { for (let i = 0; i < 20 && who().email !== EMAILS.editor; i++) await sleep(1500); });
      if (who().email !== EMAILS.editor) throw new Error(`the video is not assigned to the demo editor (${who().email})`);
      await a.keyboard.press("Escape"); await pause(500);
      await wait("refresh", () => go(a, "/video"));
      await hoverIf(a, a.getByRole("button", { name: NAME(), exact: true }).first(), "Ready for Editing", 1600);
    }
    const e = editor;
    await offCamera(() => go(e, "/video/editing"));
    await focus(e, portal("/video/editing", "Editor's Task Board · FUTXPERFORM"));
    role("Editor", "Editor's Task Board: the editor picks up the footage");
    await hoverIf(e, e.getByRole("link", { name: "Editor's Task Board" }).first(), "Editor's Task Board", 1000);
    const ecard = e.getByRole("button", { name: NAME(), exact: true }).first();
    if (videoStatus() === "ready_for_editing") {
      await hover(e, ecard, "To Start", 1300);
      await click(e, ecard, "Open card");
      const ed = e.getByRole("dialog").last(); await wait("card", () => ed.waitFor());
      await hoverIf(e, ed.getByText("White shirt, number 9").first(), "Clip note", 1200);
      await click(e, ed.getByRole("button", { name: "Start editing" }), "Start editing");
      await wait("editing", () => untilStatus("editing", 60));
      await e.keyboard.press("Escape"); await pause(500);
      await wait("board", () => go(e, "/video/editing"));
    }
    await hoverIf(e, ecard, "Editing", 1800);
  });

  // 11. Editing done: the redesigned Editor Portal (#476): the two-item sidebar, the Editor Task Modal, the final video and the CapCut link, Send for final check; then the
  // admin's Final Check passes it to the player.
  await run("editdone", async () => {
    const e = editor;
    await offCamera(() => go(e, "/video/editing"));
    await focus(e, portal("/video/editing", "Editor's Task Board · FUTXPERFORM"));
    step(11, "Editor", "Editor Portal: the task board, the final video, Send for final check");
    await hoverIf(e, e.getByRole("link", { name: "Editor's Task Board" }).first(), "Editor sidebar", 1500);
    await hoverIf(e, e.getByRole("link", { name: "Messages", exact: true }).first(), "Sidebar Messages", 900);
    // A resume after the send (the portal only moves forward) films the board and the Final Check again.
    const sent = ["final_review", "player_review", "done"].includes(videoStatus());
    const ecard = e.getByRole("button", { name: NAME(), exact: true }).first();
    await hover(e, ecard, "Editing column", 1300);
    if (!sent) {
    await click(e, ecard, "Open the task");
    const ed = e.getByRole("dialog").last(); await wait("task", () => ed.waitFor());
    marker("hover", "Editor Task Modal"); await pause(1800);
    await hoverIf(e, ed.getByRole("heading", { name: "Deliverables" }).first(), "Deliverables", 1000);
    await hoverIf(e, ed.getByText(/Drag the final video here/).first(), "Final video", 800);
    await ed.getByLabel("Upload the final video", { exact: true }).setInputFiles(SAMPLES.final);
    await wait("final upload", () => ed.getByText("Video · Ready to submit").first().waitFor({ timeout: 300000 }));
    await hover(e, ed.getByText("Video · Ready to submit").first(), "Final video uploaded", 1500);
    const capcut = ed.getByLabel("Paste CapCut link");
    if (await capcut.count()) await type(e, capcut, "https://example.test/capcut/demo-project", "CapCut link");
    await click(e, ed.getByRole("button", { name: "Send for final check" }), "Send for final check");
    await wait("final check", () => untilStatus("final_review"));
    await hoverIf(e, ed.getByText("Submitted for final check").first(), "Submitted for final check", 1700);
    await e.keyboard.press("Escape"); await pause(500);
    await wait("board", () => go(e, "/video/editing"));
    }
    await hoverIf(e, e.getByRole("button", { name: NAME(), exact: true }).first(), "Final Check column", 1600);
  });

  // 11 (continued). The admin's Final Check passes the edit to the player.
  await run("finalcheck", async () => {
    const a = admin;
    await offCamera(async () => { await ensureSync("final check"); await go(a, "/video"); });
    await focus(a, portal("/video", "Videos · FUTXPERFORM"));
    role("Admin", "Final Check: the admin watches the edit and passes it to the player");
    const card = a.getByRole("button", { name: NAME(), exact: true }).first();
    await hover(a, card, "Final Check", 1300);
    await click(a, card, "Open card");
    const dlg = a.getByRole("dialog").last();
    await wait("card", async () => { try { await dlg.waitFor({ timeout: 8000 }); } catch { await card.click(); await dlg.waitFor(); } });
    await hoverIf(a, dlg.getByRole("heading", { name: "Media" }).first(), "Final video in Media", 1600);
    if (videoStatus() === "final_review") {
      await click(a, dlg.getByRole("button", { name: "Pass to player" }), "Pass to player");
      // A passing edge fault can drop the request before the Worker sees it (the card shows "Something went wrong"): press once more.
      await wait("passed", async () => { try { await untilStatus("player_review", 24); } catch { console.error("  (retry Pass to player)"); await dlg.getByRole("button", { name: "Pass to player" }).click(); await untilStatus("player_review"); } });
    }
    await a.keyboard.press("Escape"); await pause(500);
    await wait("board", () => go(a, "/video"));
    await hoverIf(a, a.getByRole("button", { name: NAME(), exact: true }).first(), "Player Review column", 1600);
  });

  // 12. Player review: Home's Window ready score (the video is the last row), the final video, Approve video (GHL sync checked); the editor's card moves to Done.
  await run("playerreview", async () => {
    const p = player;
    await offCamera(() => go(p, "/player/home"));
    await focus(p);
    step(12, "Player", "Player review: watch the final video, then approve it");
    await hoverIf(p, p.locator('section[aria-label="Window ready"]').first(), "Window ready score", 2000);
    await hoverIf(p, p.locator('section[aria-label="Window ready"] li, section[aria-label="Window ready"] [class*=row]').filter({ hasText: "Highlights video" }).last(), "Highlights row", 1400);
    await wait("video step", () => go(p, "/player/home?step=video"));
    await hoverIf(p, p.getByText("Ready for your review").first(), "Ready for your review", 1400);
    const tile = p.getByRole("button", { name: /Your final video/ }).first();
    await click(p, tile, "Play the final video");
    marker("hover", "Final video plays"); beat(true); await pause(4500); beat(false);
    if (await p.getByRole("dialog").count()) { await p.keyboard.press("Escape"); await pause(600); }
    await hover(p, p.getByRole("heading", { name: "Your review" }).first(), "Your review", 1400);
    if (videoStatus() === "player_review") {
      await offCamera(() => ensureSync("video approved"));
      await focus(p);
      await click(p, p.getByRole("button", { name: "Approve video" }), "Approve video");
    }
    await wait("approved", () => p.getByText("You approved this video.").first().waitFor({ timeout: 60000 }));
    await hover(p, p.getByText("You approved this video.").first(), "You approved this video", 1800);
    state.upgradeDialog = await p.getByRole("dialog").count(); save();
    const e = editor;
    await offCamera(() => go(e, "/video/editing"));
    await focus(e, portal("/video/editing", "Editor's Task Board · FUTXPERFORM"));
    role("Editor", "The editor's card moves to Done");
    await hoverIf(e, e.getByRole("button", { name: NAME(), exact: true }).first(), "Done column", 2200);
  });

  // 13. Profile live: the first Home load at 100 opens "You are live to clubs" (pack screen 07) once, then Enter the portal.
  await run("live", async () => {
    const p = player;
    await focus(p);
    step(13, "Player", "Profile live: the player is live to clubs");
    // The screen may already be up from the approval in step 12 (it is a full page, not a dialog); otherwise the first Home load opens it.
    const done = p.locator("main, body").filter({ has: p.getByText("You are live to clubs") }).first();
    if (!await done.count()) await wait("home", () => go(p, "/player/home"));
    state.youAreLive = await done.count() > 0 ? "shown" : "already seen"; save();
    if (state.youAreLive === "shown") {
      await hover(p, done.getByText("You are live to clubs").first(), "You are live", 2400);
      await hoverIf(p, done.getByText("Onboarding complete").first(), "Onboarding complete", 1200);
      await hoverIf(p, done.getByText(/window|transfer/i).first(), "Live window line", 1600);
      await hoverIf(p, done.getByText("Request any opportunity that fits you").first(), "Live lines", 1600);
      await click(p, done.getByRole("link", { name: /Enter the portal/ }), "Enter the portal");
      await wait("live home", () => settle(p, 1000));
    }
    await hoverIf(p, p.getByText("Your status").first(), "Live Home", 1800);
  });

  // 14. The live portal: Home, Market, Opportunities (the fitting opportunity under Fits me, Strong fit), Me (club card, Download CV, Share card), Membership.
  const tab = (p, name) => p.locator("nav.ds-player-tabs").getByRole("link", { name, exact: true }).first();
  await run("portal", async () => {
    await offCamera(() => ensureOpportunity());
    const p = player;
    await offCamera(() => go(p, "/player/home"));
    await focus(p);
    step(14, "Player", "The live portal: Home, Market, Opportunities and Me, with its Membership link");
    await hoverIf(p, p.getByText("Your status").first(), "Live status", 1800);
    await hoverIf(p, p.getByText("One thing today").first(), "One thing today", 1700);
    await hoverIf(p, p.getByText(/Days (to|until) the/).first(), "Window countdown", 1700);
    await hoverIf(p, p.getByText("New opportunities that fit you").first(), "New opportunities", 1700);
    await click(p, tab(p, "Market"), "Market");
    await wait("market", () => settle(p, 800));
    await hoverIf(p, p.getByText("Your market").first(), "Market", 1200);
    await hoverIf(p, p.locator("[class*=stage-timeline], [class*=timeline]").first(), "Stage timeline", 2000);
    await hoverIf(p, p.getByText("Markets we are working").first(), "Markets", 1600);
    await click(p, tab(p, "Opportunities"), "Opportunities");
    await wait("opportunities", () => settle(p, 800));
    await hoverIf(p, p.getByRole("tab", { name: "Fits me" }).first(), "Fits me", 1300);
    await hover(p, p.locator("article.ds-opportunity-card").first(), "Fitting opportunity", 2000);
    await hoverIf(p, p.locator("article.ds-opportunity-card").first().getByText("Strong fit").first(), "Strong fit", 1600);
    await click(p, tab(p, "Me"), "Me");
    await wait("me", () => settle(p, 800));
    await hoverIf(p, p.getByText("How clubs see you").first(), "How clubs see you", 1800);
    await hoverIf(p, p.getByRole("link", { name: /Download CV/ }).or(p.getByRole("button", { name: /Download CV/ })).first(), "Download CV", 1400);
    await hoverIf(p, p.getByRole("button", { name: /Share card/ }).or(p.getByRole("link", { name: /Share card/ })).first(), "Share card", 1400);
    await click(p, p.getByRole("link", { name: "Membership", exact: true }).first(), "Membership");
    await wait("membership", () => settle(p, 800));
    await hoverIf(p, p.getByText("Program", { exact: true }).first(), "Membership facts", 1700);
    await hoverIf(p, p.getByText("Window 1", { exact: true }).first(), "Membership window", 1300);
  });

  // 15. Opportunity request: the player ticks "I believe I meet the requirements" and sends it; the staff mark it Sent to club on /opportunities; the Requested tab shows it.
  await run("request", async () => {
    const p = player;
    await offCamera(() => go(p, "/player/opportunities"));
    await focus(p);
    step(15, "Player", "Request the opportunity; the staff send it to the club");
    const card = p.locator("article.ds-opportunity-card").first();
    await hover(p, card, "Opportunity card", 1500);
    // A resume after the request films the Requested state and the staff side again.
    if (!(await card.getByRole("button", { name: "Requested" }).count())) {
      await click(p, card.getByRole("button", { name: "Request this opportunity" }), "Request this opportunity");
      await tick(p, card.getByLabel("I believe I meet the requirements"), "I believe I meet the requirements");
      await hoverIf(p, card.getByText("I believe I meet the requirements").first(), "Tick text", 1400);
      await offCamera(() => ensureSync("opportunity request"));
      await focus(p);
      await click(p, card.getByRole("button", { name: "Send request" }), "Send request");
    }
    await wait("requested", () => p.getByRole("button", { name: "Requested" }).first().waitFor({ timeout: 45000 }));
    await hover(p, p.getByRole("button", { name: "Requested" }).first(), "Requested", 1500);
    const a = admin;
    await offCamera(() => go(a, "/opportunities"));
    await focus(a, portal("/opportunities", "Opportunities log · FUTXPERFORM"));
    role("Staff", "Opportunities log: the request queue, then Send to club");
    const row = a.locator('ul[aria-label="Requests"] > li').filter({ hasText: NAME() }).first();
    await hover(a, row, "Request queue", 2000);
    if (await row.getByRole("button", { name: "Send to club" }).count()) {
      await click(a, row.getByRole("button", { name: "Send to club" }), "Send to club");
      await wait("sent", () => row.getByRole("button", { name: "Club responded" }).waitFor({ timeout: 45000 }));
    }
    await hover(a, row, "Sent to club", 1800);
    await offCamera(() => go(p, "/player/opportunities?tab=requested"));
    await focus(p);
    role("Player", "Requested: the status is Sent to club");
    await hoverIf(p, p.getByRole("tab", { name: "Requested" }).first(), "Requested tab", 1000);
    await hover(p, p.getByText("Sent to club").first(), "Requested status", 2400);
  });

  // 16. What's next: the player's live Home and Market at stage 2, and the admin's journey at the end state.
  await run("next", async () => {
    const p = player;
    await offCamera(() => go(p, "/player/home"));
    await focus(p);
    step(16, "Player", "What's next: the player's stage and the admin's journey");
    await hoverIf(p, p.getByText("Your status").first(), "Player status", 2000);
    await click(p, tab(p, "Market"), "Market");
    await wait("market", async () => { await p.waitForURL(/\/player\/market/, { timeout: 30000 }).catch(() => go(p, "/player/market")); await settle(p, 800); });
    await hoverIf(p, p.getByText("Profile live").first(), "Player stage timeline", 2400);
    const a = admin;
    await offCamera(() => go(a, `/approvals/${encodeURIComponent(state.id)}`));
    await focus(a, portal(`/approvals/${encodeURIComponent(state.id)}`, "Approvals · FUTXPERFORM"));
    role("Admin", "The admin's journey at the end state");
    await a.evaluate(DESKTOP_CURSOR).catch(() => {});
    await a.mouse.move(700, 300, { steps: 6 }); beat(true);
    await pause(1200);
    await toTop(a);
    for (const label of ["Payment", "CV Upload", "Video Highlights", "Shortlist", "Opportunities"]) await hoverIf(a, a.locator(".progress-steps .progress-step").filter({ has: a.locator(".progress-step__title", { hasText: label }) }), `Admin tracker: ${label}`, 1600);
    await pause(1500); beat(false);
  });
} catch (err) {
  console.error("Capture stopped with error:", err?.message ?? err);
  if (!fails.length) fails.push(`run: ${err?.message ?? err}`);
} finally {
  beat(false);
  await flushSegment().catch(e => console.error("flush failed", e));
  if (steps.at(-1)) steps.at(-1).tEnd ??= segBaseMs;
  writeMarks(true);
  const done = state.verified.next;
  if (GHL_SYNC && (done || process.env.SYNC_OFF_ON_FAIL !== "no")) {
    try { const s = await ghlSyncSet(false); state.ghlSyncEnd = { on: s.on, tagShown: await tagShown(settingsPage) }; console.error("GHL sync OFF:", JSON.stringify(state.ghlSyncEnd)); }
    catch (e) { console.error("GHL sync off FAILED:", e.message); state.ghlSyncEnd = { error: e.message }; }
  }
  if (done || process.env.CLEANUP) await retireOpportunity().catch(e => console.error("opportunity clean-up FAILED:", e.message));
  if (done) writeMarks(false);
  save();
  mailServer?.kill();
  fs.rmSync(FRAMES, { recursive: true, force: true });
  for (const c of Object.values(ctx)) await c.close().catch(() => {});
  console.log(JSON.stringify({ steps: steps.length, segments: segments.length, seconds: segBaseMs / 1000, fails, verified: Object.keys(state.verified), blocked: state.blocked, deposit: state.deposit, filmingGuide: state.filmingGuide, youAreLive: state.youAreLive, opportunity: state.opportunity, opportunityRetired: state.opportunityRetired, ghlSyncEnd: state.ghlSyncEnd }));
  process.exit(fails.length ? 1 : 0);
}
