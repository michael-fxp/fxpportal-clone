/**
 * Phase A: capture the raw footage of the player onboarding flow, from closer setup through Video Highlights (local only).
 *
 * Prerequisites (see ../README.md):
 *   - Portal dev server on PORTAL_URL (default http://localhost:3171, GHL_READ_ONLY=1, GHL_API_BASE=http://127.0.0.1:4976)
 *   - GHL stub (`pnpm --filter @fxp/portal video:stub` on :4976) serving this seed's player (`SEED=<n> node capture/player.mjs` prints the arguments)
 *   - Search engine Worker (`wrangler dev` in apps/portal-search-engine) for the closer's lead search; this script adds the player to its LOCAL copy
 *   - welcome-pdf Worker on :8787 (`wrangler dev --port 8787`)
 *   - Mail frame server on :8765 serving MAIL_DIR
 *
 * Captures staff (closer, admin) and emails in a desktop viewport (1480x832 @1x) and the player in an iPhone 11 viewport
 * (414x896 @2x -> 828x1792). Encodes each contiguous device segment to assets/seg-<n>.mp4 immediately and deletes raw
 * frames to keep disk usage low. Writes capture/marks.json.
 *
 * Every scroll is eased in the page (window.__smooth); `tempo` shortens holds on the closer form, the rules and the CV form (markers get `brisk: true`).
 */
import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { makeSamples } from "./samples.mjs";
import { makePlayer } from "./player.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, "..");
const B = process.env.PORTAL_URL ?? "http://localhost:3171", MAILB = process.env.MAIL_URL ?? "http://127.0.0.1:8765";
const PORTAL = process.env.PORTAL_DIR ?? path.resolve(ROOT, "../portal");
const MAIL_DIR = process.env.MAIL_DIR ?? "/tmp/demo/mail", FRAMES = process.env.FRAMES_DIR ?? "/tmp/demo/frames", SAMPLES_DIR = process.env.SAMPLES_DIR ?? "/tmp/demo/samples";
const PASS = fs.readFileSync(process.env.PASSWORD_FILE ?? "/tmp/demo/pw", "utf8").trim();
const CLOSER = process.env.CLOSER_EMAIL ?? "qa95-closer@example.test", ADMIN = process.env.ADMIN_EMAIL ?? "qa-admin@example.test";

const DESKTOP = { w: 1480, h: 832, dpr: 1 };
const PHONE = { w: 414, h: 896, dpr: 2 }; // 828x1792 physical iPhone 11 screen

// ---------- Player data (faker, seeded per run; see player.mjs) ----------
const SEED = Number(process.env.SEED ?? Date.now() % 1_000_000);
const P = makePlayer(SEED);
const { first: FIRST, last: LAST, name: NAME, email: EMAIL, phone: PHONE_NUM, password: PLAYER_PASS } = P;
const ON_SCREEN = `${NAME}, striker, 2026`, CLIP_TITLE = P.clipTitle;
const SAMPLES = makeSamples(SAMPLES_DIR, { first: FIRST, last: LAST });
const ENGINE = process.env.ENGINE_DIR ?? path.resolve(ROOT, "../portal-search-engine");

// ---------- Virtual clock & segmented recording ----------
fs.rmSync(FRAMES, { recursive: true, force: true }); fs.mkdirSync(FRAMES, { recursive: true });
fs.mkdirSync(path.join(ROOT, "assets"), { recursive: true });
for (const old of fs.readdirSync(path.join(ROOT, "assets")).filter(f => /^(seg-\d+|raw)\.mp4$/.test(f))) fs.rmSync(path.join(ROOT, "assets", old));

const steps = [], markers = [], waits = [], typing = [], chrome = [], segments = [];
const now = () => Date.now();
// Owner change 2: `tempo` below 1 shortens every hold (the closer form and the CV form move briskly); the build gives those markers a shorter 1x window too.
let tempo = 1;
const pause = (ms = 1200) => new Promise(r => setTimeout(r, ms * tempo));

let segBaseMs = 0, segWallStart = null, segFrames = [], segSeq = 0, segDevice = null, segCount = 0;
let cdp = null, active = null;
const rel = () => (segWallStart == null ? segBaseMs : segBaseMs + Math.max(0, now() - segWallStart));

const STEP_LABEL = { 1: "Closer setup", 2: "Letter email", 3: "Letter PDF", 4: "Set password", 5: "Home", 6: "Payment", 7: "Proof sent", 8: "Funds received", 9: "You're in", 10: "CV", 11: "Video highlights", 12: "What's next" };
function step(n, role, caption) {
  const t = rel(); const last = steps.at(-1); if (last && last.tEnd == null) last.tEnd = t;
  steps.push({ n, label: STEP_LABEL[n], role, caption, tStart: t, tEnd: null });
  console.error(`step ${n} ${STEP_LABEL[n]} (${segDevice ?? "?"} @ ${(t / 1000).toFixed(1)}s)`);
}
const marker = (kind, label, caption) => markers.push({ t: rel(), kind, label, step: steps.at(-1)?.n ?? 0, ...(caption ? { caption } : {}), ...(tempo < 1 && kind !== "role" ? { brisk: true } : {}) });
const setChrome = (url, title, theme = "dark") => chrome.push({ t: rel(), url, title, theme });
async function wait(label, fn) { const a = rel(); const r = await fn(); waits.push({ label, tStart: a, tEnd: rel() }); return r; }

// ---------- Injected pointers (macOS cursor for desktop, subtle touch indicator for phone) ----------
const ARROW = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M2 1.5 L2 19 L6.6 14.8 L9.6 21.6 L12.6 20.3 L9.7 13.6 L15.8 13.6 Z" fill="#000" stroke="#fff" stroke-width="1" stroke-linejoin="round"/></svg>`;
const HAND = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M9 2.5c-.9 0-1.6.7-1.6 1.6v9.2l-1.6-1.7c-.7-.7-1.8-.7-2.4 0-.6.6-.6 1.5-.1 2.2l4.3 5.7c1 1.4 2.6 2.2 4.3 2.2h3.3c2.8 0 5-2.2 5-5v-5.2c0-.9-.7-1.6-1.6-1.6s-1.6.7-1.6 1.6V9.9c0-.9-.7-1.6-1.6-1.6s-1.6.7-1.6 1.6V9c0-.9-.7-1.6-1.6-1.6s-1.6.7-1.6 1.6V4.1c0-.9-.7-1.6-1.6-1.6z" fill="#fff" stroke="#000" stroke-width="1.1" stroke-linejoin="round"/></svg>`;
const BEAM = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M8.5 3h2.2c.6 0 1 .3 1.3.7.3-.4.7-.7 1.3-.7h2.2M8.5 21h2.2c.6 0 1-.3 1.3-.7.3.4.7.7 1.3.7h2.2M12 4v16M10 12h4" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/><path d="M8.5 3h2.2c.6 0 1 .3 1.3.7.3-.4.7-.7 1.3-.7h2.2M8.5 21h2.2c.6 0 1-.3 1.3-.7.3.4.7.7 1.3.7h2.2M12 4v16M10 12h4" fill="none" stroke="#000" stroke-width="1.2" stroke-linecap="round"/></svg>`;

// Owner change 1: every scroll is smooth. window.__smooth(el|null, y) eases a scroller (the page by default) to y with easeInOutCubic and resolves when it settles.
// Local-only notices (the mail guard's "Not sent (test environment)" and the unset CV Generator address) are hidden: they never show outside a local run.
const PAGE_HELPERS = `(() => { if (window.__smooth) return;
  window.__smooth = (el, y) => new Promise(res => { const s = el || document.scrollingElement; document.documentElement.style.scrollBehavior = 'auto'; if (el) el.style.scrollBehavior = 'auto';
    const y0 = s.scrollTop, y1 = Math.max(0, Math.min(s.scrollHeight - s.clientHeight, y)), d = y1 - y0; if (Math.abs(d) < 2) return res(0);
    const dur = Math.min(1150, Math.max(420, Math.abs(d) * 0.95)), t0 = performance.now(), ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const tick = n => { const k = Math.min(1, (n - t0) / dur); s.scrollTop = y0 + d * ease(k); k < 1 ? requestAnimationFrame(tick) : setTimeout(() => res(d), 60); }; requestAnimationFrame(tick); });
  window.__scroller = el => { for (let a = el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) { const o = getComputedStyle(a).overflowY; if ((o === 'auto' || o === 'scroll') && a.scrollHeight > a.clientHeight + 2) return a; } return null; };
  const hide = () => { for (const a of document.querySelectorAll('.fxp-alert')) if (/^Not sent \\(test environment\\)/.test((a.textContent || '').trim())) a.style.display = 'none';
    for (const e of document.querySelectorAll('.email-alerts')) if (!e.querySelector('.fxp-alert--error')) e.style.display = 'none';
    for (const q of document.querySelectorAll('p')) if (/CV_GENERATOR_URL/.test(q.textContent || '')) q.style.display = 'none'; };
  const watch = () => { hide(); new MutationObserver(hide).observe(document.body, { childList: true, subtree: true }); };
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', watch) : watch(); })();`;

const DESKTOP_CURSOR = PAGE_HELPERS + `(() => { if (window.__cur || window !== window.top) return; window.__cur = 1; const S = { arrow: ${JSON.stringify(ARROW)}, hand: ${JSON.stringify(HAND)}, beam: ${JSON.stringify(BEAM)} }, HOT = { arrow: [2, 1.5], hand: [8.5, 2.5], beam: [12, 12] };
  const add = () => { if (document.getElementById('__c')) return;
  const st = document.createElement('style'); st.textContent = 'nextjs-portal{display:none!important}#__c{position:fixed;z-index:2147483647;pointer-events:none;width:24px;height:24px;left:0;top:0;filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.45)) drop-shadow(0 2px 4px rgba(0,0,0,.25));will-change:transform}.__r{position:fixed;z-index:2147483646;pointer-events:none;width:36px;height:36px;margin:-18px 0 0 -18px;border-radius:50%;background:rgba(201,160,80,.32);border:2px solid rgba(255,255,255,.78);animation:__r .5s ease-out forwards}@keyframes __r{from{transform:scale(.25);opacity:1}to{transform:scale(1.5);opacity:0}}';
  document.head.appendChild(st); const c = document.createElement('div'); c.id = '__c'; document.body.appendChild(c);
  let kind = ''; const set = (k, x, y) => { if (k !== kind) { c.innerHTML = S[k]; kind = k; } c.style.transform = 'translate(' + (x - HOT[k][0]) + 'px,' + (y - HOT[k][1]) + 'px)'; };
  const kindAt = (x, y) => { const el = document.elementFromPoint(x, y); if (!el) return 'arrow'; if (el.closest('input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=submit]):not([type=button]),textarea,[contenteditable=true]')) return 'beam'; if (el.closest('a[href],button,[role=button],[role=tab],[role=option],[role=combobox],label,select,summary,input[type=checkbox],input[type=radio]')) return 'hand'; return 'arrow'; };
  const p = JSON.parse(sessionStorage.getItem('__cp') || 'null') || [innerWidth / 2, innerHeight / 2]; set(kindAt(p[0], p[1]), p[0], p[1]);
  addEventListener('mousemove', e => { set(kindAt(e.clientX, e.clientY), e.clientX, e.clientY); sessionStorage.setItem('__cp', JSON.stringify([e.clientX, e.clientY])); }, true);
  addEventListener('mousedown', e => { const r = document.createElement('div'); r.className = '__r'; r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px'; document.body.appendChild(r); setTimeout(() => r.remove(), 600); }, true); };
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', add) : add(); })()`;

const TOUCH_CURSOR = PAGE_HELPERS + `(() => { if (window.__cur || window !== window.top) return; window.__cur = 1;
  const add = () => { if (document.getElementById('__c')) return;
  const st = document.createElement('style'); st.textContent = 'nextjs-portal{display:none!important}.ds-player-shell__top{padding-top:52px!important}#__c{position:fixed;z-index:2147483647;pointer-events:none;width:28px;height:28px;margin:-14px 0 0 -14px;left:0;top:0;border-radius:50%;background:rgba(201,160,80,.28);border:2px solid rgba(247,244,236,.75);box-shadow:0 2px 8px rgba(0,0,0,.35);will-change:transform}.__r{position:fixed;z-index:2147483646;pointer-events:none;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;background:rgba(201,160,80,.42);border:2px solid rgba(255,255,255,.88);animation:__r .45s ease-out forwards}@keyframes __r{from{transform:scale(.3);opacity:1}to{transform:scale(1.55);opacity:0}}';
  document.head.appendChild(st); const c = document.createElement('div'); c.id = '__c'; document.body.appendChild(c);
  const p = JSON.parse(sessionStorage.getItem('__cp') || 'null') || [innerWidth / 2, innerHeight / 2]; c.style.transform = 'translate(' + p[0] + 'px,' + p[1] + 'px)';
  addEventListener('mousemove', e => { c.style.transform = 'translate(' + e.clientX + 'px,' + e.clientY + 'px)'; sessionStorage.setItem('__cp', JSON.stringify([e.clientX, e.clientY])); }, true);
  addEventListener('mousedown', e => { const r = document.createElement('div'); r.className = '__r'; r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px'; document.body.appendChild(r); setTimeout(() => r.remove(), 550); }, true); };
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', add) : add(); })()`;

// ---------- Browser launch (Playwright Chromium, else system Chrome) ----------
async function launchBrowser() {
  const args = ["--disable-gpu-sandbox", "--font-render-hinting=none"];
  // CHROME_PATH: a Chromium build to use first (for example Helium), launched headless over a pipe (no debugging port).
  if (process.env.CHROME_PATH) return await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true, args });
  try { return await chromium.launch({ headless: true, args }); }
  catch { return await chromium.launch({ channel: "chrome", headless: true, args }); }
}

const browser = await launchBrowser();
const staffCtx = await browser.newContext({ viewport: { width: DESKTOP.w, height: DESKTOP.h }, deviceScaleFactor: DESKTOP.dpr, colorScheme: "dark" });
const playerCtx = await browser.newContext({
  viewport: { width: PHONE.w, height: PHONE.h },
  deviceScaleFactor: PHONE.dpr,
  isMobile: true,
  hasTouch: true,
  colorScheme: "dark",
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
});

async function prep(page, isPhone = false) {
  page.setDefaultTimeout(25000);
  page.on("dialog", d => d.accept());
  const script = isPhone ? TOUCH_CURSOR : DESKTOP_CURSOR;
  await page.addInitScript(script);
  await page.evaluate(script).catch(() => {});
}

const admin = await staffCtx.newPage(); await prep(admin, false);
const player = await playerCtx.newPage(); await prep(player, true);
// Keep iPhone 11 safe area insets active on the player page (44px top notch/status bar, 24px bottom home indicator).
const playerSafeCdp = await playerCtx.newCDPSession(player);
await playerSafeCdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 44, bottom: 24, left: 0, right: 0 } });

async function stopScreencast() {
  if (!cdp) return;
  await cdp.send("Page.stopScreencast").catch(() => {});
  await cdp.detach().catch(() => {});
  cdp = null;
}

async function flushSegment() {
  await stopScreencast();
  if (!segDevice || !segFrames.length) { segWallStart = null; segFrames = []; return; }
  const durMs = Math.max(100, now() - segWallStart);
  const spec = segDevice === "phone" ? PHONE : DESKTOP;
  const physW = spec.w * spec.dpr, physH = spec.h * spec.dpr;
  const idx = ++segCount;
  const segDir = path.join(FRAMES, `seg-${idx}`);
  const relFile = `assets/seg-${idx}.mp4`, outFile = path.join(ROOT, relFile);
  const lines = [];
  for (let i = 0; i < segFrames.length; i++) {
    const t0 = segFrames[i].t;
    const t1 = segFrames[i + 1]?.t ?? (segWallStart + durMs);
    lines.push(`file '${segFrames[i].file}'`, `duration ${Math.max((t1 - t0) / 1000, 0.001).toFixed(3)}`);
  }
  lines.push(`file '${segFrames.at(-1).file}'`);
  const concatFile = path.join(segDir, "concat.txt");
  fs.writeFileSync(concatFile, lines.join("\n"));
  execSync(`ffmpeg -y -loglevel error -f concat -safe 0 -i ${JSON.stringify(concatFile)} -vf "fps=30,scale=${physW}:${physH}:in_range=full:out_range=tv:flags=lanczos,setsar=1,format=yuv420p" -c:v libx264 -profile:v high -crf 16 -preset medium -movflags +faststart ${JSON.stringify(outFile)}`);
  // Immediately delete raw JPEG frames to keep disk space free.
  fs.rmSync(segDir, { recursive: true, force: true });
  segments.push({
    id: idx, device: segDevice, file: relFile,
    logical: { w: spec.w, h: spec.h, dpr: spec.dpr },
    physical: { w: physW, h: physH },
    tStart: segBaseMs, tEnd: segBaseMs + durMs, durationMs: durMs, frames: segFrames.length,
  });
  console.error(`  encoded ${relFile} (${segDevice}, ${physW}x${physH}, ${(durMs / 1000).toFixed(1)}s, ${segFrames.length} frames)`);
  segBaseMs += durMs;
  segWallStart = null;
  segFrames = [];
}

async function focus(page, device = null, chromeInfo = null) {
  const targetDevice = device ?? (page === player ? "phone" : "desktop");
  const switchingDevice = segDevice !== null && segDevice !== targetDevice;
  if (switchingDevice) await flushSegment();
  if (active === page && !switchingDevice) {
    if (chromeInfo) setChrome(chromeInfo.url, chromeInfo.title, chromeInfo.theme);
    return;
  }
  await stopScreencast();
  await page.bringToFront();
  active = page;
  const isPhone = targetDevice === "phone";
  await page.evaluate(isPhone ? TOUCH_CURSOR : DESKTOP_CURSOR).catch(() => {});
  const pageCtx = page.context();
  const spec = isPhone ? PHONE : DESKTOP;
  const segDir = path.join(FRAMES, `seg-${segCount + 1}`);
  fs.mkdirSync(segDir, { recursive: true });
  if (segWallStart == null) { segWallStart = now(); segDevice = targetDevice; segSeq = 0; segFrames = []; }
  if (chromeInfo) setChrome(chromeInfo.url, chromeInfo.title, chromeInfo.theme);
  cdp = await pageCtx.newCDPSession(page);
  cdp.on("Page.screencastFrame", f => {
    const n = String(++segSeq).padStart(6, "0");
    const file = path.join(segDir, `${n}.jpg`);
    fs.writeFileSync(file, Buffer.from(f.data, "base64"));
    const t = now();
    if (!segFrames.length && segWallStart != null) segWallStart = Math.min(segWallStart, t);
    segFrames.push({ file, t });
    cdp?.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: spec.w * spec.dpr, maxHeight: spec.h * spec.dpr, everyNthFrame: 1 });
  // Ensure at least one frame arrives immediately (CDP screencast fires on compositor frames).
  await page.evaluate(() => { document.body.style.outline = "0px solid transparent"; }).catch(() => {});
  await pause(400);
}

// Owner change 1: no jump cuts. `reveal` eases the element's own scroll box, then the page, so the element sits in the comfortable band of the screen
// (clear of the phone's top bar and floating tab island); it does nothing when the element is already there.
async function reveal(p, loc) {
  await p.evaluate(PAGE_HELPERS).catch(() => {});
  const band = p === player ? [118, 160] : [72, 64];
  await loc.evaluate(async (el, [top, bottom]) => {
    const box = window.__scroller(el);
    if (box) { const r = el.getBoundingClientRect(), b = box.getBoundingClientRect(); if (r.top < b.top + 8 || r.bottom > b.bottom - 8) await window.__smooth(box, box.scrollTop + (r.top + r.height / 2) - (b.top + b.height / 2)); }
    const r = el.getBoundingClientRect(), room = innerHeight - top - bottom;
    if (r.top < top || r.bottom > innerHeight - bottom) await window.__smooth(null, scrollY + (r.height > room ? r.top - top : r.top + r.height / 2 - (top + room / 2)));
  }, band);
}
async function moveTo(p, loc, label) {
  await reveal(p, loc);
  const b = await loc.boundingBox();
  if (!b) throw new Error(`no box: ${label}`);
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 18 });
  if (label) marker("hover", label);
  await pause(220);
}
async function hover(p, loc, label, ms = 900) { await moveTo(p, loc, label); await pause(ms); }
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
  const target = lab && await lab.count() ? lab.first() : input;
  await moveTo(p, target);
  marker("click", label);
  await p.mouse.down(); await p.mouse.up();
  if (!(await input.isChecked())) await input.check({ force: true });
  await pause(400);
}
async function pick(p, trigger, option, label) {
  await click(p, trigger, label); await pause(350);
  await click(p, p.getByRole("option", { name: option, exact: true }), option);
}
async function settle(p, quiet = 1800, max = 25000) {
  let last = now();
  const on = f => { if (f === p.mainFrame()) last = now(); };
  p.on("framenavigated", on);
  const s = now();
  await pause(400);
  while (now() - last < quiet && now() - s < max) await pause(200);
  p.off("framenavigated", on);
  await p.waitForLoadState("load").catch(() => {});
  await p.evaluate(p === player ? TOUCH_CURSOR : DESKTOP_CURSOR).catch(() => {});
}
const wheel = async (p, dy) => { await p.evaluate(PAGE_HELPERS).catch(() => {}); await p.evaluate(dy => window.__smooth(null, scrollY + dy), dy); await pause(450); };
const toTop = async p => { await p.evaluate(PAGE_HELPERS).catch(() => {}); await p.evaluate(() => window.__smooth(null, 0)); await pause(250); };
async function signOut(p) { await p.evaluate(() => fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => {})).catch(() => {}); }
async function login(p, email, password, attempt = 1) {
  await signOut(p);
  await p.goto(`${B}/login`);
  await p.waitForLoadState("networkidle");
  await settle(p, 1000);
  await type(p, p.locator("input[name=email]"), email, "Email");
  await type(p, p.locator("input[name=password]"), password, "Password");
  await click(p, p.getByRole("button", { name: "Sign in", exact: true }), "Sign in");
  try {
    await wait("sign in", async () => {
      await p.waitForURL(u => !u.pathname.startsWith("/login"), { timeout: 25000 });
      await p.waitForLoadState("networkidle");
    });
  } catch (e) {
    if (attempt > 1) throw e;
    await login(p, email, password, 2);
  }
}
// Signs in through the auth API without recording (no typing on screen): staff sessions start off camera.
async function quietLogin(p, email, password) {
  await signOut(p);
  await p.goto(`${B}/login`); await p.waitForLoadState("networkidle");
  const status = await p.evaluate(async ([email, password]) => (await fetch("/api/auth/sign-in/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) })).status, [email, password]);
  if (status !== 200) throw new Error(`sign in answered ${status}`);
}
const sql = q => {
  for (let i = 0; ; i++) {
    try {
      const out = execFileSync("node_modules/.bin/wrangler", ["d1", "execute", "portal-db-local", "--local", "--json", "--command", q], { cwd: PORTAL, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      return JSON.parse(out.slice(out.indexOf("[")))[0].results;
    } catch (e) {
      if (i >= 4) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 600);
    }
  }
};

// Emails in an inbox frame (served from MAIL_DIR), opened in the desktop Email tab.
const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const FRAME = (m, body, attach) => `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#eef0f4;font:14px Inter,system-ui,sans-serif;color:#17191c}.bar{display:flex;align-items:center;gap:10px;padding:14px 24px;background:#fff;border-bottom:1px solid #d8dfeb;font-weight:650}.bar span{color:#667085;font-weight:500}.wrap{max-width:860px;margin:20px auto;background:#fff;border:1px solid #d8dfeb;border-radius:14px;overflow:hidden;box-shadow:0 8px 28px rgba(15,23,42,.06)}.head{padding:16px 24px;border-bottom:1px solid #eef0f4}.subj{font-size:19px;font-weight:700;margin:0 0 8px}.row{color:#667085;margin:2px 0}.row b{color:#17191c;font-weight:600}.chip{display:inline-flex;gap:6px;margin-top:8px;padding:5px 10px;border:1px solid #d8dfeb;border-radius:999px;font-weight:600;font-size:13px}iframe{display:block;width:100%;height:1400px;border:0}img{display:block;width:100%;background:#fff}</style></head><body><div class="bar">Inbox <span>· ${esc(m.to)}</span></div><div class="wrap"><div class="head"><p class="subj">${esc(m.subject)}</p><p class="row">From <b>FUTXPERFORM</b></p><p class="row">To <b>${esc(m.to)}</b></p>${attach ? `<span class="chip">PDF · ${esc(attach)}</span>` : ""}</div>${body}</div></body></html>`;
let mailTab = null, mails = null;
async function showPage(file, label, scroll = 460, chromeInfo = { url: "mail.example.test/inbox", title: "Inbox · FUTXPERFORM" }) {
  if (!mailTab) { mailTab = await staffCtx.newPage(); await prep(mailTab, false); }
  await mailTab.goto(`${MAILB}/${file}`);
  await mailTab.waitForLoadState("load");
  await focus(mailTab, "desktop", chromeInfo);
  marker("hover", label);
  await pause(2800);
  await wheel(mailTab, scroll);
  await pause(1600);
}
async function showMail(key, attach, chromeInfo = { url: "mail.example.test/inbox", title: "Inbox · FUTXPERFORM" }) {
  const m = mails[key];
  fs.writeFileSync(`${MAIL_DIR}/${key}-body.html`, m.html);
  fs.writeFileSync(`${MAIL_DIR}/${key}.html`, FRAME(m, `<iframe src="${key}-body.html"></iframe>`, attach));
  await showPage(`${key}.html`, m.subject, 420, chromeInfo);
}

const fails = []; let id = "";
async function run(name, fn) {
  try { await fn(); }
  catch (e) {
    fails.push(`${name}: ${e.message.split("\n")[0]}`);
    console.error(`FAIL in ${name}:`, e);
    await active?.screenshot({ path: `/tmp/demo/fail-${name}.png` }).catch(() => {});
    throw e;
  }
}

sql("DELETE FROM auth_rate_limits");
// The lead the closer searches for: one row in the search engine's LOCAL copy (the GHL stub serves the same contact, see README Phase A).
execFileSync(path.join(ENGINE, "node_modules/.bin/wrangler"), ["d1", "execute", "portal-search-engine-db", "--local", "--command",
  `INSERT OR REPLACE INTO search_contact (id, first_name, last_name, email, first_name_lc, last_name_lc, email_lc, run_id) VALUES ('${P.contactId}', '${FIRST}', '${LAST}', '${EMAIL}', '${FIRST.toLowerCase()}', '${LAST.toLowerCase()}', '${EMAIL}', 'demo')`],
  { cwd: ENGINE, stdio: "ignore" });

// Custom selects: the trigger button next to select[name], then the option. `typeIt` filters long lists (countries) by typing.
async function choose(p, name, option, label, typeIt = false) {
  const sid = await p.locator(`select[name="${name}"]`).getAttribute("id");
  await click(p, p.locator(`[id="${sid}-trigger"]`), label); await pause(300);
  if (typeIt) { await p.keyboard.type(option, { delay: 40 }); await pause(300); }
  await click(p, p.getByRole("option", { name: option, exact: true }).first(), option);
}
async function pickMulti(p, fieldLabel, options, label) {
  const btn = p.locator(".fxp-selection").filter({ has: p.locator(".fxp-selection__label", { hasText: fieldLabel }) }).locator(".fxp-selection__trigger").first();
  await click(p, btn, label); await pause(300);
  const menuId = await btn.getAttribute("aria-controls");
  const menu = p.locator(`[id="${menuId}"]`);
  for (const opt of options) {
    const row = menu.locator("label").filter({ hasText: opt }).first();
    if (!(await row.locator("input[type=checkbox]").isChecked())) await click(p, row, opt);
  }
  await p.keyboard.press("Escape"); await pause(250);
}
// The design system's date picker: open it, pick the year and month from its menus, then the day.
async function pickDate(p, trigger, ymd, label) {
  const [y, m, d] = ymd.split("-").map(Number);
  await click(p, trigger, label); await pause(400);
  await p.locator("[role=dialog] select.rdp-years_dropdown").selectOption(String(y)); await pause(250);
  await p.locator("[role=dialog] select.rdp-months_dropdown").selectOption(String(m - 1)); await pause(250);
  await click(p, p.locator("[role=dialog] [role=gridcell]:not([data-outside]) button").filter({ hasText: new RegExp(`^${d}$`) }).first(), "Birth day");
}
// The closer form's sections can start collapsed: open one by its header before filling it.
async function openSection(p, title, label = title) {
  const head = p.locator('[aria-expanded="false"]').filter({ hasText: new RegExp(`^\\s*${title}`) }).first();
  if (await head.count()) { await click(p, head, label); await pause(500); }
}
const radio = (p, name, value, label) => click(p, p.locator(`input[name=${name}][value="${value}"]`).locator("xpath=.."), label);

try {
  await run("setup", async () => {
    const p = admin;
    await quietLogin(p, CLOSER, PASS);
    await p.goto(`${B}/onboarding`); await p.waitForLoadState("networkidle");
    await focus(p, "desktop", { url: "portal-staging.futxperform1.workers.dev/onboarding", title: "Onboard player · FUTXPERFORM" });
    await p.evaluate(DESKTOP_CURSOR).catch(() => {});
    setChrome("portal-staging.futxperform1.workers.dev/onboarding", "Onboard player · FUTXPERFORM");
    step(1, "Closer", "Register the player on the call: Pay in full, €2,500.00");
    await hover(p, p.locator("h1").first(), "Onboard player", 900);
    tempo = 0.4;
    await type(p, p.locator("input[name=leadSearch]"), FIRST, "Find the lead");
    const lead = p.getByRole("option").filter({ hasText: EMAIL }).first();
    await lead.waitFor(); await pause(700);
    await click(p, lead, "Lead prefill");
    await wait("prefill", () => p.waitForFunction(e => document.querySelector("input[name=playerEmail]")?.value === e, EMAIL));
    await hover(p, p.locator("input[name=playerEmail]"), "Prefilled email", 700);
    await type(p, p.locator("input[name=whatsapp_national]"), PHONE_NUM, "WhatsApp");
    await choose(p, "country", "United States", "Country", true);
    // The closer form needs the date of birth when the lead has none: the calendar's year and month menus, then the day.
    if (!(await p.locator("input[name=dateOfBirth]").inputValue())) {
      await pickDate(p, p.locator("button.ds-date-picker").filter({ hasText: "Full date of birth" }).first(), P.dob, "Date of birth");
    }
    await choose(p, "package", "Two Window", "Program");
    await choose(p, "priceRowId", "€2,500 in full, or €1,600 + €1,000", "Price Book price");
    await hover(p, p.getByText("Price list: Main").first(), "Price list", 600);
    await hover(p, p.locator(`[id="${await p.locator("select[name=paymentOption]").getAttribute("id")}-trigger"]`), "Pay in full", 600);
    await choose(p, "currency", "EUR", "Currency");
    await radio(p, "expiryPreset", "7d", "Offer expiry");
    await hover(p, p.getByText(/^Ends /).first(), "Offer ends", 700);
    await radio(p, "euHome", "no", "VAT question");
    await hover(p, p.getByText("Player is paying").first(), "Payer", 600);
    // Pathway section (issue #223): verbal commitment and the two windows replace the free-text Windows field.
    await openSection(p, "Pathway");
    await radio(p, "commitment", "committed_two", "Commitment");
    await choose(p, "window1", "Summer 2027", "Window 1");
    await choose(p, "window1Level", "Semi pro", "Window 1 level");
    await p.waitForFunction(() => document.querySelector("select[name=window1Why]")?.options.length > 1);
    await click(p, p.locator(`[id="${await p.locator("select[name=window1Why]").getAttribute("id")}-trigger"]`), "Why window 1"); await pause(300);
    await click(p, p.getByRole("option").nth(0), "Window 1 line");
    await choose(p, "window2Months", "6 months later", "Window 2 timing");
    await choose(p, "window2Level", "Low pro", "Window 2 level");
    await p.waitForFunction(() => !document.querySelector("select[name=window2Why]")?.disabled && document.querySelector("select[name=window2Why]")?.options.length > 1);
    await click(p, p.locator(`[id="${await p.locator("select[name=window2Why]").getAttribute("id")}-trigger"]`), "Why window 2"); await pause(300);
    await click(p, p.getByRole("option").nth(0), "Window 2 line");
    await openSection(p, "Acceptance Letter");
    await hover(p, p.locator("button").filter({ hasText: /\d{4}$/ }).filter({ hasText: /[A-Z][a-z]+ \d{1,2}, \d{4}/ }).first(), "Strategy call date", 500).catch(() => {});
    await choose(p, "playingLevel", "College or academy", "Letter fields");
    await type(p, p.locator("input[name=playingLevelDetail]"), P.levelDetail, "Level detail");
    await choose(p, "goalMove", P.goalMove, "The move");
    await pickMulti(p, "What it's for", P.goalPurposes, "What it's for");
    for (const reg of P.targetRegions) await tick(p, p.locator(`input[name=targetRegions][value="${reg}"]`), `Region: ${reg}`);
    for (const [i, st] of P.struggles.entries()) await tick(p, p.locator(`input[name=struggles][value="${st}"]`), i ? `Struggle: ${st}` : "Struggles");
    await wait("letter opening", () => p.waitForFunction(() => (document.querySelector("textarea[name=letterOpening]")?.value || "").length > 40));
    await hover(p, p.locator("textarea[name=letterOpening]"), "Letter opening", 800);
    await choose(p, "route", "North America to Europe", "Route");
    await choose(p, "targetCountry", "Germany", "Target country", true);
    const storyId = await p.locator("select[name=caseStudy]").getAttribute("id");
    const story = p.locator(`[id="${storyId}-trigger"]`);
    await wait("case studies", () => p.waitForFunction(id => !document.getElementById(`${id}-trigger`)?.disabled, storyId));
    if (!/^No case study/.test((await story.innerText()).trim())) await choose(p, "caseStudy", "No case study", "Case study");
    await tick(p, p.locator("input[name=routeConfirmed]"), "Route confirmed");
    await hover(p, p.locator("textarea[name=pathway]"), "Why this pathway", 700);
    await tick(p, p.locator("input[name=consent]"), "Consent");
    await click(p, p.getByRole("button", { name: "Save registration" }), "Save registration");
    await wait("save", async () => {
      await p.waitForURL(u => /^\/closers\/.+/.test(u.pathname), { timeout: 30000 });
      await p.waitForLoadState("networkidle");
      id = new URL(p.url()).pathname.split("/").pop();
      for (let i = 0; i < 40; i++) {
        const r = sql(`SELECT s.id FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.id = '${id}' AND p.invite_link IS NOT NULL AND p.letter_snapshot_json IS NOT NULL`);
        if (r[0]) break;
        await pause(1000);
      }
    });
    if (!id) throw new Error("no submission with invite link and letter snapshot");
    tempo = 1;
    await p.evaluate(DESKTOP_CURSOR).catch(() => {});
    setChrome("portal-staging.futxperform1.workers.dev/closers/…", "Player · FUTXPERFORM");
    await hover(p, p.getByText("Awaiting payment").first(), "Saved", 1600);
    await hover(p, p.getByText("Registration summary").first(), "Registration summary", 1200);
  });

  await run("letter", async () => {
    const plan = sql(`SELECT reference FROM payment_plans WHERE submission_id = '${id}'`)[0];
    fs.mkdirSync(MAIL_DIR, { recursive: true });
    execSync(`pnpm exec tsx scripts/.demo-mails.tmp.ts ${JSON.stringify(id)} ${JSON.stringify(NAME)} ${JSON.stringify(EMAIL)} ${JSON.stringify(B)}`, { cwd: PORTAL, stdio: "inherit" });
    try { execFileSync("pdftoppm", ["-png", "-r", "160", "-f", "1", "-l", "1", "-singlefile", `${MAIL_DIR}/letter.pdf`, `${MAIL_DIR}/letter`], { stdio: "ignore" }); }
    catch { execSync(`sips -s format png ${MAIL_DIR}/letter.pdf --out ${MAIL_DIR}/letter.png`, { stdio: "ignore" }); }
    mails = JSON.parse(fs.readFileSync(`${MAIL_DIR}/mails.json`, "utf8"));
    step(2, "Email", "One email: the Acceptance Letter and the login");
    await showMail("letter", "FUTXPERFORM-Acceptance-Letter.pdf", { url: "mail.example.test/inbox", title: "Inbox · Acceptance Letter" });
    step(3, "Email", `Acceptance Letter PDF on the letterhead · ${plan.reference}`);
    fs.writeFileSync(`${MAIL_DIR}/pdf.html`, FRAME({ subject: "FUTXPERFORM-Acceptance-Letter.pdf", to: EMAIL }, `<img alt="Acceptance Letter" src="letter.png">`, "PDF"));
    await showPage("pdf.html", "Acceptance Letter PDF", 340, { url: "mail.example.test/FUTXPERFORM-Acceptance-Letter.pdf", title: "Acceptance Letter PDF" });
    await pause(1200);
    await wheel(mailTab, 500);
    marker("hover", "Letter amounts");
    await pause(5200);
  });

  await run("password", async () => {
    const p = player;
    const link = sql(`SELECT invite_link FROM payment_plans WHERE submission_id = '${id}'`)[0].invite_link.replace(/^https?:\/\/[^/]+/, B);
    await signOut(p);
    await focus(p, "phone");
    step(4, "Player", "Set a password from the email's button");
    await wait("open link", async () => { await p.goto(link); await p.waitForLoadState("networkidle"); });
    await p.evaluate(TOUCH_CURSOR).catch(() => {});
    await hover(p, p.getByRole("heading", { name: new RegExp(`^${FIRST}, welcome`) }).first(), "First-name welcome", 1500);
    await type(p, p.locator("input[name=password]"), PLAYER_PASS, "Password");
    await type(p, p.locator("input[name=confirmPassword]"), PLAYER_PASS, "Confirm password");
    await click(p, p.getByRole("button", { name: /Set password/ }), "Set password");
    await wait("set password", async () => {
      await p.waitForURL(u => !u.pathname.startsWith("/accept-invite"), { timeout: 30000 });
      await p.waitForLoadState("networkidle");
    });
    if (p.url().includes("/login")) await login(p, EMAIL, PLAYER_PASS);
    await wait("portal", () => settle(p, 1200));
  });

  await run("home", async () => {
    const p = player;
    if (!p.url().includes("/player/home")) await wait("home", async () => { await p.goto(`${B}/player/home`); await settle(p, 1200); });
    step(5, "Player", "Unpaid Home: contacts bar, spot held, welcome video, regional window and CV draft");
    await pause(900);
    await hover(p, p.locator(".ds-contacts-card .ds-progress-disclosure__toggle").first(), "Contacts", 1100);
    for (const [h, label] of [["Spot held", "Spot held"], ["A message from Jay", "Welcome block"], ["What is waiting for you", "What is waiting"], ["Transfer window", "Transfer window"], ["Your CV draft", "CV draft"]]) {
      await hover(p, p.getByRole("heading", { name: h, exact: true }).first(), label, label === "CV draft" ? 1600 : 1100).catch(() => {});
    }
    await toTop(p);
    await click(p, p.getByRole("link", { name: "Secure my spot" }).or(p.getByRole("button", { name: "Secure my spot" })).first(), "Complete your payment");
    await wait("payment", async () => { await p.locator(".pay-wizard").first().waitFor({ timeout: 30000 }); await settle(p, 800); });
  });

  // Issue #285: with Zoho invoicing off (the default) the compulsory screen reads "Your invoice details".
  const INVOICE_TITLE = /^(Generate your Confirmed Payment Invoice|Your invoice details)$/;
  const cur = p => p.locator(".pay-wizard__step:not([hidden])"), cont = p => p.locator(".pay-wizard__step:not([hidden]), .pay-wizard__nav").getByRole("button", { name: "Continue" }).first();
  await run("wizard", async () => {
    const p = player;
    step(6, "Player", "Payment: plan, bank details with copy buttons, proof, review");
    await hover(p, cur(p).getByText("€2,500.00").first(), "Price", 1300);
    await hover(p, cur(p).getByText("In full").first(), "Plan rows", 900);
    await hover(p, cur(p).getByText("Bank transfer").first(), "How you pay", 700);
    await click(p, cont(p), "Continue"); await pause(800);
    await hover(p, cur(p).locator(".ds-bank__reference").first(), "Payment reference", 1100);
    await click(p, cur(p).locator(".ds-bank__reference .ds-copy").first(), "Copy reference"); await pause(700);
    await click(p, cur(p).locator(".ds-bank__send .ds-copy").first(), "Copy amount"); await pause(600);
    for (const row of (await cur(p).locator(".ds-bank__row").all()).slice(0, 4)) await hover(p, row, "Bank row", 650);
    await hover(p, cur(p).getByText(/Drag your proof here/).first(), "Upload proof", 700);
    await p.locator(".pay-wizard__step:not([hidden]) input[name=proof]").setInputFiles(path.join(ROOT, "capture/proof.png")); await pause(1000);
    await hover(p, cur(p).getByText("proof.png").first(), "proof.png", 800).catch(() => {});
    await click(p, p.locator(".pay-wizard__nav").getByRole("button", { name: "Continue" }), "Continue"); await pause(800);
    const rv = p.locator(".pay-review");
    for (const sec of await rv.locator(".pay-review__section").all()) await hover(p, sec, "Review row", 650);
    await hover(p, rv.locator(".pay-review__total"), "You send", 900);
    await tick(p, p.locator("input[name=sentTick]"), "I sent and agree"); await pause(900);
    await click(p, p.getByRole("button", { name: "Send proof" }), "Send proof");
    await wait("send proof", async () => { await p.getByRole("heading", { name: INVOICE_TITLE }).first().waitFor({ timeout: 30000 }); await settle(p, 800); });
  });

  await run("invoice", async () => {
    const p = player;
    step(7, "Player", "Proof sent: the invoice details, then we're verifying");
    await hover(p, p.getByRole("heading", { name: INVOICE_TITLE }).first(), "Invoice screen", 1800);
    await type(p, p.locator("input[name=street]"), "100 Test Street", "Street");
    await type(p, p.locator("input[name=city]"), "Springfield", "City");
    await type(p, p.locator("input[name=postcode]"), "20001", "Postcode");
    await hover(p, p.locator("input[name=email]"), "Invoice email", 700);
    await tick(p, p.locator("input[name=confirm]"), "Confirm invoice details");
    await click(p, p.getByRole("button", { name: /^(Generate my invoice|Save my invoice details)$/ }), "Generate my invoice");
    await wait("invoice saved", async () => { await p.getByText("Payment sent, we're verifying").first().waitFor({ timeout: 30000 }); await settle(p, 800); });
    await toTop(p);
    await hover(p, p.getByText("Payment sent, we're verifying").first(), "We're verifying", 1500);
    await hover(p, p.getByText("Reference", { exact: true }).first(), "Receipt", 1200).catch(() => {});
  });

  await run("funds", async () => {
    const p = admin;
    await quietLogin(p, ADMIN, PASS);
    await p.goto(`${B}/approvals/${encodeURIComponent(id)}`); await p.waitForLoadState("networkidle");
    await focus(p, "desktop", { url: "portal-staging.futxperform1.workers.dev/approvals/…", title: "Approvals · FUTXPERFORM" });
    await p.evaluate(DESKTOP_CURSOR).catch(() => {});
    step(8, "Admin", "Check the proof, record €2,500.00, tick Funds received");
    await hover(p, p.getByRole("heading", { name: "Payment plan" }).first(), "Payment plan", 1100);
    await hover(p, p.getByRole("heading", { name: "Goal and struggles" }).first(), "Goal and struggles", 1000).catch(() => {});
    await click(p, p.getByRole("button", { name: "Proof checked" }), "Proof checked");
    await p.getByText("Proof checked.").first().waitFor(); await pause(900);
    const f = p.locator('form[aria-label="Record payment"]');
    await type(p, f.locator("input[name=amount]"), "2500", "Amount");
    await click(p, f.getByText("Pick a date").first(), "Date");
    await click(p, p.locator('[data-today] button, .rdp-today button, button[aria-label^="Today"]').first(), "Today");
    await click(p, f.getByRole("button", { name: "Record payment" }), "Record payment");
    await p.getByText("Payment recorded.").first().waitFor(); await pause(900);
    await click(p, p.getByRole("button", { name: "Funds received" }), "Funds received");
    await p.getByText(/Funds received\. The player is in\./).first().waitFor({ timeout: 30000 }); await pause(1200);
    await hover(p, p.getByRole("heading", { name: "Invoices" }), "Invoices", 1100);
    await hover(p, p.getByRole("heading", { name: "Evidence log" }), "Evidence log", 1100);
  });

  await run("youre", async () => {
    step(9, "Email", "You're in: the email, then the portal");
    await showMail("youre", undefined, { url: "mail.example.test/inbox", title: "Inbox · You're in" });
    const p = player;
    await focus(p, "phone");
    marker("role", "Player", "You're in, with the contacts card");
    await wait("step 1", async () => { await p.goto(`${B}/player/home?step=onboarding`); await settle(p, 1000); await p.getByText(`You're in, ${FIRST}`).first().waitFor(); });
    await hover(p, p.getByText(`You're in, ${FIRST}`).first(), "You're in screen", 1700);
    await hover(p, p.getByRole("heading", { name: "Your next 2 business days" }), "Next 2 business days", 1500);
    await hover(p, p.getByText("Next: your CV and highlight video").first(), "Fully paid", 1200).catch(() => {});
    await toTop(p);
    await click(p, p.locator(".ds-contacts-card .ds-progress-disclosure__toggle").first(), "Contacts card");
    await pause(450);
    // Issue #364: after funds are confirmed the card holds one line (questions go to the onboarding email), no contact rows.
    await hover(p, p.locator(".ds-contacts-card").getByText(/Questions or problems/).first(), "Contacts message", 1600);
    await toTop(p);
  });

  const setup = p => p.locator('[aria-label="Setup steps"]');
  await run("cv", async () => {
    const p = player; await focus(p, "phone");
    step(10, "Player", "Confirm details and the rules, then the FXP CV form");
    // Continue walks the open steps in order (Welcome video, then Confirm your details).
    for (let k = 0; k < 4 && !p.url().includes("step=details"); k++) {
      const from = p.url();
      await click(p, p.getByRole("button", { name: "Continue" }).first(), "Continue");
      await wait("next step", async () => { await p.waitForURL(u => u.href !== from, { timeout: 15000 }); await settle(p, 700); });
      if (p.url().includes("step=welcome") || await p.getByText("Your welcome video from the").count()) await hover(p, p.getByText("Welcome video").first(), "Welcome video", 900).catch(() => {});
    }
    await hover(p, p.getByText("WhatsApp", { exact: true }).first(), "Details", 900).catch(() => {});
    await click(p, p.getByRole("button", { name: "My details are correct" }), "My details are correct");
    await wait("details saved", () => p.getByRole("button", { name: "Continue" }).first().waitFor());
    { const from = p.url(); await click(p, p.getByRole("button", { name: "Continue" }).first(), "Continue"); await wait("next step", () => p.waitForURL(u => u.href !== from)); }
    // The rules step shows only when the portal still has it; on main the CV step follows the details.
    if (p.url().includes("step=rules")) {
      await settle(p, 800);
      tempo = 0.5;
      for (const box of await p.locator("input[name^=rule-]").all()) await tick(p, box, "Rule");
      await click(p, p.getByRole("button", { name: "I accept the rules" }), "Accept the rules");
      await wait("rules saved", () => p.getByRole("button", { name: "Continue" }).first().waitFor());
      await click(p, p.getByRole("button", { name: "Continue" }).first(), "Continue");
    }
    await wait("cv step", async () => { await p.waitForURL(u => u.search.includes("step=cv")); await p.locator("input[name=name]").or(p.getByRole("button", { name: /^Start blank/ })).first().waitFor(); await settle(p, 800); });
    tempo = 1;
    await hover(p, p.getByText(/Fill in your details on the FUTXPERFORM CV/).first(), "CV form", 1400).catch(() => hover(p, p.locator("input[name=name]"), "CV form", 1400));
    // Issue #235: the CV step first offers "Upload my CV" or "Start blank"; the demo fills in the form (no uploads).
    const blank = p.getByRole("button", { name: /^Start blank/ });
    if (await blank.count()) { await click(p, blank.first(), "Start blank"); await wait("cv form", () => p.locator("input[name=name]").waitFor()); await pause(600); }
    tempo = 0.5;
    await pickMulti(p, "Position", ["Striker (ST)"], "Position"); // issue #277: positions come from a list
    await hover(p, p.getByText(/Drag your image here/).first(), "Photo", 500);
    await p.locator("input[name=cv-photo]").setInputFiles(SAMPLES.photos[0]);
    await wait("photo", () => p.getByRole("button", { name: /Remove photo/ }).first().waitFor({ timeout: 30000 }));
    if (!(await p.locator('[name="personal.dob"]').inputValue())) await pickDate(p, p.locator('[name="personal.dob"]').locator("xpath=preceding-sibling::button[1]"), P.dob, "Date of birth");
    await type(p, p.locator('[name="personal.pob"]'), P.birthPlace, "Place of birth");
    { // Issue #277: passports are a searchable country list.
      const btn = p.locator(".fxp-selection").filter({ has: p.locator(".fxp-selection__label", { hasText: "Passports" }) }).locator(".fxp-selection__trigger").first();
      await click(p, btn, "Passport"); await pause(300);
      await p.keyboard.type("United States", { delay: 30 }); await pause(300);
      await click(p, p.locator(`[id="${await btn.getAttribute("aria-controls")}"]`).locator("label").filter({ hasText: /^United States$/ }).first(), "United States");
      await p.keyboard.press("Escape"); await pause(250);
    }
    await type(p, p.locator('[name="personal.height"]'), P.height, "Height");
    await choose(p, "personal.foot", "Right", "Preferred foot");
    await type(p, p.locator('[name="clubs.0.name"]'), P.club, "Club");
    await type(p, p.locator('[name="clubs.0.country"]'), "USA, USL League Two", "Division");
    await type(p, p.locator('[name="clubs.0.years"]'), "2022 to 2025", "Years");
    await type(p, p.locator('[name="languages.0.name"]'), "English", "Language");
    await choose(p, "languages.0.level", "Native", "Language level");
    await type(p, p.locator("textarea[name=aboutMe]"), P.aboutMe, "About me");
    tempo = 1;
    await click(p, p.getByRole("button", { name: "Send to team" }), "Send to team");
    await wait("cv sent", async () => { await p.getByText(/has been generated/).first().waitFor({ timeout: 60000 }); await settle(p, 800); });
    await hover(p, p.getByText(/has been generated/).first(), "CV generated", 1600);
    await hover(p, p.getByRole("button", { name: /Preview my CV/ }).first(), "Preview my CV", 1000).catch(() => {});

    const a = admin;
    await focus(a, "desktop", { url: "portal-staging.futxperform1.workers.dev/cv-review", title: "CV Review · FUTXPERFORM" });
    marker("role", "Admin", "CV Review: open the generated CV, then approve");
    await wait("cv review", async () => { await a.goto(`${B}/cv-review`); await a.waitForLoadState("networkidle"); });
    await a.evaluate(DESKTOP_CURSOR).catch(() => {}); await pause(700);
    const row = a.getByRole("link", { name: NAME, exact: true }).first();
    await hover(a, row, "Queue: Needs an admin", 1300);
    await click(a, row, "Open the player's CV");
    await wait("cv detail", async () => { await a.waitForURL(u => /\/cv-review\/.+/.test(u.pathname)); await a.getByRole("heading", { name: "Next step" }).waitFor(); await a.waitForLoadState("networkidle"); });
    setChrome("portal-staging.futxperform1.workers.dev/cv-review/…", `CV Review · ${NAME}`);
    await a.evaluate(DESKTOP_CURSOR).catch(() => {}); await pause(700);
    await hover(a, a.getByText(/Approve unlocks once/).first(), "Approve unlocks after the PDF", 1100).catch(() => {});
    await click(a, a.getByRole("link", { name: "Open PDF" }).or(a.getByRole("button", { name: "Open PDF" })).first(), "Open PDF");
    await wait("pdf", async () => { await a.getByRole("dialog").getByText(/Page 1 of/).first().waitFor({ timeout: 60000 }); await pause(500); });
    marker("hover", "CV PDF"); await pause(3000);
    await a.keyboard.press("Escape"); await pause(700);
    await click(a, a.getByRole("button", { name: "Approve", exact: true }).first(), "Approve"); await pause(600);
    await click(a, a.getByRole("dialog").getByRole("button", { name: "Approve", exact: true }), "Confirm approve");
    await wait("approve", async () => { await a.getByText(/^Approved\./).first().waitFor({ timeout: 30000 }); });
    await hover(a, a.getByText(/^Approved\./).first(), "Approved", 1300);
    await hover(a, a.getByRole("heading", { name: "History", exact: true }).first(), "History", 1100);

    await focus(p, "phone");
    marker("role", "Player", "CV approved");
    await wait("cv approved", async () => { await p.goto(`${B}/player/home?step=cv`); await settle(p, 1000); await p.getByRole("button", { name: /Open CV/ }).or(p.getByRole("link", { name: /Open CV/ })).first().waitFor(); });
    await hover(p, p.getByRole("button", { name: /Open CV/ }).or(p.getByRole("link", { name: /Open CV/ })).first(), "CV approved", 2000);
  });

  await run("video", async () => {
    const p = player; await focus(p, "phone");
    step(11, "Player", "Video highlights: photos, How to film your clips, a clip, the details");
    await click(p, p.getByRole("button", { name: "Continue" }).first(), "Continue");
    const part = () => p.locator(".footage-wizard__part:not([hidden])"), next = label => p.locator(".footage-form__send").getByRole("button", { name: label });
    const quiet = async label => wait(label, async () => { await p.waitForFunction(() => !document.querySelector(".footage-wizard__part:not([hidden]) .ds-file-slot__bar")); await pause(400); });
    await wait("footage step", async () => { await p.waitForURL(u => u.search.includes("step=video")); await p.locator(".footage-wizard").waitFor(); await settle(p, 1000); });
    await hover(p, p.getByText("Before you start").first(), "Before you start", 1300);
    for (const [i, file] of SAMPLES.photos.entries()) {
      // The CV photo may already fill photo 1: add photos only while an empty slot is left.
      if (!(await part().locator(".ds-file-slot:not(.ds-file-slot--filled)").count())) break;
      const slot = part().locator(".ds-file-slot:not(.ds-file-slot--filled)").first();
      await hover(p, slot, `Photo ${i + 1}`, 700);
      await slot.locator("input[type=file]").setInputFiles(file); await quiet(`photo ${i + 1}`); await pause(500);
    }
    await click(p, next("Next: Clips"), "Next: Clips"); await pause(800);
    await hover(p, part().getByText("How to film your clips").first(), "Filming guide", 1400);
    for (const t of ["What clips work", "How to film", "Mark yourself", "Files"]) await hover(p, part().getByText(t, { exact: true }).first(), t, 1300);
    const clipSlot = part().locator(".ds-file-slot").first();
    await hover(p, clipSlot, "Clip 1", 500);
    await clipSlot.locator("input[type=file]").setInputFiles(SAMPLES.clip); await quiet("clip"); await pause(600);
    await type(p, part().getByPlaceholder("e.g. Header goal from a corner").first(), CLIP_TITLE, "Clip title");
    // A clip of a minute or more needs the moments the editor should use.
    const stamps = part().getByPlaceholder(/^e\.g\. 0:05/).first();
    if (await stamps.count()) await type(p, stamps, "0:12 - 0:20 Near-post finish, 1:05 - 1:14 Run in behind", "Timestamps");
    await click(p, next("Next: Details"), "Next: Details"); await pause(800);
    await type(p, part().getByPlaceholder("e.g. White shirt, number 9"), "White shirt, number 9", "Clip note");
    // The on-screen label is built from the CV now (read only).
    await hover(p, part().getByPlaceholder("Fill in your CV to build your label"), "On-screen label", 1200);
    await click(p, next("Next: Review & send"), "Next: Review & send"); await pause(1000);
    for (const card of (await part().locator(".review-card").all()).slice(0, 4)) await hover(p, card, "Review card", 900);
    await click(p, next("Send for review"), "Send for review");
    await wait("send footage", async () => { await p.locator(".player-video-step").getByText("In review", { exact: true }).first().waitFor({ timeout: 30000 }); await settle(p, 1000); });
    await toTop(p);
    await hover(p, p.locator(".player-video-step").getByText("In review", { exact: true }).first(), "In review", 2000);
    await hover(p, p.locator(".player-video-step").getByText("Your footage").first(), "Your footage", 1500).catch(() => {});
  });

  await run("next", async () => {
    const p = admin;
    await focus(p, "desktop", { url: "portal-staging.futxperform1.workers.dev/approvals/…", title: "Approvals · FUTXPERFORM" });
    await wait("approvals", async () => { await p.goto(`${B}/approvals/${encodeURIComponent(id)}`); await p.waitForLoadState("networkidle"); });
    await p.evaluate(DESKTOP_CURSOR).catch(() => {});
    setChrome("portal-staging.futxperform1.workers.dev/approvals/…", "Approvals · FUTXPERFORM");
    step(12, "Admin", "Next: Shortlist and Opportunities, locked for now");
    await pause(1800);
    const stops = p.locator('[aria-label="Player progress"] .progress-step');
    for (const [i, label] of [[1, "Payment: Funds received"], [2, "CV Upload: Approved"], [3, "Video Highlights: In review"], [4, "Shortlist: coming soon"], [5, "Opportunities: coming soon"]]) {
      await hover(p, stops.nth(i), label, i > 3 ? 2100 : 1700);
    }
    await pause(2000);
  });
} catch (err) {
  console.error("Capture stopped with error:", err?.message ?? err);
} finally {
  await flushSegment();
  const end = segBaseMs;
  if (steps.at(-1)) steps.at(-1).tEnd ??= end;
  fs.writeFileSync(path.join(HERE, "marks.json"), JSON.stringify({
    seed: SEED,
    size: { w: DESKTOP.w, h: DESKTOP.h },
    phoneSize: { w: PHONE.w, h: PHONE.h, dpr: PHONE.dpr },
    durationMs: end,
    segments,
    chrome,
    steps,
    waits,
    typing,
    markers,
    player: { name: NAME, email: EMAIL, whatsapp: `+1${PHONE_NUM}` },
    fails,
  }, null, 2) + "\n");
  fs.rmSync(FRAMES, { recursive: true, force: true });
  await browser.close().catch(() => {});
  console.log(JSON.stringify({ seed: SEED, steps: steps.length, segments: segments.length, seconds: end / 1000, fails }));
  process.exit(fails.length ? 1 : 0);
}
