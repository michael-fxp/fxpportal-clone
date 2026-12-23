/**
 * Phase A: capture the whole player lifecycle on STAGING (issue #682, portal 0.224.0) and check it end to end: a test lead in GHL found and prefilled by the closer, a split EUR plan, the
 * Payment wizard and its proof, the portal CV form, two Airwallex Sandbox deposit simulations (Payment 1 and Payment 2) that reach staging as real `deposit.settled` webhooks, the live CV
 * Generator with a change request and the bell, the video edit, the shortlist and balance lock, and the opportunity request through Stage 2 (see ../README.md, Phase A).
 *
 * One headless Chromium-family profile per role (BROWSER: Helium on macOS by default; on Linux, for example /usr/bin/google-chrome) (closer, admin, editor: desktop 1480x832 @1x; player: iPhone 11, 414x896 @2x), each in a throwaway --user-data-dir under WORK_DIR.
 * Each contiguous device segment is encoded to assets/seg-<n>.mp4 at once (raw JPEG frames deleted), and capture/marks.json is written at the end.
 *
 * It is also the check: every phase asserts the screen, the same screen after a reload (a second, unrecorded tab) and the database (SELECT only), and a run fails on any console error, page error or
 * response >= 400 that guards.mjs does not list. Before anything is written it refuses a URL that is not staging, a /api/health that is not staging and ready on main's version, a GHL sync switch that is
 * on, a missing shortlist_v1 or payment_flow_v2 setting, and (for the Airwallex phases) a missing sandbox key file. At the end it tears down everything the run made (teardown.mjs).
 *
 * Off camera: staff sign-in (auth API), the letter PDF download, the email frames (the portal's own templates, built by a temporary script), the Airwallex calls, the reload checks.
 * On screen: every page shows as the portal renders it, with no masks, blurs or redactions (owner decision, issues #460 and #682): the test lead's details show; only test players appear. Only the Next.js dev overlay is hidden.
 *
 * Phases (each a checkpoint): see PHASES below. RESUME=1 FROM=<phase> rolls the recording back to that phase's start and records it again (state.json and marks-partial.json in WORK_DIR).
 * CLEANUP=1 runs no phase and only tears down what state.json says the run made.
 *
 *   STAFF_ENV=~/.config/fxp/staging-demo.env AIRWALLEX_SANDBOX_ENV_FILE=… LEAD_QUERY="<name of a test lead in GHL>" CLOSER_EMAIL=… ADMIN_EMAIL=… EDITOR_EMAIL=… node capture/capture.mjs
 */
import { execFileSync, execSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { airwallexSandbox, compact, parseEnv, readSandboxCredentials } from "./airwallex.mjs";
import { GENERATOR_ORIGIN, STAGING_ORIGIN, generatorLeaks, ghlRefusal, healthRefusal, isReadOnlySql, isTestAddress, makeLog, stagingRefusal } from "./guards.mjs";
import { pdfContentDigest } from "./pdf.mjs";
import { makeSamples } from "./samples.mjs";
import { PHOTO_KEY, SAFE_ID, STAGING_BUCKET, STAGING_DB, COLUMNS_SQL, preexistingQueries, r2Prefixes, targetsOf, teardown } from "./teardown.mjs";

const GENERATOR_HOST = new URL(GENERATOR_ORIGIN).host;
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, "..");
const B = process.env.PORTAL_URL ?? STAGING_ORIGIN, HOST = (() => { try { return new URL(B).host; } catch { return ""; } })();
const WORK = process.env.WORK_DIR ?? "/tmp/demo", MAIL_DIR = path.join(WORK, "mail"), FRAMES = path.join(WORK, "frames"), SAMPLES_DIR = path.join(WORK, "samples"), SHOTS = path.join(WORK, "shots"), CV_DIR = path.join(WORK, "cv");
const PORTAL = process.env.PORTAL_DIR ?? path.resolve(ROOT, "../portal");
const HELIUM = process.env.BROWSER ?? (process.platform === "darwin" ? "/Applications/Helium.app/Contents/MacOS/Helium" : "/usr/bin/google-chrome");
const MAIL_PORT = Number(process.env.MAIL_PORT ?? 8765), MAILB = `http://127.0.0.1:${MAIL_PORT}`;
const need = k => { const v = process.env[k]; if (!v) throw new Error(`${k} is required`); return v; };
const refuse = why => { console.error(`REFUSED: ${why}`); process.exit(2); };

// ---------- Guard 1 (AC 1): staging only, before anything is read, started or written ----------
{ const why = stagingRefusal(B); if (why) refuse(why); }
// The player's address is a throwaway @example.test one (decision 3): the lead's own email never receives mail. If staging's mail guard breaks the flow for it, the run says so and the owner's
// test address is used instead (PLAYER_EMAIL=chpecson+demo_player<n>@gmail.com, never the lead's).
const resumedEmail = (process.env.RESUME || process.env.CLEANUP) && fs.existsSync(path.join(process.env.WORK_DIR ?? "/tmp/demo", "state.json")) ? JSON.parse(fs.readFileSync(path.join(process.env.WORK_DIR ?? "/tmp/demo", "state.json"), "utf8")).playerEmail : "";
const PLAYER_EMAIL = process.env.PLAYER_EMAIL ?? (resumedEmail || `demo-player-${crypto.randomBytes(4).toString("hex")}@example.test`);
if (!isTestAddress(PLAYER_EMAIL)) refuse("PLAYER_EMAIL must be a throwaway @example.test address or the owner's chpecson+<label>@gmail.com test address.");
const EMAILS = { closer: need("CLOSER_EMAIL"), admin: need("ADMIN_EMAIL"), editor: need("EDITOR_EMAIL") };
const LEAD_QUERY = process.env.LEAD_QUERY ?? "";
// The staff password is read in this process only and never printed (STAFF_ENV, KEY=value lines).
const SECRETS = parseEnv(fs.readFileSync(need("STAFF_ENV").replace(/^~/, os.homedir()), "utf8"));
const STAFF_PASS = SECRETS.DEMO_STAFF_PASSWORD;
if (!STAFF_PASS) refuse("STAFF_ENV has no DEMO_STAFF_PASSWORD.");
const DESKTOP = { w: 1480, h: 832, dpr: 1 }, PHONE = { w: 414, h: 896, dpr: 2 };
for (const d of [WORK, MAIL_DIR, SHOTS, CV_DIR]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });

// ---------- State, checkpoints ----------
const PHASES = ["closer", "letter", "password", "unpaid", "payment", "proof", "ready", "cv", "cvreview", "pay1", "youre", "generator", "bell", "footage", "footage2", "videos", "review", "assign", "editdone", "finalcheck", "playerreview", "live", "shortlist", "pay2", "shortlistform", "portal", "request", "next"];
const STATE_FILE = path.join(WORK, "state.json"), PARTIAL = path.join(WORK, "marks-partial.json");
const CLEANUP = !!process.env.CLEANUP;
const RESUME = !!process.env.RESUME || CLEANUP, FROM = RESUME && !CLEANUP ? PHASES.indexOf(process.env.FROM ?? "closer") : 0;
if (FROM < 0) throw new Error(`FROM must be one of ${PHASES.join(", ")}`);
// UNTIL=<phase> stops after that phase (a partial run: marks.json is not written, and the teardown runs once the phases up to it are verified).
const LAST = process.env.UNTIL ? PHASES.indexOf(process.env.UNTIL) : PHASES.length - 1;
if (LAST < 0) throw new Error(`UNTIL must be one of ${PHASES.join(", ")}`);
// SKIP=<phase>,<phase> leaves those phases out of a partial run (for a rehearsal of the later phases while a step they depend on cannot run); such a run never writes marks.json.
const SKIPPED = new Set((process.env.SKIP ?? "").split(",").filter(Boolean));
for (const name of SKIPPED) if (!PHASES.includes(name)) throw new Error(`SKIP names an unknown phase: ${name}`);
const PLAYER = { country: "Philippines", countryCode: "PH", whatsapp: "917 555 0142" };
/** Issue #686: the payer's address the closer types in Billing details (made up, in the player's country). */
const BILLING = { street: "12 Rizal Street", city: "Makati", postcode: "1226" };
const state = RESUME ? JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) : { id: "", reference: "", contactId: "", first: "", last: "", leadEmail: "", playerEmail: PLAYER_EMAIL, accountId: "", checkpoints: {}, verified: {}, blocked: {}, guards: {}, checks: [], protectedTables: [], depositIds: [] };
const save = () => fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), { mode: 0o600 });
if (state.playerEmail !== PLAYER_EMAIL && RESUME) refuse(`this state belongs to ${state.playerEmail}: run with PLAYER_EMAIL set to it.`);
const passFile = path.join(WORK, "player-pass");
if (!fs.existsSync(passFile)) fs.writeFileSync(passFile, `Fxp-${crypto.randomBytes(9).toString("base64url")}-26!`, { mode: 0o600 });
const PLAYER_PASS = fs.readFileSync(passFile, "utf8").trim();
const SAMPLES = makeSamples(SAMPLES_DIR, {}, { clipSeconds: 65, clips: 2, final: true });

// ---------- Guard 2 (AC 1): /api/health says staging, ready, and the version of apps/portal on main (the checkout this runs from) ----------
const portalVersion = JSON.parse(fs.readFileSync(path.join(PORTAL, "package.json"), "utf8")).version;
// A passing edge fault can answer once with an HTML page: up to three tries.
let health = null;
for (let i = 0; i < 3 && !health; i++) { health = await fetch(`${B}/api/health`, { headers: { "cache-control": "no-cache" } }).then(r => r.json()).catch(() => null); if (!health) await new Promise(r => setTimeout(r, 3000)); }
{ const why = healthRefusal(health, portalVersion); if (why) refuse(why); }
state.version = health.version;
// ---------- Guard 3 (AC 9): the Airwallex phases need the sandbox key file, and only the demo API ever answers (airwallex.mjs refuses any other base) ----------
const NEEDS_AIRWALLEX = !CLEANUP && PHASES.slice(FROM, LAST + 1).some(name => (name === "pay1" || name === "pay2") && !SKIPPED.has(name));
let AW = null, AW_ACCOUNT = null;
if (NEEDS_AIRWALLEX) { try { const creds = readSandboxCredentials(); AW_ACCOUNT = creds.globalAccountId ?? null; AW = airwallexSandbox(creds); } catch (e) { refuse(e.message); } }

// ---------- Staging D1: SELECT only, except the teardown's one write (teardown.mjs) ----------
const d1 = extra => execFileSync("pnpm", ["exec", "wrangler", "d1", "execute", STAGING_DB, "--remote", "--env", "staging", ...extra], { cwd: PORTAL, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 128 * 1024 * 1024 });
const sql = q => {
  if (!isReadOnlySql(q)) throw new Error(`read-only: SELECT only (${q.slice(0, 40)})`);
  for (let i = 0; ; i++) {
    try { const out = d1(["--json", "--command", q]); return JSON.parse(out.slice(out.indexOf("[")))[0].results; }
    catch (e) { if (i >= 3) throw e; execSync("sleep 2"); }
  }
};
function d1Write(statements) {
  const file = path.join(WORK, "teardown.sql"); fs.writeFileSync(file, statements, { mode: 0o600 });
  try { d1(["--yes", "--file", file]); } finally { fs.rmSync(file, { force: true }); }
}
/** The bucket's objects under the run's folders, through the Cloudflare API (the token of the shell, else wrangler's own login). Only keys under those folders are ever deleted. */
async function r2Clear(prefixes) {
  const token = process.env.CLOUDFLARE_API_TOKEN ?? JSON.parse(execFileSync("pnpm", ["exec", "wrangler", "auth", "token", "--json"], { cwd: PORTAL, encoding: "utf8" })).token;
  const account = process.env.CLOUDFLARE_ACCOUNT_ID ?? (await (await fetch("https://api.cloudflare.com/client/v4/accounts", { headers: { authorization: `Bearer ${token}` } })).json()).result?.[0]?.id;
  if (!token || !account) throw new Error("no Cloudflare token or account for the R2 clean-up");
  const api = async (method, query) => { const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/r2/buckets/${STAGING_BUCKET}/objects${query}`, { method, headers: { authorization: `Bearer ${token}` } }); const body = await res.json().catch(() => null); if (!res.ok || body?.success === false) throw new Error(`R2 ${method} answered ${res.status}`); return body; };
  let deleted = 0;
  for (const folder of prefixes) {
    let cursor;
    do {
      const page = await api("GET", `?prefix=${encodeURIComponent(folder)}&per_page=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      for (const item of page.result ?? []) { if (!item.key.startsWith(folder)) throw new Error(`refusing to delete ${item.key}: not under ${folder}`); await api("DELETE", `/${item.key.split("/").map(encodeURIComponent).join("/")}`); deleted++; }
      cursor = page.result_info?.is_truncated ? page.result_info.cursor : undefined;
    } while (cursor);
  }
  return deleted;
}

// ---------- Recording model (virtual clock over segments) ----------
let rec = { steps: [], markers: [], waits: [], typing: [], chrome: [], segments: [], cards: [] }, segBaseMs = 0, segCount = 0;
if (RESUME && fs.existsSync(PARTIAL)) {
  const cp = state.checkpoints[PHASES[FROM]];
  const prev = JSON.parse(fs.readFileSync(PARTIAL, "utf8"));
  if (cp) { for (const k of Object.keys(rec)) rec[k] = (prev[k] ?? []).slice(0, cp.lengths[k] ?? 0); segBaseMs = cp.segBaseMs; segCount = cp.segCount; if (rec.steps.at(-1)) rec.steps.at(-1).tEnd = null; }
  else { for (const k of Object.keys(rec)) rec[k] = prev[k] ?? []; segBaseMs = prev.durationMs ?? 0; segCount = rec.segments.length; }
}
// Footage is encoded into WORK_DIR/assets (a rehearsal: WORK_DIR/rehearse/assets, so it keeps a failed film run's footage for its resume); only a whole run that passed copies it into assets/ (with marks.json).
const SEG_ROOT = process.env.REHEARSE ? path.join(WORK, "rehearse") : WORK, isSegment = f => /^seg-\d+\.mp4$/.test(f);
fs.mkdirSync(path.join(SEG_ROOT, "assets"), { recursive: true });
for (const f of fs.readdirSync(path.join(SEG_ROOT, "assets")).filter(isSegment)) if (Number(f.match(/\d+/)[0]) > segCount) fs.rmSync(path.join(SEG_ROOT, "assets", f));
function publishFootage() {
  const to = path.join(ROOT, "assets"); fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(to).filter(isSegment)) fs.rmSync(path.join(to, f));
  for (const f of fs.readdirSync(path.join(SEG_ROOT, "assets")).filter(isSegment)) fs.copyFileSync(path.join(SEG_ROOT, "assets", f), path.join(to, f));
}
fs.rmSync(FRAMES, { recursive: true, force: true }); fs.mkdirSync(FRAMES, { recursive: true });
const { steps, markers, waits, typing, chrome, segments, cards } = rec;
const now = () => Date.now();
let tempo = 1;
const pause = (ms = 1200) => new Promise(r => setTimeout(r, ms * tempo));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let segWallStart = null, segFrames = [], segSeq = 0, segDevice = null, cdp = null, active = null;
const rel = () => (segWallStart == null ? segBaseMs : segBaseMs + Math.max(0, now() - segWallStart));

// Stepper labels: the lifecycle of the PRD (issue #682), named after the journey tracker where a step is one. Payment 1 and Payment 2 are the two Airwallex Sandbox deposits.
const STEP_LABEL = { 1: "Closer setup", 2: "Letter", 3: "Set password", 4: "Payment", 5: "Proof sent", 6: "CV", 7: "Payment 1", 8: "You're in", 9: "CV Generator", 10: "CV approved",
  11: "Footage", 12: "Team review", 13: "Editing done", 14: "Player review", 15: "Shortlist", 16: "Payment 2", 17: "Shortlist form", 18: "Opportunity request", 19: "What's next" };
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
const ctx = { closer: await ctxFor("closer"), admin: await ctxFor("admin"), editor: await ctxFor("editor"), player: await ctxFor("player", true) };
const isPhone = page => page.context() === ctx.player;
const roleOf = page => Object.entries(ctx).find(([, c]) => c === page.context())?.[0] ?? "page";
/** AC 7: every console error, page error and response >= 400 of the portal is logged here, page by page (other hosts: the CV Generator, the local mail view, are not the portal's). */
const LOG = makeLog(HOST), used = new Map();
async function prep(page) {
  page.setDefaultTimeout(30000);
  page.on("dialog", d => d.accept());
  LOG.watch(page, roleOf(page));
  const script = isPhone(page) ? TOUCH_CURSOR : DESKTOP_CURSOR;
  await page.addInitScript(script);
  await page.evaluate(script).catch(() => {});
}
const pages = {};
for (const [k, c] of Object.entries(ctx)) { pages[k] = c.pages()[0] ?? await c.newPage(); await prep(pages[k]); }
const { closer, admin, editor, player } = pages;
await (await ctx.player.newCDPSession(player)).send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 44, bottom: 24, left: 0, right: 0 } }).catch(() => console.error("(no safe-area override)"));
/** Signs in through the auth API, unless the role's profile still holds a session for that address: staging answers 429 for 15 minutes after about 12 sign-ins in a short time. */
async function signIn(c, email, password) {
  const s = await c.request.get(`${B}/api/auth/get-session`, { headers: GET_H }).catch(() => null);
  if (s?.ok() && (await s.json().catch(() => null))?.user?.email?.toLowerCase() === email.toLowerCase()) return;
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
  const idx = ++segCount, segDir = path.join(FRAMES, `seg-${idx}`), relFile = `assets/seg-${idx}.mp4`, outFile = path.join(SEG_ROOT, relFile);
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
/** A ChoiceGroup (segmented, tiles or list, #705): its pill with that label, clicked unless it is already the choice. */
async function choice(p, name, label, mark) {
  const pill = p.locator(`fieldset:has(input[name="${name}"]) [role=radio]`).filter({ hasText: new RegExp(`^\\s*${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`) }).first();
  if ((await pill.getAttribute("aria-checked")) === "true") await hover(p, pill, mark, 500); else await click(p, pill, mark);
}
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
  const input = path.join(MAIL_DIR, "input.json"), builder = path.join(PORTAL, "scripts", ".demo-mails.tmp.ts");
  const row = sql(`SELECT s.player_email, s.answers_json, p.reference, p.package, p.windows, p.payment_option, p.bt_price_minor, p.split_first_minor, p.split_second_minor, p.standard_price_minor, p.saving_minor, p.split_due_date, p.first_funds_on, p.offer_expires_on, p.offer_deadline_at, p.offer_zone, p.invite_link, p.letter_snapshot_json, COALESCE(x.second_due_pick_required, 0) AS pick_required FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id LEFT JOIN payment_plan_extras x ON x.submission_id = p.submission_id WHERE p.submission_id = '${state.id}'`)[0];
  const answers = JSON.parse(row.answers_json), snapshot = row.letter_snapshot_json, inviteLink = row.invite_link?.replace(/^https?:\/\/[^/]+/, B); delete row.answers_json; delete row.letter_snapshot_json; delete row.invite_link;
  fs.writeFileSync(input, JSON.stringify({ plan: row, snapshot, playerName: `${answers.firstName} ${answers.lastName}`.trim(), firstName: answers.firstName, baseUrl: B, inviteLink }), { mode: 0o600 });
  // The builder imports the portal's own templates through `@/`, which resolves only inside apps/portal: a copy for this run, deleted at once, never committed.
  fs.copyFileSync(path.join(HERE, "mail-builder.ts"), builder);
  try { execFileSync("pnpm", ["exec", "tsx", "scripts/.demo-mails.tmp.ts", input, path.join(MAIL_DIR, "mails.json")], { cwd: PORTAL, stdio: "inherit" }); }
  finally { fs.rmSync(builder, { force: true }); }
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

// ---------- Pre-flight (AC 1), before anything is written: no GHL writes, the settings the flow needs, and a lead that is not onboarded yet ----------
const JSON_H = { origin: B, "content-type": "application/json", "sec-fetch-site": "same-origin" }, GET_H = { origin: B, "sec-fetch-site": "same-origin" };
async function ghlGuard() {
  const r = await ctx.admin.request.get(`${B}/api/settings/ghl-sync`, { headers: GET_H });
  const why = ghlRefusal({ settingRows: sql("SELECT key, value FROM portal_settings WHERE key = 'ghl_staging_writes'"), apiSync: r.ok() ? (await r.json()).sync : undefined });
  if (why) throw new Error(why);
}
const setting = key => sql(`SELECT value FROM portal_settings WHERE key = '${key}'`)[0]?.value ?? null;
function settingsGuard() {
  if (setting("payment_flow_v2") !== "on") throw new Error("payment_flow_v2 is not on in staging's portal_settings: new registrations would not use the new flow.");
  // Issue #297's YouTube link, the Shortlist card and the shortlist rule are behind this setting. The capture does not write settings (D1 writes are for the teardown only): an admin sets it once.
  if (setting("shortlist_v1") !== "on") throw new Error("shortlist_v1 is not 'on' in staging's portal_settings, so the YouTube link and the Shortlist card of #297 do not exist: turn it on first (INSERT OR REPLACE INTO portal_settings(key, value, updated_at) VALUES ('shortlist_v1', 'on', datetime('now'))).");
}
/** The lead the closer finds: searched read-only through the portal's own suggest route, as the closer. Never written to. */
async function findLead() {
  if (!LEAD_QUERY) throw new Error("LEAD_QUERY is required: the name (or part of it) of a test lead in GHL (@example.test or chpecson+…) to search on staging.");
  const r = await ctx.closer.request.get(`${B}/api/onboarding/contacts/suggest?q=${encodeURIComponent(LEAD_QUERY)}`, { headers: GET_H });
  if (!r.ok()) throw new Error(`lead search answered ${r.status()}`);
  const body = await r.json(), list = body.contacts ?? body.matches ?? body.results ?? (Array.isArray(body) ? body : []);
  if (!list.length) throw new Error(`the GHL lead search found nobody for "${LEAD_QUERY}"`);
  // Test players only: the film shows the whole match list, so every match must be a test lead, not only the one picked.
  if (!list.every(match => isTestAddress(match.email))) throw new Error(`a match for "${LEAD_QUERY}" is not a test lead (@example.test or chpecson+…): pick a LEAD_QUERY that finds test leads only`);
  return list[0];
}
/** The tables (named in `queries`, see teardown.mjs) that hold a row: 5 counts in one SELECT (D1 refuses more than 5 compound terms), not one wrangler call each. */
function tablesHolding(queries) {
  const held = new Set();
  for (let i = 0; i < queries.length; i += 5) {
    for (const r of sql(queries.slice(i, i + 5).map(q => `SELECT '${q.table}' AS t, (${q.sql}) AS n`).join(" UNION ALL "))) if (r.n > 0) held.add(r.t);
  }
  return [...held];
}
/** The lead has no registration on staging yet, and the tables that already hold a row for their contact ID are remembered: the teardown never touches those. */
function leadGuard(lead) {
  const rows = sql(`SELECT id FROM onboarding_submissions WHERE ghl_contact_id = '${lead.id.replace(/'/g, "")}'`);
  if (rows.length) throw new Error(`the lead already has ${rows.length} registration(s) on staging: pick a lead that is not onboarded.`);
  state.protectedTables = tablesHolding(preexistingQueries(sql(COLUMNS_SQL), [lead.id])); save();
}
/** AC 7: a recorded check. The label is what the step proves; a false check stops the phase. */
function expect(label, ok, detail = "") {
  state.checks.push({ phase: current, label, ok: !!ok, ...(detail ? { detail: String(detail).slice(0, 160) } : {}) });
  console.error(`  ${ok ? "ok  " : "FAIL"} ${label}${!ok && detail ? ` (${String(detail).slice(0, 160)})` : ""}`);
  if (!ok) throw new Error(`check failed: ${label}${detail ? ` (${String(detail).slice(0, 120)})` : ""}`);
}
let current = "";
/** AC 7: the same screen after a full reload, in a second tab of the same role that is never recorded. */
async function fresh(role, url, fn) {
  const q = await ctx[role].newPage(); await prep(q);
  try { await q.goto(url.startsWith("http") ? url : B + url, { timeout: 60000 }); await settle(q, 900); return await fn(q); } finally { await q.close().catch(() => {}); }
}
const planRow = () => sql(`SELECT s.status, s.ghl_contact_id AS cid, p.lead_contact_id AS lead, p.reference, p.payment_option, p.split_first_minor AS first, p.split_second_minor AS second, p.settlement_currency AS cur, p.funds_received_at, p.split_due_date, p.invite_link IS NOT NULL AS inv, p.letter_snapshot_json IS NOT NULL AS snap, x.second_due_picked_at, x.club_outreach_started_at FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id LEFT JOIN payment_plan_extras x ON x.submission_id = p.submission_id WHERE p.submission_id = '${state.id}'`)[0] ?? {};
const payments = () => sql(`SELECT seq, source, deposit_id, amount_minor, currency, method FROM plan_payments WHERE submission_id = '${state.id}' AND recorded_at IS NOT NULL ORDER BY seq`);
const cvStatus = () => sql(`SELECT status FROM player_cvs WHERE contact_id = '${state.contactId}'`)[0]?.status ?? null;

// ---------- The filming guide (AC 5): the admin sets the guide's link through the portal's own payment settings; the teardown restores what was there ----------
const GUIDE_URL = process.env.FILMING_GUIDE_URL ?? "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4";
async function setFilmingGuide(url) {
  const r = await ctx.admin.request.put(`${B}/api/settings/payment`, { headers: JSON_H, data: { filmingGuideVideoUrl: url } });
  if (!r.ok()) throw new Error(`the filming guide setting answered ${r.status()}`);
}
async function ensureFilmingGuide() {
  if (!("guideBefore" in state)) { state.guideBefore = setting("filming_guide_video_url"); save(); }
  if (setting("filming_guide_video_url") !== GUIDE_URL) await setFilmingGuide(GUIDE_URL);
}

// ---------- Airwallex Sandbox (decisions 9, 10, 14): a simulated EUR deposit with the plan's reference; staging's own webhook does the rest ----------
/**
 * The EUR global account the deposits are simulated into: the one named in the key file (`AIRWALLEX_SANDBOX_EUR_GLOBAL_ACCOUNT_ID`, step 0's report), else the only EUR account the key can list.
 * Owner decision, 21 Dec 2026 (step 0's report): the sandbox's EUR account is not the account whose bank details staging's Payment wizard shows (the IBANs end differently), and the deposits go
 * into it anyway; staging's bank settings stay as they are, and staging matches each deposit by the plan's payment reference, not by account. The two endings are recorded, never compared.
 */
async function globalAccount() {
  if (state.globalAccountId) return state.globalAccountId;
  const listed = AW_ACCOUNT ? [] : await AW.eurGlobalAccounts().catch(() => []);
  const id = AW_ACCOUNT ?? (listed.length === 1 ? listed[0].id : null);
  if (!id) throw new Error("no EUR global account: the key file needs AIRWALLEX_SANDBOX_EUR_GLOBAL_ACCOUNT_ID (step 0's report), because the key cannot list the global accounts or the account has more than one in EUR.");
  state.globalAccountId = id; state.ibanEndings = { shownByStaging: compact(state.iban).slice(-4), sandboxAccount: listed[0]?.number?.slice(-4) ?? null }; save();
  return id;
}
/** Simulates one deposit and waits for staging's `deposit.settled` processing to record it. Answers the recorded plan_payments row. */
async function simulateAndSettle(seq, amountMinor) {
  // A resume after the deposit was recorded sends no second one.
  const done = payments().find(p => p.seq === seq && p.source === "airwallex");
  if (done) return { row: done, depositId: done.deposit_id };
  const made = await AW.simulateDeposit({ globalAccountId: await globalAccount(), amountMinor, reference: state.reference, payerName: NAME() });
  state.depositIds.push(made.id); save();
  // The sandbox answers PENDING and settles the deposit a moment later (that sends deposit.settled); only a refusal stops here.
  if (!["PENDING", "SETTLED"].includes(made.status)) throw new Error(`the sandbox answered deposit status ${made.status}, not PENDING or SETTLED`);
  const kept = await AW.readDeposit(made.id).catch(() => null);
  if (kept?.readable) expect(`the sandbox kept the reference ${state.reference} on deposit ${made.id}`, kept.reference.toUpperCase().replace(/\s+/g, "").includes(state.reference.toUpperCase().replace(/\s+/g, "")), kept.status);
  let row;
  // Staging reads the deposit back when deposit.settled arrives. Staging runs no payment cron, so a read-back that was not settled yet is never retried.
  for (let i = 0; i < 90 && !row; i++) { await sleep(4000); row = payments().find(p => p.seq === seq && p.source === "airwallex"); }
  if (!row) {
    const held = sql(`SELECT state FROM airwallex_deposits WHERE deposit_id = '${made.id}'`)[0]?.state;
    if (held === "received") throw new Error(`staging got the webhook for deposit ${made.id} but its read-back was not settled, and staging runs no payment cron to read it again: RESUME=1 FROM=${current} sends a fresh deposit`);
    throw new Error(`staging did not record payment ${seq} within 6 minutes of the simulated deposit (deposit ${made.id}, state ${held ?? "no row"}): check that the sandbox's deposit.settled webhook points at ${HOST}`);
  }
  const dep = sql(`SELECT state, event_id FROM airwallex_deposits WHERE deposit_id = '${made.id}'`)[0];
  expect(`staging recorded deposit ${made.id} (state ${dep?.state})`, dep?.state === "recorded");
  save();
  return { row, depositId: made.id };
}

// ---------- The staff-created opportunity (decision 5): off camera, as the admin, made-up details, no club name (no division), no salary ----------
const LEVEL_TIERS = ["Amateur", "Low semi pro", "Semi pro", "Low pro", "Mid pro", "College or academy"];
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
const videoStatus = () => sql(`SELECT status FROM player_videos WHERE ghl_contact_id = '${state.contactId}'`)[0]?.status;
async function untilStatus(want, max = 90) { for (let i = 0; i < max / 3; i++) { if (videoStatus() === want) return; await sleep(3000); } throw new Error(`the video did not reach ${want}`); }

// ---------- Teardown (AC 7): removes what this run made, by the ids in its state file, and checks that it is gone ----------
async function runTeardown() {
  if (!state.id && !state.contactId && !state.accountId) return { nothing: "this run wrote nothing" };
  // The one setting the run changed (the filming guide's link) goes back to what it was.
  if ("guideBefore" in state && setting("filming_guide_video_url") === GUIDE_URL && state.guideBefore !== GUIDE_URL) { await setFilmingGuide(state.guideBefore ?? ""); }
  // By address only when the pre-flight saw no account for it, so the account found was made by this run.
  const accounts = state.accountId ? [state.accountId] : state.emailFreeAtStart ? sql(`SELECT id FROM account WHERE lower(email) = '${PLAYER_EMAIL.toLowerCase().replace(/'/g, "")}'`).map(r => r.id) : [];
  // A plan is keyed by its submission (it has no id of its own); its invitations are the other ids it holds.
  const plans = state.id ? sql(`SELECT invite_id AS a, parent_invite_id AS b FROM payment_plans WHERE submission_id = '${state.id}'`).flatMap(r => [r.a, r.b]) : [];
  // The public CV photo (`cv-photos/<uuid>.<ext>`, #695) lives outside the run's folders: its key is read (and kept in the state) before its row goes.
  // The run's contact is the placeholder the plan made (`skipped-…`, no GHL write on staging), never the lead it was linked to.
  if (state.contactId && (state.contactId === state.leadId || !/^skipped-/.test(state.contactId))) throw new Error("the state's contact id is not this run's placeholder contact, so the teardown will not touch it: tear it down by hand");
  if (state.contactId) { state.photoKeys = [...new Set([...(state.photoKeys ?? []), ...sql(`SELECT public_photo_key AS k FROM player_cv_answers WHERE contact_id = '${state.contactId.replace(/'/g, "")}' AND public_photo_key IS NOT NULL`).map(r => r.k)])]; save(); }
  // Every id the state holds must pass SAFE_ID: an id dropped here would be neither deleted nor looked for afterwards.
  const oddKeys = (state.photoKeys ?? []).filter(key => !PHOTO_KEY.test(String(key)));
  if (oddKeys.length) throw new Error(`${oddKeys.length} photo key(s) are not cv-photos/<uuid>.<ext>, so the teardown cannot delete them: remove them by hand`);
  const stateIds = [state.id, state.contactId, ...accounts, ...plans, ...state.depositIds, state.opportunityId].filter(Boolean);
  const unsafe = stateIds.filter(id => !SAFE_ID.test(String(id)));
  if (unsafe.length) throw new Error(`${unsafe.length} id(s) in the state are not id-shaped, so the teardown cannot target them: tear them down by hand`);
  const targets = targetsOf({ submissions: [state.id], contacts: [state.contactId], accounts, extra: [...plans, ...state.depositIds, state.opportunityId].filter(Boolean), objects: state.photoKeys ?? [] });
  const result = await teardown({ read: sql, write: d1Write, r2Clear }, targets);
  // Nothing of the run is left: no row names its ids, the account is gone, the R2 folders are empty. The lead's rows that existed before the run (protected tables) are not looked at.
  const columns = sql(COLUMNS_SQL), own = [targets.submissions, targets.contacts, targets.accounts, targets.extra].flat(), left = [];
  left.push(...tablesHolding(preexistingQueries(columns, own)));
  if (state.leadId) left.push(...tablesHolding(preexistingQueries(columns, [state.leadId])).filter(table => !state.protectedTables.includes(table)).map(table => `${table} (lead)`));
  if (targets.accounts.length && sql(`SELECT count(*) AS n FROM account WHERE id IN (${targets.accounts.map(id => `'${id}'`).join(",")})`)[0].n > 0) left.push("account");
  const again = await r2Clear(r2Prefixes(targets));
  if (left.length || again) throw new Error(`the teardown left ${[...new Set(left)].join(", ") || "no rows"} and ${again} R2 object(s)`);
  // The filming guide is what it was before the run: the same value, or empty when there was none.
  const guideNow = setting("filming_guide_video_url") ?? "";
  if ("guideBefore" in state && guideNow !== (state.guideBefore ?? "")) throw new Error("the teardown did not put the filming guide setting back");
  return { ...result, protectedTables: state.protectedTables, leftRows: 0, leftObjects: 0, filmingGuideRestored: true };
}

// ---------- Phases ----------
const fails = [];
const checkpoint = name => { state.checkpoints[name] = { segBaseMs, segCount, lengths: Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, v.length])) }; save(); };
function writeMarks(partial = true) {
  const out = { size: { w: DESKTOP.w, h: DESKTOP.h }, phoneSize: PHONE, durationMs: segBaseMs, ...rec, player: { name: `${state.first} ${state.last}`.trim() }, fails };
  fs.writeFileSync(partial ? PARTIAL : path.join(HERE, "marks.json"), JSON.stringify(out, null, 2) + "\n");
}
/** AC 7: what the portal logged during the phase (console errors, page errors, responses >= 400) is expected (guards.mjs lists each, with its reason) or it fails the phase. */
function drainGuard(name) {
  const d = LOG.drain(used), bad = [...d.unexpected.network, ...d.unexpected.console, ...d.unexpected.pageErrors];
  state.guards[name] = { expected: d.expected.length, unexpected: bad.length, taken: { network: d.taken.network.length, console: d.taken.console.length, pageErrors: d.taken.pageErrors.length } };
  state.expected = [...(state.expected ?? []).filter(e => e.phase !== name), ...d.expected.map(e => ({ phase: name, ...e }))]; save();
  if (bad.length) throw new Error(`the portal logged ${bad.length} unexpected error(s) in ${name}: ${bad.slice(0, 3).join(" | ").slice(0, 400)}`);
}
async function run(name, fn) {
  if (PHASES.indexOf(name) < FROM || PHASES.indexOf(name) > LAST || SKIPPED.has(name) || CLEANUP) return;
  current = name;
  await flushSegment(); active = null; checkpoint(name);
  try { await ghlGuard(); await fn(); await sleep(4000); await flushSegment(); active = null; drainGuard(name); state.verified[name] = true; delete state.blocked[name]; save(); writeMarks(); }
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
const enc = encodeURIComponent;
const approvals = () => `/approvals/${enc(state.id)}`;
/** A calendar day in a time zone, as YYYY-MM-DD, `plus` days from today. */
const dayIn = (zone, plus = 0) => { const d = new Date(Date.now() + plus * 86400000); return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d); };
const longDay = iso => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
/** True when the page shows the text (at least once). */
const shows = async (p, re) => (await p.getByText(re).count()) > 0;
/** A Dropdown shows the option it holds: hover it when it is right already, else choose it (the lead's prefill may have set a value). */
async function ensureSelect(p, name, option, label, typeIt = false) {
  const t = await trigger(p, name), now = (await t.innerText().catch(() => "")).trim();
  if (now && now.toLowerCase().includes(option.toLowerCase())) await hover(p, t, label, 500); else await choose(p, name, option, label, typeIt);
}
const emptyText = t => !t.trim() || /^(choose|select|pick|add|full date|no )/i.test(t.trim());
/** The player's second payment date: opens the calendar (it opens on the 4-week mark), goes back to the month of the earliest day, and picks it. */
async function pickSecondDate(p, iso) {
  const label = longDay(iso), day = () => p.getByRole("button", { name: new RegExp(`^${label}`) });
  await click(p, p.locator('button:has(.ds-date-picker__value)').first(), "Second payment date"); await pause(500);
  for (let i = 0; i < 3 && !(await day().count()); i++) await click(p, p.getByRole("button", { name: /previous month/i }), "Previous month");
  await click(p, day().first(), `Second payment date: ${iso}`);
}
/** Staging's own CV Generator export (issue #675): the link is opened in a new tab, the form fills from it, `revise(g)` (the change request) edits the form, and Download PDF makes the file in the browser. */
async function exportCv(a, url, file, revise = null) {
  const g = await ctx.admin.newPage(); await prep(g);
  // What the generator tab sends out besides loading its page: every request of that tab is looked at for the player's name (as typed, or in a URL or a body that is percent-encoded once or twice).
  let downloaded = false;
  const names = [state.first, state.last].filter(Boolean).flatMap(n => [n, encodeURIComponent(n), encodeURIComponent(encodeURIComponent(n))]), holdsName = text => names.some(n => text.includes(n)), seen = [];
  g.on("request", r => {
    const u = new URL(r.url()), isPage = r.isNavigationRequest() && u.host === GENERATOR_HOST && r.method() === "GET";
    if (isPage) return;
    seen.push({ host: u.host, method: r.method(), path: u.pathname, afterDownload: downloaded, named: holdsName(r.url()) || holdsName(r.postData() ?? "") });
  });
  try {
    await g.goto(url, { waitUntil: "load", timeout: 90000 }); await sleep(5000);
    await focus(g, { url: "futxperform.com/pages/admin-cv-generator-2026", title: "CV Generator · FUTXPERFORM" });
    marker("hover", "CV Generator filled from the link"); await pause(2600);
    if (revise) await revise(g);
    const download = g.waitForEvent("download", { timeout: 90000 });
    downloaded = true;
    await click(g, g.getByRole("button", { name: /Download PDF/i }).first(), "Download PDF");
    const d = await download; await d.saveAs(file); await pause(1200);
  } finally { await flushSegment(); active = null; await g.close().catch(() => {}); }
  const named = seen.filter(x => x.named), hosts = [...new Set(seen.map(x => x.host))];
  state.generatorRequests = { total: seen.length, hosts: hosts.length, named: named.length, namedAfterDownload: named.filter(x => x.afterDownload).length }; save();
  // The page's own storefront analytics (on the store's domain) record the page address, which holds the answers; the export itself sends nothing, and no other host or path ever holds the name.
  const leaks = generatorLeaks(named);
  expect("the generator tab sent the player's name nowhere but the store's own analytics of its page view", !leaks.length, `${leaks.length} of ${seen.length} requests (${[...new Set(leaks.map(x => `${x.method} ${x.host}${x.path}`))].slice(0, 4).join("; ")})`);
  const size = fs.statSync(file).size;
  expect("the CV Generator exported a PDF in the browser", size > 5000 && fs.readFileSync(file).subarray(0, 4).toString() === "%PDF", `${size} bytes`);
  return file;
}
/** Player Detail's Shortlist card sits in the Overview's "Market & Opportunities" section, which starts closed: opened on camera (`a`) or in a reload check (`fast`). */
async function openShortlist(a, fast = false) {
  const card = a.locator("#shortlist");
  if (!(await card.isVisible().catch(() => false))) {
    const head = a.getByRole("button", { name: /Market & Opportunities/ }).first();
    if (fast) await head.click(); else await click(a, head, "Market & Opportunities");
  }
  await card.waitFor();
  return card;
}
/** The bell of a page: its label says how many notices are unread. */
const bell = p => p.getByRole("button", { name: /^Notifications/ }).first();

try {
  // Pre-flight (AC 1): sign in, then refuse a GHL sync that is on or a missing setting, and choose the lead, before anything is written.
  await signIn(ctx.admin, EMAILS.admin, STAFF_PASS);
  await signIn(ctx.closer, EMAILS.closer, STAFF_PASS);
  await signIn(ctx.editor, EMAILS.editor, STAFF_PASS);
  await ghlGuard();
  if (!CLEANUP) {
    settingsGuard();
    if (!RESUME) {
      // The teardown deletes the player's account: refuse an address that already has one, so only an account this run made can ever be a target.
      if (sql(`SELECT count(*) AS n FROM account WHERE lower(email) = '${PLAYER_EMAIL.toLowerCase().replace(/'/g, "")}'`)[0].n > 0) throw new Error(`${PLAYER_EMAIL} already has an account on staging: use a fresh PLAYER_EMAIL.`);
      state.emailFreeAtStart = true;
      const lead = await findLead(); leadGuard(lead); state.leadId = lead.id; state.leadMatchEmail = lead.email; save();
    }
    if (RESUME && FROM >= PHASES.indexOf("password")) await signIn(ctx.player, PLAYER_EMAIL, PLAYER_PASS).catch(() => {});
    console.error(`pre-flight ok: staging ${state.version}, GHL sync off, settings on, lead chosen, ${state.protectedTables.length} protected table(s)`);
  }

  // 1. Closer setup: the closer finds the test lead in GHL (read-only), the form fills from it, the email is overwritten with a throwaway one, and the plan is a split EUR plan.
  await run("closer", async () => {
    const p = closer;
    await go(p, "/onboarding");
    // The form keeps a draft on the device (#705): start from a blank form, not from an earlier run's answers.
    if (await shows(p, /earlier answers were restored/)) { await p.evaluate(() => localStorage.clear()); await go(p, "/onboarding"); }
    await p.evaluate(() => scrollTo(0, 0));
    await focus(p, portal("/onboarding", "Onboard player · FUTXPERFORM"));
    step(1, "Closer", "Register the player on the call: find the lead in GHL, the form fills in, a split EUR plan, the letter fields");
    await hover(p, p.locator("h1").first(), "Onboard player", 1000);
    await hoverIf(p, p.getByText("Details being entered").first(), "Journey tracker", 600);
    expect("the form has no Nationality input (#658)", (await p.locator('[name=nationality], label:has-text("Nationality")').count()) === 0);
    // The lead lookup (#648 to #650): typed like the closer would, the match list, a pick, and the fill from GHL and the pre-call form. The lead is a test lead (findLead refuses any other).
    const search = p.locator("input[name=leadSearch]");
    await hover(p, search, "Lead lookup", 900);
    await click(p, search, "Find the lead");
    const t0 = rel(); await p.keyboard.type(LEAD_QUERY, { delay: 70 }); typing.push({ label: "Lead search", tStart: t0, tEnd: rel() });
    await wait("lead search", () => p.getByRole("option").first().waitFor({ timeout: 60000 }));
    const listed = await p.getByRole("option").count();
    expect("the GHL lead search lists a match", listed > 0, `${listed} listed`);
    // Checked before an option is hovered or picked: every option is a test lead, and the first is the lead the pre-flight chose.
    const optionTexts = await p.getByRole("option").allInnerTexts();
    expect("every match on screen is a test lead", optionTexts.every(text => (text.match(/[^\s@]+@[^\s@]+/g) ?? []).every(isTestAddress) && /@example\.test|chpecson\+/i.test(text)), `${optionTexts.length} options`);
    expect("the first match is the lead the pre-flight chose", !state.leadMatchEmail || optionTexts[0].toLowerCase().includes(state.leadMatchEmail.toLowerCase()));
    await hover(p, p.getByRole("option").first(), "Lead found", 1700);
    await click(p, p.getByRole("option").first(), "Pick the lead");
    await wait("prefill", () => p.getByText(/^Filled from /).first().waitFor({ timeout: 90000 }));
    await hover(p, p.getByText(/^Filled from /).first(), "Filled from the lead", 1800);
    await hoverIf(p, p.getByRole("list", { name: "Player details" }).or(p.locator('[aria-label="Player details"]')).first(), "Player details from the lead", 1400);
    // Issue #705: the player's contact details sit in the "Edit player details" modal; the page shows their summary.
    await click(p, p.locator("#contact").getByRole("button", { name: "Edit", exact: true }), "Edit player details");
    const m = p.getByRole("dialog", { name: "Edit player details" });
    await m.waitFor();
    state.first = (await m.locator("input[name=firstName]").inputValue()).trim(); state.last = (await m.locator("input[name=lastName]").inputValue()).trim();
    state.leadEmail = (await m.locator("input[name=playerEmail]").inputValue()).trim(); save();
    expect("the prefilled lead is a test lead", isTestAddress(state.leadEmail));
    expect("the lead's name and email filled in the form", !!state.first && !!state.last && state.leadEmail.includes("@"), `${state.first ? "first " : ""}${state.last ? "last " : ""}${state.leadEmail ? "email" : ""}`);
    await hover(p, m.locator("input[name=firstName]"), "First name from the lead", 700);
    await hover(p, m.locator("input[name=lastName]"), "Last name from the lead", 600);
    // Decision 3: the closer overwrites the lead's address with a fresh throwaway one before Save, and the picked lead stays.
    await type(p, m.locator("input[name=playerEmail]"), PLAYER_EMAIL, "Throwaway email");
    await hoverIf(p, m.getByText("Editing the email keeps the picked lead.").first(), "Keeps the picked lead", 1500);
    tempo = 0.5;
    if (!(await m.locator("input[name=whatsapp_national]").inputValue()).trim()) {
      await click(p, m.locator("button.phone-country").first(), "WhatsApp country"); await pause(300);
      await p.keyboard.type(PLAYER.country, { delay: 30 }); await pause(300);
      await click(p, p.locator(`button.phone-country-option[aria-label^="${PLAYER.country} "]`).first(), PLAYER.country);
      tempo = 1; await type(p, m.locator("input[name=whatsapp_national]"), PLAYER.whatsapp, "WhatsApp"); tempo = 0.5;
    } else await hover(p, m.locator("input[name=whatsapp_national]"), "WhatsApp from the lead", 700);
    // The player lives in the Philippines (the lead's form says Cyprus): the closer corrects it on the call, which also keeps the EU home question honest.
    if (!(await value(p, "country")).match(new RegExp(`^${PLAYER.countryCode}$`, "i"))) await choose(p, "country", PLAYER.country, "Country", true); else await hover(p, await trigger(p, "country"), "Country from the lead", 600);
    const dob = m.locator("button:has(.ds-date-picker__value)").first();
    if (emptyText(await dob.innerText())) await pickDate(p, dob, "2004-05-14", "Date of birth"); else await hover(p, dob, "Date of birth from the lead", 700);
    tempo = 1;
    await click(p, m.getByRole("button", { name: "Save changes" }), "Save player details");
    await m.waitFor({ state: "hidden" });
    await hover(p, p.locator('[aria-label="Player details"]').first(), "Player details", 1000);
    tempo = 0.5;
    if (emptyText(await p.locator("button#passports").first().innerText())) { await pickValues(p, "button#passports", [PLAYER.countryCode], "Passports", PLAYER.country); await p.keyboard.press("Escape"); await pause(300); }
    else await hover(p, p.locator("button#passports").first(), "Passports from the lead", 600);
    tempo = 1;
    const st = p.locator("#contact").getByRole("button", { name: /^ST\b/ }).first();
    if ((await st.getAttribute("aria-pressed")) !== "true") await click(p, st, "Position: ST"); else await hover(p, st, "Position from the lead", 700);
    tempo = 0.5;
    await choice(p, "package", "Two Window", "Program");
    await ensureSelect(p, "priceRowId", "€2,500 in full, or €1,600 + €1,000", "Price Book price");
    await choice(p, "paymentOption", "Split", "Split payment");
    await hoverIf(p, p.getByText(/The player picks the second payment date in their portal/).first(), "Player picks the second date", 1800);
    await choice(p, "expiryPreset", "7 days", "Offer expiry");
    await choice(p, "euHome", "No", "VAT question");
    await ensureSelect(p, "currency", "EUR", "Currency");
    await hoverIf(p, p.getByText("Player is paying").first(), "Payer", 600);
    // Issue #686: the optional, collapsed Billing details under the payer; the invoice details screen fills from it first.
    tempo = 1;
    const billing = p.locator("details.form-disclosure").filter({ has: p.locator("summary", { hasText: /^Billing details/ }) }).first();
    if (!(await billing.evaluate(d => d.open))) await click(p, billing.locator("summary"), "Billing details");
    else await hover(p, billing.locator("summary"), "Billing details", 900);
    await hoverIf(p, billing.getByText(/^The payer sees this address/).first(), "Billing details help", 1200);
    tempo = 0.5;
    await type(p, billing.locator(`input[name=billingStreet]`), BILLING.street, "Billing street");
    await type(p, billing.locator(`input[name=billingCity]`), BILLING.city, "Billing city");
    await type(p, billing.locator(`input[name=billingPostcode]`), BILLING.postcode, "Billing postcode");
    await choose(p, "billingCountry", PLAYER.country, "Billing country", true);
    tempo = 1;
    await hover(p, billing, "Billing details filled", 1200);
    tempo = 0.5;
    await choice(p, "commitment", "Committed Two Window", "Commitment");
    await choice(p, "window1", "Summer 2027", "Window 1");
    await choice(p, "window1Level", "Semi pro", "Window 1 level");
    await choice(p, "window2Months", "6 months later", "Window 2 timing");
    await choice(p, "window2Level", "Low pro", "Window 2 level");
    // The why lines are picked for the windows (#705); the closer only reads them.
    await wait("why lines", () => p.waitForFunction(() => !/Choose the (window|timing) first/.test(document.querySelector("#pathway")?.textContent ?? ""), null, { timeout: 15000 }));
    tempo = 1;
    await hoverIf(p, p.getByText(/^Why window 1:/).first(), "Why window 1", 900);
    await hoverIf(p, p.getByText(/^Why window 2:/).first(), "Why window 2", 700);
    tempo = 0.5;
    await choice(p, "playingLevel", "Amateur", "Current level");
    await choice(p, "goalMove", "Sign my first paid contract", "The move");
    const purpose = p.locator("input[name=goalPurposes]").first();
    if (!(await p.locator("input[name=goalPurposes]:checked").count())) await tick(p, purpose, "What it's for");
    for (const v of ["scandinavia", "central_europe"]) await tick(p, p.locator(`input[name=targetRegions][value="${v}"]`), `Region: ${v}`);
    for (const v of ["no_mens_minutes", "weak_video"]) await tick(p, p.locator(`input[name=struggles][value="${v}"]`), `Struggle: ${v}`);
    tempo = 1;
    // The letter's copy and route sit in the "Edit acceptance letter & route" modal.
    await click(p, p.getByRole("button", { name: "Edit copy & route" }), "Edit copy & route");
    const lm = p.getByRole("dialog", { name: "Edit acceptance letter & route" });
    await lm.waitFor();
    await wait("letter opening", () => p.waitForFunction(() => (document.querySelector("[role=dialog] textarea[name=letterOpening]")?.value || "").length > 40, null, { timeout: 20000 }));
    await hover(p, lm.locator("textarea[name=letterOpening]"), "Letter opening", 1400);
    tempo = 0.5;
    if (!(await value(p, "route"))) await chooseNth(p, "route", 0, "Route"); else await hover(p, await trigger(p, "route"), "Suggested route", 700);
    if ((await value(p, "targetCountry")) === "") await choose(p, "targetCountry", "Germany", "Target country", true);
    const storyId = await p.locator("select[name=caseStudy]").getAttribute("id");
    await wait("case studies", () => p.waitForFunction(i => !document.getElementById(`${i}-trigger`)?.disabled, storyId));
    if (!(await value(p, "caseStudy"))) await chooseNth(p, "caseStudy", 0, "Case study"); else await hover(p, await trigger(p, "caseStudy"), "Case study", 600);
    if (!(await lm.locator("textarea[name=pathway]").inputValue()).trim()) await type(p, lm.locator("textarea[name=pathway]"), "Semi-pro minutes first, then a step up six months later.", "Why this pathway");
    else await hover(p, lm.locator("textarea[name=pathway]"), "Why this pathway", 600);
    tempo = 1;
    await click(p, lm.getByRole("button", { name: "Save changes" }), "Save letter copy");
    await lm.waitFor({ state: "hidden" });
    await tick(p, p.locator("input[name=routeConfirmed]"), "Route confirmed");
    await tick(p, p.locator("input[name=consent]"), "Consent");
    tempo = 1;
    if (process.env.REHEARSE) {
      // Rehearsal: every write from the closer page is aborted and the save shows what the form refuses; nothing reaches staging.
      await p.route(() => true, route => { const q = route.request(); if (q.method() === "GET") return route.continue(); console.error("REHEARSE aborted:", q.method(), q.url().replace(B, ""), (q.postData() || "").length, "bytes"); return route.abort(); });
      await click(p, p.getByRole("button", { name: "Save registration" }), "Save registration (rehearsal)"); await sleep(5000);
      const notes = await p.evaluate(() => [...document.querySelectorAll('[role=alert], [aria-invalid=true], .ds-field__error, .fxp-field__error, [class*=error]')].map(e => `${e.tagName}#${e.id || e.getAttribute("name") || ""}: ${(e.textContent || "").trim().slice(0, 160)}`).filter(Boolean));
      await p.screenshot({ path: path.join(SHOTS, "rehearse-save.png") });
      console.error("REHEARSE save notes:", JSON.stringify(notes, null, 1));
      throw new Error("rehearsal: stopped before the save");
    }
    await click(p, p.getByRole("button", { name: "Save registration" }), "Save registration");
    await wait("save", async () => {
      await p.waitForURL(u => /^\/closers\/.+/.test(u.pathname), { timeout: 120000 }).catch(async e => {
        const notes = await p.evaluate(() => [...document.querySelectorAll("[role=alert], [aria-invalid=true]")].map(x => (x.textContent || x.getAttribute("name") || "").trim().slice(0, 160)).filter(Boolean)).catch(() => []);
        throw new Error(`the save did not open the registration (${notes.join(" | ") || "no message on the page"}): ${e.message.split("\n")[0]}`);
      });
      await settle(p, 1200);
      state.id = decodeURIComponent(new URL(p.url()).pathname.split("/").pop()); save();
      for (let i = 0; i < 40; i++) {
        const r = sql(`SELECT p.reference, p.invite_link IS NOT NULL AS inv, p.letter_snapshot_json IS NOT NULL AS snap, s.ghl_contact_id AS cid FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id WHERE p.submission_id = '${state.id}'`)[0];
        if (r?.reference && r.inv && r.snap && r.cid) { state.reference = r.reference; state.contactId = r.cid; save(); break; }
        await sleep(1500);
      }
    });
    if (!state.reference) throw new Error("no plan row with an invite link, a letter snapshot and a contact ID");
    setChrome(`${HOST}${new URL(p.url()).pathname}`, `${NAME()} · FUTXPERFORM`);
    await hover(p, p.getByText("Awaiting payment").first(), "Saved", 1800);
    await hoverIf(p, p.getByText("Registration summary").first(), "Registration summary", 1400);
    // AC 2 and 3: the registration is linked to the GHL lead that was picked, on a split EUR plan of €1,600.00 then €1,000.00 with the second date not chosen yet, the throwaway address on the account.
    const plan = planRow(), mail = sql(`SELECT player_email FROM onboarding_submissions WHERE id = '${state.id}'`)[0]?.player_email;
    // With GHL read-only the portal writes no contact: the registration's own contact id is a local placeholder, and the picked lead is kept on the plan (`lead_contact_id`).
    expect("the plan is linked to the GHL lead that was picked", plan.lead === state.leadId, "lead id differs");
    expect("no contact was created in GHL: the registration holds a skipped placeholder id", /^skip/i.test(plan.cid ?? ""), "contact id is not a placeholder");
    expect("the plan is a split EUR plan: €1,600.00 then €1,000.00", plan.payment_option === "split" && plan.first === 160000 && plan.second === 100000 && plan.cur === "EUR", `${plan.payment_option} ${plan.first}/${plan.second} ${plan.cur}`);
    expect("the second payment date is not chosen yet (the player picks it)", !plan.second_due_picked_at);
    expect("the registration holds the throwaway address, not the lead's", mail?.toLowerCase() === PLAYER_EMAIL.toLowerCase() && mail?.toLowerCase() !== state.leadEmail.toLowerCase());
    expect("the plan has an invite link and a letter snapshot", !!plan.inv && !!plan.snap);
    const bill = sql(`SELECT street, city, postcode, country FROM plan_billing WHERE submission_id = '${state.id}'`)[0] ?? {};
    expect("the closer's Billing details are saved on the plan (plan_billing)", bill.street === BILLING.street && bill.city === BILLING.city && bill.postcode === BILLING.postcode && bill.country === PLAYER.countryCode, Object.keys(bill).filter(k => bill[k]).join(" "));
    await fresh("closer", `/closers/${enc(state.id)}`, async q => { expect("after a reload the registration still shows Awaiting payment", await shows(q, /Awaiting payment/)); });
  });

  // 2. Letter: the email and the PDF.
  await run("letter", async () => {
    startMailServer(); buildMails();
    const pgs = await letterPages();
    expect("the stored Acceptance Letter PDF has pages", pgs.length >= 1, `${pgs.length} pages`);
    expect("the letter email shows the split: €1,600.00 now and €1,000.00 later", /1,600\.00/.test(mails.letter.html) && /1,000\.00/.test(mails.letter.html));
    expect("the letter email carries the set-password button", /accept-invite|set-password|Set your password|Set password/i.test(mails.letter.html));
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
    const account = sql(`SELECT id, status FROM account WHERE lower(email) = '${PLAYER_EMAIL.toLowerCase().replace(/'/g, "")}'`)[0];
    state.accountId = account?.id ?? ""; save();
    expect("the player's account is active with the throwaway address", account?.status === "active", account?.status);
    expect("the player is on Home after setting the password", p.url().includes("/player/home"), p.url().replace(B, ""));
    await fresh("player", "/player/home", async q => { expect("a reload keeps the player signed in on Home", q.url().includes("/player/home") && !(await shows(q, /Sign in/))); });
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

  // 4. Payment: the first of two payments (€1,600.00), the bank details, the second payment date the player picks, the proof, the review.
  const cur = p => p.locator(".pay-wizard__step:not([hidden])"), cont = p => p.locator(".pay-wizard__step:not([hidden]), .pay-wizard__nav").getByRole("button", { name: "Continue" }).first();
  await run("payment", async () => {
    const p = player;
    if (!p.url().includes("/player/home")) await offCamera(() => go(p, "/player/home"));
    await focus(p);
    step(4, "Player", "Payment: the first of two payments, bank details, the second date, proof, review");
    await click(p, p.getByRole("link", { name: /Secure my spot/i }).or(p.getByRole("button", { name: /Secure my spot/i })).first(), "Complete your payment");
    await wait("payment wizard", async () => { await p.locator(".pay-wizard").first().waitFor({ timeout: 30000 }); await settle(p, 800); });
    await hover(p, cur(p).getByText("€1,600.00").first(), "First payment", 1600);
    await hoverIf(p, cur(p).getByText(/then €1,000\.00|Split|First of two/).first(), "Then the second payment", 1100);
    await hoverIf(p, cur(p).getByText("Bank transfer").first(), "How you pay", 700);
    await click(p, cont(p), "Continue"); await pause(900);
    await hover(p, cur(p).locator(".ds-bank__row--reference, .ds-bank__reference").first(), "Payment reference", 1400);
    await hoverIf(p, cur(p).getByText("€1,600.00").first(), "Amount due", 1400);
    const bankRows = await cur(p).locator(".ds-bank__row").all();
    for (const row of bankRows.slice(0, 5)) await hoverIf(p, row, "Bank row", 650);
    // The IBAN on screen is the one the Airwallex Sandbox's EUR account must match (AC 9): read here, compared in globalAccount().
    const rows = await cur(p).locator(".ds-bank__row").allInnerTexts();
    state.iban = (rows.map(t => t.match(/\b[A-Z]{2}\d{2}[A-Z0-9 ]{10,32}\b/)?.[0]).find(Boolean) ?? "").replace(/\s+/g, ""); save();
    expect("the wizard shows the plan's payment reference", await shows(cur(p), new RegExp(state.reference.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&"))), "reference not on screen");
    // Issue #186: the player picks the second payment date, from tomorrow (the offer zone's tomorrow) up to 6 weeks.
    const zone = sql(`SELECT offer_zone FROM payment_plans WHERE submission_id = '${state.id}'`)[0]?.offer_zone || "UTC";
    state.secondDue = dayIn(zone, 1); save();
    await hover(p, p.locator('label:has-text("Second payment date")').first().or(p.getByText("Second payment date *").first()), "Second payment date", 1400);
    await pickSecondDate(p, state.secondDue);
    await hoverIf(p, p.getByText(/Pay €1,000\.00 by this date/).first(), "Pay by this date", 1200);
    await hover(p, cur(p).locator(".upload-zone").or(cur(p).getByText(/Drag your proof here/)).first(), "Upload proof", 700);
    await cur(p).locator("input[type=file]").first().setInputFiles(path.join(HERE, "proof.png")); await pause(1100);
    await hoverIf(p, cur(p).getByText("proof.png").first(), "proof.png", 900);
    await click(p, cont(p), "Continue"); await pause(900);
    const rv = p.locator(".pay-review");
    for (const sec of (await rv.locator(".pay-review__section").all()).slice(0, 4)) await hoverIf(p, sec, "Review row", 650);
    await hoverIf(p, rv.getByText(/Second payment/).first(), "Second payment on review", 1300);
    await hover(p, rv.locator(".pay-review__total").first(), "You send", 1200);
    expect("nothing is sent yet: no payment row holds a proof", sql(`SELECT count(*) AS n FROM plan_payments WHERE submission_id = '${state.id}' AND uploaded_at IS NOT NULL`)[0].n === 0);
  });

  // 5. Proof sent: the tick, Send proof, the invoice details, then CV and footage open at once; staff see Waiting for funds later.
  await run("proof", async () => {
    const p = player; await focus(p);
    step(5, "Player", "Proof sent: invoice details, then CV and footage open at once");
    await tick(p, p.locator("input[name=sentTick]"), "I sent and agree"); await pause(800);
    await click(p, p.getByRole("button", { name: /I have paid|Send proof/i }), "I have paid");
    await wait("send proof", async () => { await p.locator("input[name=confirm]").waitFor({ timeout: 45000 }); await settle(p, 800); });
    await hover(p, p.getByRole("heading", { name: /invoice details|Confirmed Payment Invoice/i }).first(), "Invoice screen", 1700);
    // Issue #686: every field is known (the closer's Billing details fill the address, "from your call"), so the screen opens on a short summary with the confirm box unticked.
    const grid = p.locator('dl[aria-label="Your invoice details"]').first(), box = p.locator(".ds-summary-grid").filter({ has: grid }).first();
    expect("the invoice screen opens on the short summary, not the full form", await grid.isVisible() && !(await p.locator("input[name=street]").count()));
    expect("the summary shows the closer's address, tagged from your call", await grid.getByText(BILLING.street).first().isVisible() && await grid.getByText("from your call").first().isVisible());
    expect("the confirm box is not ticked for the payer", !(await p.locator("input[name=confirm]").isChecked()));
    await hoverIf(p, p.getByText(/^We filled in your details/).first(), "We filled in your details", 1200);
    await hover(p, box, "Invoice summary", 1800);
    await hoverIf(p, grid.getByText("from your call").first(), "From your call", 1400);
    await hoverIf(p, box.getByRole("button", { name: /Edit/ }).first(), "Invoice Edit link", 900);
    await tick(p, p.locator("input[name=confirm]"), "Confirm invoice details");
    if (await p.locator("input[name=terms]").count()) await tick(p, p.locator("input[name=terms]"), "Terms of Service");
    await click(p, p.getByRole("button", { name: /Save my invoice details|Generate my invoice/i }), "Save invoice details");
    await wait("invoice saved", async () => { await p.locator("input[name=confirm]").waitFor({ state: "detached", timeout: 45000 }); await settle(p, 1000); });
    const inv = sql(`SELECT street, city, postcode, country FROM invoice_details WHERE submission_id = '${state.id}'`)[0] ?? {};
    expect("the invoice details hold the closer's Billing details", inv.street === BILLING.street && inv.city === BILLING.city && inv.postcode === BILLING.postcode && inv.country === PLAYER.countryCode, Object.keys(inv).filter(k => inv[k]).join(" "));
    // AC 4: the proof is in, the second date the player picked is on the plan, and the plan waits for the funds.
    const sent = planRow(), first = payments()[0], proofRow = sql(`SELECT seq, uploaded_at FROM plan_payments WHERE submission_id = '${state.id}' ORDER BY seq`);
    expect("the plan is Proof uploaded", sent.status === "proof_uploaded", sent.status);
    expect("the player's proof of Payment 1 is stored", proofRow.some(r => r.seq === 1 && r.uploaded_at), JSON.stringify(proofRow.map(r => r.seq)));
    expect(`the second payment date the player picked (${state.secondDue}) is on the plan`, sent.split_due_date === state.secondDue && !!sent.second_due_picked_at, `${sent.split_due_date}`);
    expect("no payment is recorded yet and Funds received is not set", !sent.funds_received_at && !first);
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
    // Issue #622: Height and Weight are numbers in a unit box (cm, kg); the form stores "<cm> cm" and "<kg> kg", and Send to team needs both.
    if (!(await val('[name="personal.height"]'))) await type(p, p.locator('[name="personal.height"]'), "181", "Height");
    if (!(await val('[name="personal.weight"]'))) await type(p, p.locator('[name="personal.weight"]'), "74", "Weight");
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
    expect("the CV is For Review in the database", cvStatus() === "for_review", cvStatus());
    state.photoKeys = sql(`SELECT public_photo_key AS k FROM player_cv_answers WHERE contact_id = '${state.contactId}' AND public_photo_key IS NOT NULL`).map(r => r.k); save();
    await fresh("player", "/player/home?step=cv", async q => { expect("after a reload the CV is still generated and with the team", await shows(q, /has been generated/)); });
  });

  // 6 (cont.). CV Review: the CV is in and the admin can already work on it with the generator (#675). Only the player's Approve waits for the funds (#366), which the bell phase shows.
  await run("cvreview", async () => {
    const a = admin;
    await offCamera(() => go(a, "/cv-review"));
    await focus(a, portal("/cv-review", "CV Review · FUTXPERFORM"));
    role("Admin", "CV Review: the CV is in, and the admin opens it with the generator");
    const row = a.getByRole("link", { name: NAME(), exact: true }).first();
    await hover(a, row, "CV Review queue", 1300);
    await click(a, row, "Open the CV");
    await wait("cv detail", async () => { await a.waitForURL(u => /\/cv-review\/.+/.test(u.pathname)); await settle(a, 900); });
    setChrome(`${HOST}${new URL(a.url()).pathname}`, `CV Review · ${NAME()}`);
    // Issue #695: one "Generate & Upload CV" card: the CV Generator link (Copy, Open) and the PDF upload.
    await hover(a, a.getByRole("heading", { name: "Generate & Upload CV" }).first(), "Next step", 1500);
    await hoverIf(a, a.locator(".cv-review__link").first(), "Open CV Generator", 1800);
    await hoverIf(a, a.getByText("Upload generated PDF").first(), "Upload generated PDF", 1200);
    expect("the admin sees the CV Generator link and the PDF upload while the funds are still out", await shows(a, /CV Generator link/) && await shows(a, /Upload generated PDF/));
    expect("the funds are not in yet: Funds received is not set", !planRow().funds_received_at);
  });

  // 7. Payment 1 (AC 4 and 9): a simulated EUR deposit in the Airwallex Sandbox with the plan's payment reference. Staging's own `deposit.settled` webhook records it and sets Funds received; nobody ticks it by hand.
  const untilFunds = async (max = 90) => { for (let i = 0; i < max / 3; i++) { if (planRow().funds_received_at) return true; await sleep(3000); } return false; };
  await run("pay1", async () => {
    const a = admin;
    await offCamera(() => go(a, approvals()));
    await focus(a, portal(approvals(), "Approvals · FUTXPERFORM"));
    step(7, "Admin", `Payment 1: €1,600.00 reaches the bank, reference ${state.reference}, and the portal records it by itself`);
    await hover(a, a.locator("h1").first(), "Approvals before", 1200);
    await hoverIf(a, a.getByText(/Amount due now/).first(), "Amount due now", 1400);
    await hoverIf(a, a.getByText(/^Next action$/i).first().locator("xpath=.."), "Funds not received yet", 1500);
    const before = planRow();
    // A resume after the deposit was recorded films the review again; the check before the deposit belongs to the first pass.
    if (!payments().some(r => r.seq === 1 && r.source === "airwallex")) expect("before the deposit the plan is Proof uploaded and Funds received is not set", before.status === "proof_uploaded" && !before.funds_received_at, before.status);
    // Off camera: the sandbox call and staging's webhook (up to 18 minutes). Only api-demo.airwallex.com is ever called.
    const { row, depositId } = await offCamera(() => simulateAndSettle(1, before.first));
    expect("payment 1 is recorded as an Airwallex deposit of €1,600.00 in EUR", row.source === "airwallex" && row.amount_minor === before.first && row.currency === "EUR", `${row.source} ${row.amount_minor} ${row.currency}`);
    expect("staging set Funds received by itself", await untilFunds(), "funds_received_at is still empty");
    const after = planRow();
    // Fully paid is when club outreach starts (`club_outreach_started_at`); `paid_in_full_at` is only the player's "I paid in full" choice for a split (#178).
    expect("the plan is not fully paid yet (a second payment is due): club outreach has not started", !after.club_outreach_started_at, after.status);
    state.pay1 = { depositId, status: after.status, fundsReceivedAt: after.funds_received_at }; save();
    await offCamera(() => go(a, approvals()));
    await focus(a, portal(approvals(), "Approvals · FUTXPERFORM"));
    role("Admin", "Payment 1 recorded by the Airwallex webhook: Funds received");
    // The scannable review (#656, #690): the Funds received chip, the amount still due with the date the player picked, then the Airwallex line in the Activity history.
    await hover(a, a.getByText("Funds received", { exact: true }).first(), "First payment received", 1800);
    await hover(a, a.getByText("Amount still due").first().locator("xpath=.."), "€1,000.00 still due", 1800);
    await click(a, a.locator("main").getByRole("navigation", { name: "Sections" }).filter({ hasText: "Payment" }).getByText("Activity").first(), "Activity");
    const search = a.getByPlaceholder("Search events");
    await type(a, search, "Airwallex", "Search the Activity history");
    await wait("airwallex line", () => a.locator("strong").filter({ hasText: /^Airwallex payment$/ }).first().waitFor({ timeout: 15000 }));
    await hover(a, a.locator("strong").filter({ hasText: /^Airwallex payment$/ }).first().locator("xpath=.."), "Airwallex payment", 2200);
    await fresh("admin", approvals(), async q => {
      expect("after a reload the approval shows Funds received", await shows(q, /^Funds received$/));
      expect("after a reload the approval still shows the remaining €1,000.00 as Amount still due", await shows(q, /^Amount still due$/) && await shows(q, /€1,000\.00/));
      await q.getByPlaceholder("Search events").fill("Airwallex"); await sleep(800);
      expect("after a reload the activity lists the Airwallex payment", (await q.locator("strong").filter({ hasText: /^Airwallex payment$/ }).count()) > 0);
    });
  });

  // 9. You're in: the email, then the player's screen.
  await run("youre", async () => {
    step(8, "Email", "You're in: the email, then the portal");
    if (!mails) { startMailServer(); buildMails(); }
    expect("the You're in email names the plan's payment reference", mails.youre.html.includes(state.reference), mails.youre.subject);
    await showMail("youre", "FUTXPERFORM-Welcome-Pack.pdf", { url: "mail.example.test/inbox", title: "Inbox · You're in" });
    const p = player; await focus(p);
    role("Player", "You're in, with the next two business days");
    await wait("home", () => go(p, "/player/home"));
    const yi = p.getByText(/You're in,/i).first();
    if (!(await yi.count())) await wait("step", () => go(p, "/player/home?step=onboarding"));
    await hover(p, p.getByText(/You're in,/i).first(), "You're in screen", 2200);
    await hoverIf(p, p.getByRole("heading", { name: /next 2 business days/i }), "Next 2 business days", 1800);
  });

  // 9. CV Generator (#675, #653 to #655): the admin's generator link holds the player's answers, the CV is made in the browser (the page is the production website's, loaded to fill from the link and to export the PDF), uploaded, and sent to the player.
  const cvUntil = async (want, max = 60) => { for (let i = 0; i < max / 3; i++) { if (cvStatus() === want) return; await sleep(3000); } throw new Error(`the CV did not reach ${want} (it is ${cvStatus()})`); };
  const notices = kind => sql(`SELECT count(*) AS n FROM notifications WHERE account_id = '${state.accountId}' AND kind = '${kind}'`)[0].n;
  const generatorUrl = async a => { const url = await a.locator(".cv-review__link input[readonly]").first().inputValue(); if (!url.startsWith("https://futxperform.com/pages/admin-cv-generator-2026?cv=")) throw new Error("the CV Generator link is not the generator page of the website"); return url; };
  // The player's change request, made in the generator (it keeps its form in the tab and the browser's own storage only): a shorter About me and the second club.
  const SHORT_ABOUT = "I am a striker who attacks the near post and presses from the front.", SECOND_CLUB = { name: "Paphos Rovers FC", country: "Cyprus, amateur league", years: "2019 to 2022" };
  async function reviseCv(g) {
    const summary = g.locator('textarea[data-bind="summary"]').first();
    await type(g, summary, SHORT_ABOUT, "Shorter About me");
    await click(g, g.locator('[data-action="add-club"]').first(), "Add a club"); await pause(500);
    for (const field of ["name", "country", "years"]) await type(g, g.locator(`[data-club-field="${field}"]`).last(), SECOND_CLUB[field], `Second club ${field}`);
    await hover(g, g.locator("#fxpPreviewClubs").first(), "Revised CV preview", 1800);
    const preview = await g.evaluate(() => ({ about: document.querySelector("#fxpPreviewSummary")?.textContent.trim(), clubs: document.querySelector("#fxpPreviewClubs")?.textContent ?? "" }));
    expect("the revised CV has the shorter About me", preview.about === SHORT_ABOUT, preview.about?.slice(0, 80));
    expect("the revised CV lists the second club", preview.clubs.includes(SECOND_CLUB.name) && preview.clubs.includes(SECOND_CLUB.years));
  }
  async function uploadCv(a, file, label) {
    await a.locator("input[type=file]").first().setInputFiles(file); await pause(900);
    await click(a, a.getByRole("button", { name: "Upload PDF" }), label);
    await wait("cv upload", () => cvUntil("ready_for_player", 90));
    await hover(a, a.getByText(/Sent to Player/).first(), "Sent to Player", 1700);
  }
  await run("generator", async () => {
    const a = admin, file = path.join(CV_DIR, "cv-1.pdf");
    await offCamera(() => go(a, "/cv-review"));
    await focus(a, portal("/cv-review", "CV Review · FUTXPERFORM"));
    step(9, "Admin", "CV Review: the generator link holds the player's answers, the CV is made in the browser and sent to the player");
    const row = a.getByRole("link", { name: NAME(), exact: true }).first();
    await hover(a, row, "CV Review queue", 1200);
    await click(a, row, "Open the CV");
    await wait("cv detail", async () => { await a.waitForURL(u => /\/cv-review\/.+/.test(u.pathname)); await settle(a, 900); });
    setChrome(`${HOST}${new URL(a.url()).pathname}`, `CV Review · ${NAME()}`);
    expect("the CV is For Review with the funds in, so the admin can work on it", cvStatus() === "for_review", cvStatus());
    await hoverIf(a, a.getByRole("heading", { name: "Generate & Upload CV" }).first(), "CV Generator steps", 1400);
    await hoverIf(a, a.locator(".cv-review__link").first(), "CV Generator link", 1800);
    const url = await generatorUrl(a);
    await exportCv(a, url, file);
    await focus(a, portal(new URL(a.url()).pathname, `CV Review · ${NAME()}`));
    await uploadCv(a, file, "Upload PDF");
    expect("the PDF is stored and the CV is Sent to Player", !!sql(`SELECT file_key FROM player_cvs WHERE contact_id = '${state.contactId}'`)[0]?.file_key && cvStatus() === "ready_for_player");
    expect("the player got a bell notice and the CV is ready", notices("cv_ready") === 1, `${notices("cv_ready")} notices`);
    await fresh("admin", `/cv-review/${enc(state.contactId)}`, async q => { expect("after a reload the CV shows Sent to Player", await shows(q, /Sent to Player/)); });
  });

  // 10. The bell and the change request (#654, #655): the player is told, asks for a change, the admin revises, the player approves. The hosted CV link then works.
  await run("bell", async () => {
    const p = player, a = admin;
    // Before the profile is live the bell sits in the top bar of Messages only (#563), so the player opens it there.
    await offCamera(() => go(p, "/player/messages"));
    await focus(p);
    step(10, "Player", "The bell says the CV is ready, the player asks for a change, the revised CV arrives, the player approves it");
    await hover(p, bell(p), "The bell: 1 unread", 1500);
    await click(p, bell(p), "Open the bell"); await pause(700);
    await hover(p, p.getByText("Your CV is ready to review").first(), "Your CV is ready to review", 1900);
    await click(p, p.getByText("Your CV is ready to review").first(), "Open the notice");
    await wait("cv step", async () => { await p.waitForURL(/step=cv/, { timeout: 20000 }); await settle(p, 900); });
    await hover(p, p.getByText(/Your CV is ready\. Have a look/).first(), "Your CV is ready", 1500);
    await hoverIf(p, p.getByRole("link", { name: /Open my CV/ }).or(p.getByRole("button", { name: /Open my CV/ })).first(), "Open my CV", 1200);
    await click(p, p.getByRole("button", { name: "Ask for a change" }), "Ask for a change");
    const ask = p.getByRole("dialog").last();
    await type(p, ask.getByLabel("What should change?"), "Please add my second club to the history and make the About me shorter.", "What should change");
    await click(p, ask.getByRole("button", { name: "Send" }), "Send the change request");
    await wait("change request", () => cvUntil("revision_requested", 60));
    expect("the CV is For Revision with the player's note", cvStatus() === "revision_requested", cvStatus());
    await hoverIf(p, p.getByText(/With the team/).first(), "With the team", 1400);
    // The admin: the bell and the note, then the revised PDF out of the generator.
    await offCamera(() => go(a, `/cv-review/${enc(state.contactId)}`));
    await focus(a, portal(`/cv-review/${enc(state.contactId)}`, `CV Review · ${NAME()}`));
    role("Admin", "The player asked for a change: the admin revises the CV and sends it again");
    await hover(a, a.getByText("The player asked for a change").first(), "The player asked for a change", 2400);
    await hoverIf(a, a.getByText(/make the About me shorter/).first(), "The player's note", 1600);
    const url = await generatorUrl(a), file = path.join(CV_DIR, "cv-2.pdf");
    await exportCv(a, url, file, reviseCv);
    const digest = f => pdfContentDigest(fs.readFileSync(f));
    expect("the revised PDF's content is not the first PDF's", digest(file) !== digest(path.join(CV_DIR, "cv-1.pdf")));
    await focus(a, portal(new URL(a.url()).pathname, `CV Review · ${NAME()}`));
    await uploadCv(a, file, "Upload the revised PDF");
    expect("the player got the revised-CV notice", notices("cv_revised") === 1, `${notices("cv_revised")} notices`);
    // The player approves.
    await offCamera(() => go(p, "/player/messages"));
    await focus(p);
    role("Player", "The revised CV arrives in the bell and the player approves it");
    await hover(p, bell(p), "The bell: the revised CV", 1300);
    await click(p, bell(p), "Open the bell"); await pause(700);
    await hover(p, p.getByText("Your revised CV is ready").first(), "Your revised CV is ready", 1800);
    await click(p, p.getByText("Your revised CV is ready").first(), "Open the notice");
    await wait("cv step", async () => { await p.waitForURL(/step=cv/, { timeout: 20000 }); await settle(p, 900); });
    await click(p, p.getByRole("button", { name: "Approve", exact: true }), "Approve the CV");
    await wait("approved", () => cvUntil("approved", 60));
    await hover(p, p.getByRole("link", { name: /Open CV/ }).or(p.getByRole("button", { name: /Open CV/ })).first(), "CV approved", 1800);
    // The player's own approval sends the approval email, not a bell notice (lib/cv.ts CV_RULES); only staff approvals add one.
    expect("the CV is Approved", cvStatus() === "approved", cvStatus());
    const hosted = await ctx.player.request.get(`${B}/cv/${enc(state.contactId)}`, { headers: GET_H });
    expect("the hosted CV link answers", hosted.status() === 200, `status ${hosted.status()}`);
    await fresh("player", "/player/home?step=cv", async q => { expect("after a reload the CV is still Approved", await shows(q, /Open CV/) && !(await shows(q, /Ask for a change/))); });
  });

  const footageKit = p => ({
    part: () => p.locator(".footage-wizard__part:not([hidden])"),
    next: label => p.locator(".footage-form__send").getByRole("button", { name: label }),
    quiet: label => wait(label, async () => { await p.waitForFunction(() => !document.querySelector(".footage-wizard__part:not([hidden]) .ds-file-slot__bar"), null, { timeout: 300000 }); await sleep(400); }),
  });
  const STAMPS = ["0:05 - 0:20 Run in behind, 0:40 - 0:55 Near-post header", "0:10 - 0:25 Hold-up play, 0:45 - 1:00 Finish"];

  // 11. Footage: the filming guide gate, the running total to 2:00, the label from the CV, In review; the Videos card is ready for the admin (the funds are in).
  await run("footage", async () => {
    const p = player;
    await offCamera(() => ensureFilmingGuide());
    await focus(p);
    step(11, "Player", "Footage: the filming guide, two clips past 2:00, the label from the CV");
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
    expect("the filming guide gate is shown before the clips", gate);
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

  // 7 (cont.). The on-screen label from the CV, Review and send, In review; the Videos card waits for funds. A resume here (the guide counts as watched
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
    await click(p, next(/Send for review/i), "Send for review");
    await wait("send footage", async () => { await p.getByText("In review", { exact: true }).first().waitFor({ timeout: 90000 }); await settle(p, 1000); });
    await hover(p, p.getByText("In review", { exact: true }).first(), "In review", 2000);
    await hoverIf(p, p.getByText("On-screen label").first(), "Label sent", 1300);
  });

  // 11 (cont.). In Videos the footage is in and the admin's Next is open, since the funds are in. Its own checkpoint (the footage is sent once).
  await run("videos", async () => {
    const a = admin;
    await offCamera(() => go(a, "/video"));
    await focus(a, portal("/video", "Videos · FUTXPERFORM"));
    role("Admin", "Videos: the footage is in, and Next is open because the funds are in");
    const card = a.getByRole("button", { name: NAME(), exact: true }).first();
    await hover(a, card, "Videos card", 1100);
    await click(a, card, "Open card");
    const dlg = a.getByRole("dialog").last(); await wait("card", () => dlg.waitFor());
    await hoverIf(a, dlg.getByText(/Watched on/).first(), "Filming guide watched", 1300);
    await hover(a, dlg.getByRole("button", { name: "Next", exact: true }), "Next is open", 2200);
    expect("the footage is In review and the funds are in, so Next is open", videoStatus() === "admin_review", videoStatus());
    await a.keyboard.press("Escape"); await pause(500);
  });

  // 12. Team review: the admin sends the footage to an editor (the CV is approved already, by the player); the editor starts editing.
  await run("review", async () => {
    const a = admin;
    await offCamera(() => go(a, "/video"));
    await focus(a, portal("/video", "Videos · FUTXPERFORM"));
    step(12, "Admin", "Videos: Next sends the footage to an editor, who starts editing");
    const card = a.getByRole("button", { name: NAME(), exact: true }).first();
    await hover(a, card, "Videos card", 1000);
    await click(a, card, "Open card");
    const dlg = a.getByRole("dialog").last(); await wait("card", () => dlg.waitFor());
    await click(a, dlg.getByRole("button", { name: "Next", exact: true }), "Next");
    await wait("assigned", async () => { for (let i = 0; i < 20; i++) { const r = sql(`SELECT v.status, a.email FROM player_videos v LEFT JOIN account a ON a.id = v.assigned_editor_id WHERE v.ghl_contact_id = '${state.contactId}'`)[0]; if (r?.status === "ready_for_editing") { state.editor = r.email === EMAILS.editor ? "demo editor" : "another editor"; save(); break; } await sleep(1500); } });
    expect("the footage is Ready for Editing", videoStatus() === "ready_for_editing", videoStatus());
  });

  // 12 (continued). The footage goes to the demo editor (Change editor when Next picked another one); the editor starts editing.
  await run("assign", async () => {
    const a = admin;
    const who = () => sql(`SELECT v.status, a.email FROM player_videos v LEFT JOIN account a ON a.id = v.assigned_editor_id WHERE v.ghl_contact_id = '${state.contactId}'`)[0] ?? {};
    // Next picks the editor by round robin (#696); the card's Editor menu then hands the footage to the demo editor (it is shown even when the round robin picked them).
    if (!["editing", "final_review", "player_review", "done"].includes(videoStatus())) {
      await offCamera(() => go(a, "/video"));
      await focus(a, portal("/video", "Videos · FUTXPERFORM"));
      role("Admin", "Videos: the footage goes to the demo editor");
      await click(a, a.getByRole("button", { name: NAME(), exact: true }).first(), "Open card");
      const d2 = a.getByRole("dialog").last(); await wait("card", () => d2.waitFor());
      await click(a, d2.getByRole("combobox", { name: "Change editor" }), "Change editor"); await pause(400);
      const demo = a.getByRole("option", { name: /^(FXP )?Demo Editor$/ }).first();
      if (who().email === EMAILS.editor) { await hover(a, demo, "Demo Editor", 900); await a.keyboard.press("Escape"); await pause(300); }
      else {
        await click(a, demo, "Demo Editor"); await pause(400);
        const confirm = d2.locator('button[type="submit"]', { hasText: "Change editor" });
        if (await confirm.count()) await click(a, confirm, "Change editor");
      }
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

  // 13. Editing done: the redesigned Editor Portal (#476): the two-item sidebar, the Editor Task Modal, the final video and the CapCut link, Send for final check; then the
  // admin's Final Check passes it to the player.
  await run("editdone", async () => {
    const e = editor;
    await offCamera(() => go(e, "/video/editing"));
    await focus(e, portal("/video/editing", "Editor's Task Board · FUTXPERFORM"));
    step(13, "Editor", "Editor Portal: the task board, the final video, Send for final check");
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
    // Issue #699: five deliverables before Send for final check: the final video, the CapCut project (a made-up share link), the IG Reel, the IG Thumbnail and the YouTube Cover.
    const attach = async (item, file, label) => {
      if (await ed.getByRole("button", { name: `Remove ${item}` }).count()) return;
      const chooser = e.waitForEvent("filechooser");
      await click(e, ed.getByRole("button", { name: `Choose file for ${item}` }), label);
      await (await chooser).setFiles(file);
      await wait(`${item} upload`, () => ed.getByRole("button", { name: `Remove ${item}` }).waitFor({ timeout: 300000 }));
    };
    await attach("Final video", SAMPLES.final, "Final video");
    await hover(e, ed.getByRole("button", { name: "Remove Final video" }).locator("xpath=ancestor::li[1]"), "Final video uploaded", 1500);
    if (!(await ed.getByRole("button", { name: "Remove CapCut" }).count())) {
      await click(e, ed.getByRole("button", { name: "Link for CapCut" }), "CapCut link");
      const capcut = ed.getByLabel("Paste CapCut share link");
      await type(e, capcut, "https://example.test/capcut/demo-project", "CapCut link");
      await click(e, capcut.locator("xpath=ancestor::form[1]").getByRole("button", { name: "Save" }), "Save CapCut link");
      await wait("capcut", () => ed.getByRole("button", { name: "Remove CapCut" }).waitFor({ timeout: 60000 }));
    }
    tempo = 0.5;
    await attach("IG Reel", SAMPLES.final, "IG Reel");
    await attach("IG Thumbnail", SAMPLES.photos[0], "IG Thumbnail");
    await attach("YouTube Cover", SAMPLES.photos.at(-1), "YouTube Cover");
    tempo = 1;
    expect("all five deliverables are attached", (await ed.getByRole("button", { name: /^Remove (Final video|CapCut|IG Reel|IG Thumbnail|YouTube Cover)$/ }).count()) === 5);
    await click(e, ed.getByRole("button", { name: "Send for final check" }), "Send for final check");
    await wait("final check", () => untilStatus("final_review"));
    await hoverIf(e, ed.getByText("Submitted for final check").first(), "Submitted for final check", 1700);
    await e.keyboard.press("Escape"); await pause(500);
    await wait("board", () => go(e, "/video/editing"));
    }
    await hoverIf(e, e.getByRole("button", { name: NAME(), exact: true }).first(), "Final Check column", 1600);
  });

  // 13 (continued). The admin's Final Check passes the edit to the player.
  await run("finalcheck", async () => {
    const a = admin;
    await offCamera(() => go(a, "/video"));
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

  // 14. Player review: Home's Window ready score (the video is the last row), the final video, Approve video.
  // 13. Profile live: the approval takes the score to 100 and "You are live to clubs" (pack screen 07) shows at once, ONE time per player (the next render claims it as seen),
  // so it is filmed right after the approval, before any other page; then Enter the portal, the live Home, and the editor's card in Done.
  const liveScreen = async p => {
    const done = p.getByText("You are live to clubs").first();
    await done.waitFor({ timeout: 20000 }).catch(() => {});
    if (!await done.count()) return false;
    // On staging 0.186.1 the screen can show for only about a second after Approve video before the video step page reloads in its place: it is filmed while it
    // shows, with Enter the portal when it is still there, else Home opens on camera.
    marker("hover", "You are live"); beat(true);
    await p.waitForFunction(() => !document.body.textContent.includes("You are live to clubs"), null, { timeout: 4000 }).catch(() => {}); beat(false);
    if (await done.count()) { await click(p, p.getByRole("link", { name: /Enter the portal/ }).first(), "Enter the portal"); await wait("live home", () => settle(p, 1000)); }
    else await wait("live home", () => go(p, "/player/home"));
    await p.getByText("Your status").first().waitFor({ timeout: 30000 }).catch(() => {});
    await hoverIf(p, p.getByText("Your status").first(), "Live Home", 1800);
    return true;
  };
  await run("playerreview", async () => {
    const p = player;
    await offCamera(() => go(p, "/player/home"));
    await focus(p);
    step(14, "Player", "Player review: watch the final video, then approve it; the profile goes live");
    await hoverIf(p, p.locator('section[aria-label="Window ready"]').first(), "Window ready score", 2000);
    await hoverIf(p, p.locator('section[aria-label="Window ready"] li, section[aria-label="Window ready"] [class*=row]').filter({ hasText: "Highlights video" }).last(), "Highlights row", 1400);
    await wait("video step", () => go(p, "/player/home?step=video"));
    await hoverIf(p, p.getByText("Ready for your review").first(), "Ready for your review", 1400);
    const tile = p.getByRole("button", { name: /Your final video/ }).first();
    await click(p, tile, "Play the final video");
    marker("hover", "Final video plays"); beat(true); await pause(4500); beat(false);
    if (await p.getByRole("dialog").count()) { await p.keyboard.press("Escape"); await pause(600); }
    // A resume after the approval (the video is done and "You are live to clubs" was shown) has no review left to film.
    if (videoStatus() !== "player_review") state.youAreLive ??= "already seen";
    else {
      await hover(p, p.getByRole("heading", { name: "Your review" }).first(), "Your review", 1400);
      await click(p, p.getByRole("button", { name: "Approve video" }), "Approve video");
      marker("hover", "Video approved");
      state.youAreLive = await liveScreen(p) ? "shown" : "not shown after the approval"; save();
      expect("\"You are live to clubs\" shows right after the approval", state.youAreLive === "shown");
    }
    expect("the video is Done after the player's approval", videoStatus() === "done", videoStatus());
  });

  // 13 (cont.). Without the screen after the approval (a resume), the first Home load may still open it; then the editor's card in Done.
  await run("live", async () => {
    const p = player;
    if (state.youAreLive !== "shown") {
      await offCamera(() => go(p, "/player/home"));
      await focus(p);
      if (await liveScreen(p)) state.youAreLive = "shown";
      else { state.youAreLive = "already seen"; await hoverIf(p, p.getByText("Your status").first(), "Live Home", 1800); }
      save();
    }
    // AC 5: the film must hold the screen; a resume that finds it already seen fails here instead of writing a film without it.
    expect("\"You are live to clubs\" was captured", state.youAreLive === "shown", state.youAreLive);
    const e = editor;
    await offCamera(() => go(e, "/video/editing"));
    await focus(e, portal("/video/editing", "Editor's Task Board · FUTXPERFORM"));
    role("Editor", "The editor's card moves to Done");
    await hoverIf(e, e.getByRole("button", { name: NAME(), exact: true }).first(), "Done column", 2200);
  });

  // 15. Shortlist and the balance lock (#297, #598): the player adds the YouTube link of the approved video; the Shortlist card says Not shortlisted while the balance is owed; opportunity requests are locked until the plan is paid in full.
  const YOUTUBE = "https://www.youtube.com/watch?v=aqz-KE-bpKQ";
  await run("shortlist", async () => {
    const p = player, a = admin;
    await offCamera(() => ensureOpportunity());
    await offCamera(() => go(p, "/player/home?step=video"));
    await focus(p);
    step(15, "Player", "Shortlist: the YouTube link of the approved video, and the balance lock until the plan is paid in full");
    // Issue #701: under the approved video, the upload-to-YouTube step: the files, the how-to, then the link and "I've uploaded it".
    const yt = p.locator('section[aria-label="Upload your video to YouTube"]').first();
    await hover(p, yt.locator("h3").first(), "Upload your video to YouTube", 1600);
    await hoverIf(p, yt.getByText("Download your files").first(), "Download your files", 1400);
    // A resume after the link was saved films the step as it is.
    if (!(await yt.getByText("Uploaded", { exact: true }).count())) {
      const section = p.locator('section[aria-label="YouTube link"]');
      await hover(p, section, "YouTube link", 1200);
      await type(p, section.locator("input[type=url]"), YOUTUBE, "YouTube link");
      await click(p, section.getByRole("button", { name: "I've uploaded it" }), "I've uploaded it");
      await wait("youtube", () => yt.getByText("Uploaded", { exact: true }).first().waitFor({ timeout: 45000 }));
    }
    await hover(p, yt.getByText("Uploaded", { exact: true }).first(), "YouTube link saved", 1500);
    // A balance is owed, so the next line is the second payment's agreed date (the player picked it in the Payment wizard).
    await hoverIf(p, p.getByText(/remaining$/).first(), "Balance remaining", 2200);
    expect("the YouTube link is stored in its normal form", sql(`SELECT y.url FROM player_video_youtube y JOIN player_videos v ON v.id = y.video_id WHERE v.ghl_contact_id = '${state.contactId}'`)[0]?.url === YOUTUBE);
    await fresh("player", "/player/home?step=video", async q => { expect("after a reload the YouTube step shows the link as Uploaded", (await q.locator('section[aria-label="Upload your video to YouTube"]').getByText("Uploaded", { exact: true }).count()) > 0 && (await q.getByText(YOUTUBE).count()) > 0); });
    // The Shortlist card of the player's page (admin): live, but the balance is outstanding.
    await offCamera(() => go(a, `/players/${enc(state.contactId)}`));
    await focus(a, portal(`/players/${enc(state.contactId)}`, `${NAME()} · FUTXPERFORM`));
    role("Admin", "The Shortlist card: the player is live but the balance is outstanding");
    const sc = await openShortlist(a);
    await hover(a, sc.getByRole("heading", { name: "Shortlist", exact: true }), "Shortlist card", 1400);
    await hover(a, sc.getByText(/Not shortlisted: balance outstanding/).first(), "Not shortlisted: balance outstanding", 2200);
    await hoverIf(a, sc.getByText("Balance outstanding").first(), "Balance outstanding", 1200);
    await hoverIf(a, sc.getByText(/Open on YouTube/).first(), "YouTube link on the card", 1400);
    expect("the Shortlist card says Not shortlisted: balance outstanding", (await sc.getByText(/Not shortlisted: balance outstanding/).count()) > 0);
    // The balance lock on the player's Opportunities tab: the fitting opportunity is there, requests wait for the last payment.
    await offCamera(() => go(p, "/player/opportunities"));
    await focus(p);
    role("Player", "Opportunities: requests are locked until the plan is paid in full");
    await hover(p, p.locator("article.ds-opportunity-card").first(), "The fitting opportunity", 1500);
    await hover(p, p.getByText(/Plan not fully paid/).first(), "Plan not fully paid", 2600);
    await hoverIf(p, p.getByText(/once your program is fully paid/).first(), "Once your program is fully paid", 1800);
    expect("opportunity requests are locked while the plan is not fully paid", await shows(p, /Plan not fully paid/));
    expect("no request exists yet", sql(`SELECT count(*) AS n FROM opportunity_requests WHERE account_id = '${state.accountId}'`)[0].n === 0);
    await fresh("player", "/player/opportunities", async q => { expect("after a reload the lock is still there", await shows(q, /Plan not fully paid/)); });
  });

  // 16. Payment 2 (AC 5 and 9): a second simulated deposit of €1,000.00 with the same reference. The plan is Paid in full, the balance lock opens and the player is shortlisted.
  await run("pay2", async () => {
    const a = admin, p = player;
    await offCamera(() => go(a, approvals()));
    await focus(a, portal(approvals(), "Approvals · FUTXPERFORM"));
    step(16, "Admin", `Payment 2: €1,000.00 reaches the bank on the date the player picked, and the plan is paid in full`);
    await hoverIf(a, a.getByText("Funds received", { exact: true }).first(), "First payment received", 1500);
    await hoverIf(a, a.getByText("Amount still due").first().locator("xpath=.."), "Second payment due", 1600);
    const before = planRow();
    if (!payments().some(r => r.seq === 2 && r.source === "airwallex")) expect(`the second payment is due on the date the player picked (${state.secondDue})`, before.split_due_date === state.secondDue && !before.club_outreach_started_at, `${before.split_due_date}`);
    const { row, depositId } = await offCamera(() => simulateAndSettle(2, before.second));
    expect("payment 2 is recorded as an Airwallex deposit of €1,000.00 in EUR", row.source === "airwallex" && row.amount_minor === before.second && row.currency === "EUR", `${row.source} ${row.amount_minor} ${row.currency}`);
    let after = planRow();
    for (let i = 0; i < 30 && !after.club_outreach_started_at; i++) { await sleep(3000); after = planRow(); }
    expect("the plan is Paid in full: club outreach has started", !!after.club_outreach_started_at, `outreach ${!!after.club_outreach_started_at}`);
    expect("both payments are Airwallex deposits, in order", payments().map(r => `${r.seq}:${r.source}`).join(",") === "1:airwallex,2:airwallex", payments().map(r => `${r.seq}:${r.source}`).join(","));
    state.pay2 = { depositId, clubOutreachStartedAt: after.club_outreach_started_at }; save();
    await offCamera(() => go(a, approvals()));
    await focus(a, portal(approvals(), "Approvals · FUTXPERFORM"));
    role("Admin", "Payment 2 recorded: Paid in full");
    await hover(a, a.getByText("Paid in full").first(), "Paid in full", 2000);
    await fresh("admin", approvals(), async q => { expect("after a reload the approval says Paid in full", await shows(q, /Paid in full/)); });
    await offCamera(() => go(a, `/players/${enc(state.contactId)}`));
    await focus(a, portal(`/players/${enc(state.contactId)}`, `${NAME()} · FUTXPERFORM`));
    role("Admin", "The Shortlist card: paid in full, the Shortlist form is next");
    const sc = await openShortlist(a);
    await hoverIf(a, sc.getByText("Paid in full").first(), "Paid in full on the card", 1400);
    // Issue #702: Shortlisted means live, paid in full and the Shortlist form submitted.
    await hover(a, sc.getByText("Not shortlisted: form not submitted").first(), "Not shortlisted: form not submitted", 2400);
    expect("the Shortlist card says Not shortlisted: form not submitted (live and paid in full)", (await sc.getByText(/Not shortlisted: form not submitted/).count()) > 0);
    // The lock is gone for the player.
    await offCamera(() => go(p, "/player/opportunities"));
    await focus(p);
    role("Player", "Opportunities: the lock is gone, the opportunity can be requested");
    await hover(p, p.locator("article.ds-opportunity-card").first(), "The opportunity, unlocked", 1800);
    expect("the balance lock is gone and the request button is there", !(await shows(p, /Plan not fully paid/)) && (await p.getByRole("button", { name: "Request this opportunity" }).count()) > 0);
  });

  // 17. Shortlist form (#702): paid in full, the player fills in the Shortlist form (free agent, no visa: no club name on camera) and submits it; the admin's card says Shortlisted.
  await run("shortlistform", async () => {
    const p = player, a = admin;
    await offCamera(() => go(p, "/player/home"));
    await focus(p);
    step(17, "Player", "Shortlist form: the answers clubs see, submitted once the plan is paid in full");
    const submittedRow = () => sql(`SELECT submitted_at, answers_json FROM shortlist_forms WHERE account_id = '${state.accountId}'`)[0];
    if (submittedRow()?.submitted_at) { console.error("  (resume: the Shortlist form is already submitted)"); await go(p, "/player/shortlist"); }
    else {
    const card = p.getByText("Fill in your Shortlist form").first();
    await hover(p, card, "Fill in your Shortlist form", 1800);
    await click(p, p.getByRole("link", { name: "Open the form" }).first(), "Open the form");
    await wait("form", async () => { await p.waitForURL(/\/player\/shortlist/, { timeout: 30000 }); await settle(p, 800); });
    await hover(p, p.locator('[aria-label="Your details"]').first(), "Your details", 1600);
    await tick(p, p.getByRole("checkbox", { name: /I'm a free agent/ }), "I'm a free agent");
    const passports = p.locator("button#shortlist-passports").first();
    if (emptyText(await passports.innerText())) { await pickValues(p, "button#shortlist-passports", [PLAYER.countryCode], "Passports held", PLAYER.country); await p.keyboard.press("Escape"); await pause(300); }
    else await hover(p, passports, "Passports held", 800);
    await tick(p, p.getByRole("checkbox", { name: /I don't hold a visa/ }), "I don't hold a visa");
    const st = p.locator("form.shortlist-form").getByRole("button", { name: /^ST\b/ }).first();
    if ((await st.getAttribute("aria-pressed")) !== "true") await click(p, st, "Position: ST"); else await hover(p, st, "Positions", 800);
    // Free agent and no visa hide their dates: the one date left is the available date.
    await pickDate(p, p.locator("form.shortlist-form button:has(.ds-date-picker__value)").first(), dayIn("Asia/Manila", 30), "Available date");
    const countries = p.locator("button#shortlist-countries").first();
    if (emptyText(await countries.innerText())) { await pickValues(p, "button#shortlist-countries", ["DE"], "Country preferences", "Germany"); await p.keyboard.press("Escape"); await pause(300); }
    else await hover(p, countries, "Country preferences", 800);
    const video = p.locator("form.shortlist-form input[name=videoHighlight]");
    if ((await video.inputValue()).trim() === YOUTUBE) await hover(p, video, "Video highlight from the YouTube step", 1600); else await type(p, video, YOUTUBE, "Video highlight");
    await click(p, p.locator("form.shortlist-form").getByRole("button", { name: "Submit" }), "Submit");
    }
    const badge = p.getByText(/^Submitted on /).first();
    await wait("submitted", () => badge.waitFor({ timeout: 45000 }));
    await hover(p, badge, "Shortlist form submitted", 2000);
    const form = submittedRow(), answers = JSON.parse(form?.answers_json ?? "{}");
    expect("the Shortlist form is stored as submitted, free agent with no visa, the YouTube link as the highlight", !!form?.submitted_at && answers.freeAgent === true && answers.noVisa === true && answers.videoHighlight === YOUTUBE, `${!!form?.submitted_at} ${answers.freeAgent} ${answers.noVisa}`);
    await fresh("player", "/player/shortlist", async q => { expect("after a reload the form still says Submitted", await shows(q, /^Submitted on /)); });
    await offCamera(() => go(a, `/players/${enc(state.contactId)}`));
    await focus(a, portal(`/players/${enc(state.contactId)}`, `${NAME()} · FUTXPERFORM`));
    role("Admin", "The Shortlist card: Shortlisted");
    const sc = await openShortlist(a);
    await hover(a, sc.getByText("Shortlisted", { exact: true }).first(), "Shortlisted", 2400);
    await hoverIf(a, sc.getByText("Submitted").first(), "Form submitted on the card", 1200);
    expect("the Shortlist card says Shortlisted (live, paid in full and the form submitted)", (await sc.getByText("Shortlisted", { exact: true }).count()) > 0);
    await fresh("admin", `/players/${enc(state.contactId)}`, async q => { expect("after a reload the player is still Shortlisted", (await (await openShortlist(q, true)).getByText("Shortlisted", { exact: true }).count()) > 0); });
  });

  // 18. The live portal: Home, Market, Opportunities (the fitting opportunity under Fits me, Strong fit), Me (club card, Download CV, Share card), Membership.
  const tab = (p, name) => p.locator("nav.ds-player-tabs").getByRole("link", { name, exact: true }).first();
  await run("portal", async () => {
    await offCamera(() => ensureOpportunity());
    const p = player;
    await offCamera(() => go(p, "/player/home"));
    await focus(p);
    step(18, "Player", "The live portal: Home, Market, Opportunities and Me; then the opportunity request through Stage 2");
    await hoverIf(p, p.getByText("Your status").first(), "Live status", 1800);
    await hoverIf(p, p.getByText("New opportunities that fit you").first(), "New opportunities", 1700);
    await click(p, tab(p, "Market"), "Market");
    await wait("market", async () => { await p.waitForURL(/\/player\/market/, { timeout: 30000 }).catch(() => {}); await settle(p, 800); });
    await hoverIf(p, p.getByText("Your market").first(), "Market", 1200);
    await hoverIf(p, p.locator("[class*=stage-timeline], [class*=timeline]").first(), "Stage timeline", 2000);
    await hoverIf(p, p.getByText("Markets we are working").first(), "Markets", 1600);
    await click(p, tab(p, "Opportunities"), "Opportunities");
    await wait("opportunities", async () => { await p.waitForURL(/\/player\/opportunities/, { timeout: 30000 }).catch(() => {}); await p.locator("article.ds-opportunity-card").first().waitFor({ timeout: 30000 }).catch(() => {}); await settle(p, 800); });
    await hoverIf(p, p.getByRole("tab", { name: "Fits me" }).or(p.getByRole("button", { name: "Fits me", exact: true })).first(), "Fits me", 1300);
    await hover(p, p.locator("article.ds-opportunity-card").first(), "Fitting opportunity", 2000);
    await hoverIf(p, p.locator("article.ds-opportunity-card").first().getByText("Strong fit").first(), "Strong fit", 1600);
    await click(p, tab(p, "Me"), "Me");
    await wait("me", async () => { await p.waitForURL(/\/player\/profile/, { timeout: 30000 }).catch(() => {}); await p.getByText("How clubs see you").first().waitFor({ timeout: 30000 }).catch(() => {}); await settle(p, 800); });
    await hoverIf(p, p.getByText("How clubs see you").first(), "How clubs see you", 1800);
    await hoverIf(p, p.getByRole("link", { name: /Download CV/ }).or(p.getByRole("button", { name: /Download CV/ })).first(), "Download CV", 1400);
    await hoverIf(p, p.getByRole("button", { name: /Share card/ }).or(p.getByRole("link", { name: /Share card/ })).first(), "Share card", 1400);
    await click(p, p.getByRole("link", { name: "Membership", exact: true }).first(), "Membership");
    await wait("membership", () => settle(p, 800));
    await hoverIf(p, p.getByText("Program", { exact: true }).first(), "Membership facts", 1700);
    await hoverIf(p, p.getByText("Window 1", { exact: true }).first(), "Membership window", 1300);
  });

  // 17 (cont.). Opportunity request: the player ticks "I believe I meet the requirements" and sends it; the staff mark it Sent to club on /opportunities; the Requested tab shows it.
  await run("request", async () => {
    const p = player;
    await offCamera(() => go(p, "/player/opportunities"));
    await focus(p);
    role("Player", "Request the opportunity; the staff send it to the club");
    const card = p.locator("article.ds-opportunity-card").first();
    await hover(p, card, "Opportunity card", 1500);
    // A resume after the request films the Requested state and the staff side again.
    if (!(await card.getByRole("button", { name: "Requested" }).count())) {
      await click(p, card.getByRole("button", { name: "Request this opportunity" }), "Request this opportunity");
      await tick(p, card.getByLabel("I believe I meet the requirements"), "I believe I meet the requirements");
      await hoverIf(p, card.getByText("I believe I meet the requirements").first(), "Tick text", 1400);
      await click(p, card.getByRole("button", { name: "Send request" }), "Send request");
    }
    await wait("requested", () => p.getByRole("button", { name: "Requested" }).first().waitFor({ timeout: 45000 }));
    await hover(p, p.getByRole("button", { name: "Requested" }).first(), "Requested", 1500);
    const asked = () => sql(`SELECT status FROM opportunity_requests WHERE account_id = '${state.accountId}' AND opportunity_id = '${state.opportunityId}'`)[0]?.status;
    expect("the request is stored as requested (or already Sent to club on a resume)", asked() === "requested" || (RESUME && asked() === "sent_to_club"), asked());
    await fresh("player", "/player/opportunities", async q => { expect("after a reload the card shows Requested", (await q.getByRole("button", { name: "Requested" }).count()) > 0); });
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
    expect("the request is Sent to club (Stage 2)", asked() === "sent_to_club", asked());
    await offCamera(() => go(p, "/player/opportunities?tab=requested"));
    await focus(p);
    role("Player", "Requested: the status is Sent to club");
    await hoverIf(p, p.getByRole("tab", { name: "Requested" }).first(), "Requested tab", 1000);
    await hover(p, p.getByText("Sent to club").first(), "Requested status", 2400);
    expect("the player's Requested tab says Sent to club", await shows(p, /Sent to club/));
  });

  // 19. What's next: the player's live Home and Market at stage 2, and the admin's journey at the end state.
  await run("next", async () => {
    const p = player;
    await offCamera(() => go(p, "/player/home"));
    await focus(p);
    step(19, "Player", "What's next: the player's stage and the admin's journey");
    await hoverIf(p, p.getByText("Your status").first(), "Player status", 2000);
    await click(p, tab(p, "Market"), "Market");
    await wait("market", async () => { await p.waitForURL(/\/player\/market/, { timeout: 30000 }).catch(() => go(p, "/player/market")); await settle(p, 800); });
    await hoverIf(p, p.getByText("Profile live").first(), "Player stage timeline", 2400);
    expect("the player's Market shows the Profile live stage", await shows(p, /Profile live/));
    expect("the player is at Stage 2, Being presented", await shows(p, /being presented/i) && sql(`SELECT stage FROM player_stages WHERE account_id = '${state.accountId}'`)[0]?.stage === 2);
    const end = planRow();
    expect("at the end the plan is paid in full and club outreach has started", !!end.club_outreach_started_at && payments().length === 2);
    const a = admin;
    await offCamera(() => go(a, `/approvals/${encodeURIComponent(state.id)}`));
    await focus(a, portal(`/approvals/${encodeURIComponent(state.id)}`, "Approvals · FUTXPERFORM"));
    role("Admin", "The admin's journey at the end state");
    await a.evaluate(DESKTOP_CURSOR).catch(() => {});
    await a.mouse.move(700, 300, { steps: 6 }); beat(true);
    await pause(1200);
    await toTop(a);
    // #543/#690: the journey is the Pathway chip's popover, pinned open by a click.
    await click(a, a.locator("button.ds-steps-chip").first(), "Pathway");
    const panel = a.locator(".ds-steps-popover");
    await wait("pathway", () => panel.waitFor({ timeout: 15000 }));
    // Shortlist and Opportunities are always "Coming soon" in journeyProgress (portal 0.223.1), so the film shows the four stops that complete.
    for (const label of ["Onboarding", "Payment", "CV Upload", "Video Highlights"]) await hoverIf(a, panel.locator(".ds-steps-popover__step").filter({ has: a.locator(".ds-steps-popover__title", { hasText: label }) }), `Admin tracker: ${label}`, 700);
    const done = await panel.locator(".ds-steps-popover__step--complete .ds-steps-popover__title").allInnerTexts();
    expect("the admin's Pathway shows Onboarding, Payment, CV Upload and Video Highlights complete", ["Onboarding", "Payment", "CV Upload", "Video Highlights"].every(t => done.includes(t)), done.join(", "));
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
  // What the portal logged after the last drained phase (a failed phase never drained its own).
  { const rest = LOG.drain(used); state.guards.rest = { expected: rest.expected.length, unexpected: rest.clean ? 0 : [...rest.unexpected.network, ...rest.unexpected.console, ...rest.unexpected.pageErrors].length, taken: { network: rest.taken.network.length, console: rest.taken.console.length, pageErrors: rest.taken.pageErrors.length } };
    for (const line of [...rest.unexpected.network, ...rest.unexpected.console, ...rest.unexpected.pageErrors]) { console.error("UNEXPECTED:", line.slice(0, 300)); fails.push(`after the last phase: ${line.slice(0, 200)}`); } }
  const allDone = PHASES.slice(0, LAST + 1).filter(name => !SKIPPED.has(name)).every(name => state.verified[name]), wholeRun = LAST === PHASES.length - 1 && !SKIPPED.size;
  // The teardown (AC 7): after a whole run, or on request (CLEANUP=1). A failed run keeps its rows so that RESUME=1 FROM=<phase> can go on; CLEANUP=1 removes them. NO_TEARDOWN=1 keeps a good run's rows.
  if ((allDone && !process.env.NO_TEARDOWN && !fails.length) || CLEANUP) {
    try { state.teardown = await runTeardown(); console.error("teardown ok:", JSON.stringify(state.teardown)); }
    catch (e) { console.error("TEARDOWN FAILED:", e.message); fails.push(`teardown: ${e.message.split("\n")[0].slice(0, 200)}`); state.teardown = { failed: e.message.split("\n")[0].slice(0, 300) }; }
  }
  if (allDone && wholeRun && !fails.length && !CLEANUP) { publishFootage(); writeMarks(false); }
  save();
  mailServer?.kill();
  fs.rmSync(FRAMES, { recursive: true, force: true });
  for (const c of Object.values(ctx)) await c.close().catch(() => {});
  const sum = pick => Object.values(state.guards).reduce((n, g) => n + pick(g), 0);
  console.log(JSON.stringify({
    steps: steps.length, segments: segments.length, seconds: segBaseMs / 1000, fails, verified: Object.keys(state.verified), blocked: state.blocked,
    checks: { total: state.checks.length, failed: state.checks.filter(c => !c.ok).length },
    portal: { consoleErrors: sum(g => g.taken.console), pageErrors: sum(g => g.taken.pageErrors), failedResponsesAndRequests: sum(g => g.taken.network), expected: sum(g => g.expected), unexpected: sum(g => g.unexpected) },
    payments: { pay1: state.pay1, pay2: state.pay2 }, youAreLive: state.youAreLive, opportunity: state.opportunity, teardown: state.teardown,
  }));
  process.exit(fails.length ? 1 : 0);
}
