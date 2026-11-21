/**
 * Phase A: capture the raw footage of the player onboarding flow, from closer setup through Video Highlights (local only).
 *
 * Prerequisites (see ../README.md): the portal dev server on :3003 (GHL_READ_ONLY=1, GHL stub) with payment_flow_v2 on and every migration applied, the welcome-pdf Worker on :8787
 * (`wrangler dev`), a mail frame server on :8765 serving MAIL_DIR, and a separate Helium on :9222 with only MultiLogin Tabs loaded.
 *
 * Output: capture/marks.json (steps, hover/click markers, faker seed) and assets/raw.mp4 (full window size).
 * Env: PORTAL_DIR (apps/portal of this checkout), PASSWORD_FILE (local staff password), CLOSER_EMAIL, ADMIN_EMAIL, SEED (optional), SAMPLES_DIR (default /tmp/demo/samples).
 * The player's CV PDF, photos and clip are made at run time in SAMPLES_DIR (capture/samples.mjs) and are never committed.
 */
import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { faker } from "@faker-js/faker";
import { makeSamples } from "./samples.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, "..");
const B = "http://localhost:3003", MAILB = "http://127.0.0.1:8765";
const PORTAL = process.env.PORTAL_DIR ?? path.resolve(ROOT, "../portal");
const MAIL_DIR = process.env.MAIL_DIR ?? "/tmp/demo/mail", FRAMES = process.env.FRAMES_DIR ?? "/tmp/demo/frames", SAMPLES_DIR = process.env.SAMPLES_DIR ?? "/tmp/demo/samples";
const PASS = fs.readFileSync(process.env.PASSWORD_FILE ?? "/tmp/demo/pw", "utf8").trim();
const CLOSER = process.env.CLOSER_EMAIL ?? "qa95-closer@example.test", ADMIN = process.env.ADMIN_EMAIL ?? "qa-admin@example.test";

// ---------- Player data (faker, seeded per run) ----------
const SEED = Number(process.env.SEED ?? Date.now() % 1_000_000);
faker.seed(SEED);
const ascii = s => s.normalize("NFKD").replace(/[^A-Za-z]/g, "");
const FIRST = ascii(faker.person.firstName("male")) || "Leo", LAST = ascii(faker.person.lastName()) || "Marin";
const EMAIL = `${FIRST}.${LAST}.${faker.number.int({ min: 100, max: 999 })}@example.test`.toLowerCase();
const PHONE = `20255501${String(faker.number.int({ min: 0, max: 99 })).padStart(2, "0")}`; // +1 202 555 01xx test range
const NAME = `${FIRST} ${LAST}`;
const LETTER = {
  goal: faker.helpers.arrayElement(["Play professional football in Europe within two seasons", "Earn a pro contract abroad and start every week", "Get to a full-time professional club in Europe"]),
  level: faker.helpers.arrayElement(["US college", "Semi pro lower", "Amateur top division"]),
  target: faker.helpers.arrayElement(["Semi pro club in Germany", "Fourth tier club in Germany", "Semi pro club in Central Europe"]),
  firstMove: faker.helpers.arrayElement(["A trial that turns into a first contract", "Regular minutes at a semi pro club", "A contract offer after a two-week trial"]),
  pathway: faker.helpers.arrayElement(["One window in Europe puts the player in front of clubs that sign players from US college.", "A European window gives the player trials at clubs that match the level and the goal."]),
};
const PLAYER_PASS = `Demo-${faker.string.alphanumeric(10)}-2026!`;
const ON_SCREEN = `${NAME}, striker, 2026`, CLIP_TITLE = faker.helpers.arrayElement(["Near-post finish from a cross", "Header goal from a corner", "Run in behind and finish"]);
const SAMPLES = makeSamples(SAMPLES_DIR, { first: FIRST, last: LAST, name: NAME, email: EMAIL, whatsapp: `+1${PHONE}`, level: LETTER.level, goal: LETTER.goal });

// ---------- Recording ----------
fs.rmSync(FRAMES, { recursive: true, force: true }); fs.mkdirSync(FRAMES, { recursive: true });
const frames = [], steps = [], markers = [];
const now = () => Date.now(), rel = t => (frames.length ? t - frames[0].t : 0);
const pause = (ms = 1200) => new Promise(r => setTimeout(r, ms));
const STEP_LABEL = { 1: "Closer setup", 2: "Letter email", 3: "Letter PDF", 4: "Set password", 5: "Payment", 6: "Proof sent", 7: "Funds received", 8: "You're in", 9: "CV upload", 10: "Video highlights", 11: "What's next" };
function step(n, role, caption) {
  const t = rel(now()); const last = steps.at(-1); if (last && last.tEnd == null) last.tEnd = t;
  steps.push({ n, label: STEP_LABEL[n], role, caption, tStart: t, tEnd: null }); console.error(`step ${n} ${STEP_LABEL[n]}`);
}
// A "role" marker changes who acts inside a step: phase B starts a new info card there, with `caption`.
const marker = (kind, label, caption) => markers.push({ t: rel(now()), kind, label, step: steps.at(-1)?.n ?? 0, ...(caption ? { caption } : {}) });
const waits = []; // spans with nothing to see (loads), sped up in phase B
async function wait(label, fn) { const a = rel(now()); const r = await fn(); waits.push({ label, tStart: a, tEnd: rel(now()) }); return r; }

// ---------- Cursor (injected, macOS style; the real cursor is never captured) ----------
const ARROW = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M2 1.5 L2 19 L6.6 14.8 L9.6 21.6 L12.6 20.3 L9.7 13.6 L15.8 13.6 Z" fill="#000" stroke="#fff" stroke-width="1" stroke-linejoin="round"/></svg>`;
const HAND = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M9 2.5c-.9 0-1.6.7-1.6 1.6v9.2l-1.6-1.7c-.7-.7-1.8-.7-2.4 0-.6.6-.6 1.5-.1 2.2l4.3 5.7c1 1.4 2.6 2.2 4.3 2.2h3.3c2.8 0 5-2.2 5-5v-5.2c0-.9-.7-1.6-1.6-1.6s-1.6.7-1.6 1.6V9.9c0-.9-.7-1.6-1.6-1.6s-1.6.7-1.6 1.6V9c0-.9-.7-1.6-1.6-1.6s-1.6.7-1.6 1.6V4.1c0-.9-.7-1.6-1.6-1.6z" fill="#fff" stroke="#000" stroke-width="1.1" stroke-linejoin="round"/></svg>`;
const BEAM = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M8.5 3h2.2c.6 0 1 .3 1.3.7.3-.4.7-.7 1.3-.7h2.2M8.5 21h2.2c.6 0 1-.3 1.3-.7.3.4.7.7 1.3.7h2.2M12 4v16M10 12h4" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/><path d="M8.5 3h2.2c.6 0 1 .3 1.3.7.3-.4.7-.7 1.3-.7h2.2M8.5 21h2.2c.6 0 1-.3 1.3-.7.3.4.7.7 1.3.7h2.2M12 4v16M10 12h4" fill="none" stroke="#000" stroke-width="1.2" stroke-linecap="round"/></svg>`;
const CURSOR = `(() => { if (window.__cur || window !== window.top) return; window.__cur = 1; const S = { arrow: ${JSON.stringify(ARROW)}, hand: ${JSON.stringify(HAND)}, beam: ${JSON.stringify(BEAM)} }, HOT = { arrow: [2, 1.5], hand: [8.5, 2.5], beam: [12, 12] };
  const add = () => { if (document.getElementById('__c')) return;
  const st = document.createElement('style'); st.textContent = 'nextjs-portal{display:none!important}#__c{position:fixed;z-index:2147483647;pointer-events:none;width:24px;height:24px;left:0;top:0;filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.45)) drop-shadow(0 2px 4px rgba(0,0,0,.25));will-change:transform}.__r{position:fixed;z-index:2147483646;pointer-events:none;width:36px;height:36px;margin:-18px 0 0 -18px;border-radius:50%;background:rgba(120,120,128,.35);border:2px solid rgba(255,255,255,.7);animation:__r .5s ease-out forwards}@keyframes __r{from{transform:scale(.25);opacity:1}to{transform:scale(1.5);opacity:0}}';
  document.head.appendChild(st); const c = document.createElement('div'); c.id = '__c'; document.body.appendChild(c);
  let kind = ''; const set = (k, x, y) => { if (k !== kind) { c.innerHTML = S[k]; kind = k; } c.style.transform = 'translate(' + (x - HOT[k][0]) + 'px,' + (y - HOT[k][1]) + 'px)'; };
  const kindAt = (x, y) => { const el = document.elementFromPoint(x, y); if (!el) return 'arrow'; if (el.closest('input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=submit]):not([type=button]),textarea,[contenteditable=true]')) return 'beam'; if (el.closest('a[href],button,[role=button],[role=tab],[role=option],[role=combobox],label,select,summary,input[type=checkbox],input[type=radio]')) return 'hand'; return 'arrow'; };
  const p = JSON.parse(sessionStorage.getItem('__cp') || 'null') || [innerWidth / 2, innerHeight / 2]; set(kindAt(p[0], p[1]), p[0], p[1]);
  addEventListener('mousemove', e => { set(kindAt(e.clientX, e.clientY), e.clientX, e.clientY); sessionStorage.setItem('__cp', JSON.stringify([e.clientX, e.clientY])); }, true);
  addEventListener('mousedown', e => { const r = document.createElement('div'); r.className = '__r'; r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px'; document.body.appendChild(r); setTimeout(() => r.remove(), 600); }, true); };
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', add) : add(); })()`;

const browser = await chromium.connectOverCDP("http://localhost:9222");
const ctx = browser.contexts()[0];
let cdp = null, active = null, seq = 0, size = null;
async function focus(page) {
  if (active === page) return;
  if (cdp) { await cdp.send("Page.stopScreencast").catch(() => {}); await cdp.detach().catch(() => {}); }
  await page.bringToFront(); active = page; await page.evaluate(CURSOR).catch(() => {});
  cdp = await ctx.newCDPSession(page);
  size = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  cdp.on("Page.screencastFrame", f => { const n = String(++seq).padStart(6, "0"); fs.writeFileSync(`${FRAMES}/${n}.jpg`, Buffer.from(f.data, "base64")); frames.push({ n, t: now() }); cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {}); });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: size.w, maxHeight: size.h, everyNthFrame: 1 });
  await pause(400);
}
const iso = (page, detail) => page.evaluate(d => new Promise(r => { const t = setTimeout(() => r(null), 3000); document.addEventListener("__tab_isolator_res__", e => { clearTimeout(t); r(e.detail); }, { once: true }); document.dispatchEvent(new CustomEvent("__tab_isolator_cmd__", { detail: d })); }), detail).catch(() => null);
async function prep(page) { page.setDefaultTimeout(20000); page.on("dialog", d => d.accept()); await page.addInitScript(CURSOR); await page.evaluate(CURSOR).catch(() => {}); }
async function tab(session) {
  for (const page of ctx.pages()) { if (!page.url().startsWith(B)) continue; const who = await iso(page, { type: "GET_SELF" }); if (who?.sessionName === session) { await prep(page); return page; } }
  const page = await ctx.newPage(); await prep(page); await page.goto(`${B}/login`);
  await iso(page, { type: "ASSIGN_SELF", sessionName: session }); await page.waitForLoadState("load"); await pause(1500);
  const who = await iso(page, { type: "GET_SELF" }); if (who?.sessionName !== session) throw new Error(`tab not in ${session}: ${JSON.stringify(who)}`);
  return page;
}
async function moveTo(p, loc, label) {
  await loc.scrollIntoViewIfNeeded(); const b = await loc.boundingBox(); if (!b) throw new Error(`no box: ${label}`);
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 22 }); if (label) marker("hover", label); await pause(250);
}
async function hover(p, loc, label, ms = 900) { await moveTo(p, loc, label); await pause(ms); }
async function click(p, loc, label) { await moveTo(p, loc); marker("click", label ?? "click"); await p.mouse.down(); await pause(80); await p.mouse.up(); await pause(450); }
const typing = []; // keyboard spans, sped up in phase B
async function type(p, loc, text, label) { await click(p, loc, label); await loc.fill(""); const a = rel(now()); await p.keyboard.type(text, { delay: 40 }); typing.push({ label, tStart: a, tEnd: rel(now()) }); await pause(250); }
async function tick(p, input, label) { const id = await input.getAttribute("id"); const lab = id ? p.locator(`label[for="${id}"]`) : null; const target = lab && await lab.count() ? lab.first() : input; await moveTo(p, target); marker("click", label); await p.mouse.down(); await p.mouse.up(); if (!(await input.isChecked())) await input.check({ force: true }); await pause(400); }
async function pick(p, trigger, option, label) { await click(p, trigger, label); await pause(350); await click(p, p.getByRole("option", { name: option, exact: true }), option); }
async function settle(p, quiet = 2500, max = 30000) { let last = now(); const on = f => { if (f === p.mainFrame()) last = now(); }; p.on("framenavigated", on); const s = now(); await pause(500); while (now() - last < quiet && now() - s < max) await pause(200); p.off("framenavigated", on); await p.waitForLoadState("load").catch(() => {}); await p.evaluate(CURSOR).catch(() => {}); }
const wheel = async (p, dy) => { await p.mouse.wheel(0, dy); await pause(800); };
async function signOut(p) { await p.evaluate(() => fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => {})).catch(() => {}); }
async function login(p, email, password, attempt = 1) {
  await signOut(p); await p.goto(`${B}/login`); await p.waitForLoadState("networkidle"); await settle(p); // MultiLogin may reload the tab after the sign-out; type only once it is quiet
  await type(p, p.locator("input[name=email]"), email, "Email"); await type(p, p.locator("input[name=password]"), password, "Password");
  await click(p, p.getByRole("button", { name: "Sign in", exact: true }), "Sign in");
  try { await wait("sign in", async () => { await p.waitForURL(u => !u.pathname.startsWith("/login"), { timeout: 20000 }); await p.waitForLoadState("networkidle"); }); }
  catch (e) { if (attempt > 1) throw e; await login(p, email, password, 2); }
}
const sql = q => { const out = execFileSync("node_modules/.bin/wrangler", ["d1", "execute", "portal-db-local", "--local", "--json", "--command", q], { cwd: PORTAL, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); return JSON.parse(out.slice(out.indexOf("[")))[0].results; };

// Emails in an inbox frame (served from MAIL_DIR), opened with goto in the Email tab.
const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const FRAME = (m, body, attach) => `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#eef0f4;font:14px Inter,system-ui,sans-serif;color:#17191c}.bar{display:flex;align-items:center;gap:10px;padding:14px 24px;background:#fff;border-bottom:1px solid #d8dfeb;font-weight:650}.bar span{color:#667085;font-weight:500}.wrap{max-width:900px;margin:24px auto;background:#fff;border:1px solid #d8dfeb;border-radius:16px;overflow:hidden}.head{padding:18px 24px;border-bottom:1px solid #eef0f4}.subj{font-size:20px;font-weight:700;margin:0 0 10px}.row{color:#667085;margin:2px 0}.row b{color:#17191c;font-weight:600}.chip{display:inline-flex;gap:6px;margin-top:10px;padding:6px 10px;border:1px solid #d8dfeb;border-radius:999px;font-weight:600}iframe{display:block;width:100%;height:1500px;border:0}.pdf{background:#fff;padding:0}img{display:block;width:100%;background:#fff}</style></head><body><div class="bar">Inbox <span>· ${esc(m.to)}</span></div><div class="wrap"><div class="head"><p class="subj">${esc(m.subject)}</p><p class="row">From <b>FUTXPERFORM</b></p><p class="row">To <b>${esc(m.to)}</b></p>${attach ? `<span class="chip">📎 ${esc(attach)}</span>` : ""}</div>${body}</div></body></html>`;
let mailTab = null, mails = null;
async function showPage(file, label, scroll = 520) {
  if (!mailTab) { mailTab = await ctx.newPage(); await prep(mailTab); }
  await mailTab.goto(`${MAILB}/${file}`); await mailTab.waitForLoadState("load"); await focus(mailTab); await mailTab.evaluate(CURSOR).catch(() => {});
  marker("hover", label); await pause(3000); await wheel(mailTab, scroll); await pause(1500);
}
async function showMail(key, attach) {
  const m = mails[key]; fs.writeFileSync(`${MAIL_DIR}/${key}-body.html`, m.html);
  fs.writeFileSync(`${MAIL_DIR}/${key}.html`, FRAME(m, `<iframe src="${key}-body.html"></iframe>`, attach)); await showPage(`${key}.html`, m.subject);
}

// Mask boxes (phase B redacts them): full bank numbers on the player's pay screen, sampled while it is on screen.
const masks = []; let maskTimer = null;
const MASK_JS = `[...document.querySelectorAll('.ds-bank__row')].filter(r => /iban|account|number|swift|bic|sort|routing|bsb|transit|clabe/i.test(r.querySelector('dt')?.textContent || '')).map(r => r.querySelector('dd').getBoundingClientRect()).filter(b => b.width > 0 && b.bottom > 0 && b.top < innerHeight).map(b => [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)])`;
function startMasks(p) { let last = ""; maskTimer = setInterval(async () => { const rects = await p.evaluate(MASK_JS).catch(() => null); if (!rects) return; const key = JSON.stringify(rects); if (key !== last) { last = key; masks.push({ t: rel(now()), rects }); } }, 100); }
function stopMasks() { clearInterval(maskTimer); masks.push({ t: rel(now()), rects: [] }); }
const fails = []; let id = "";
async function run(name, fn) { try { await fn(); } catch (e) { fails.push(`${name}: ${e.message.split("\n")[0]}`); await active?.screenshot({ path: `${FRAMES}/../fail-${name}.png` }).catch(() => {}); throw e; } }
sql("DELETE FROM auth_rate_limits"); // local only: several runs in 15 minutes trip the sign-in limit (10 per 15 min)
const admin = await tab("Admin"), player = await tab("Player");
for (const page of ctx.pages()) if (page.url().startsWith("chrome-extension://") && page.url().includes("onboarding")) await page.close().catch(() => {});

try {
  await run("setup", async () => {
    const p = admin; await focus(p); await login(p, CLOSER, PASS);
    await p.goto(`${B}/onboarding`); await p.waitForLoadState("networkidle"); await p.evaluate(CURSOR).catch(() => {});
    step(1, "Closer", "Register the player on the call: Pay in full");
    await hover(p, p.locator(".ds-progress-steps, [aria-label*='steps' i]").first(), "Stepper: 1 Onboarding current", 1200).catch(() => {});
    await type(p, p.locator("input[name=firstName]"), FIRST, "First name"); await type(p, p.locator("input[name=lastName]"), LAST, "Last name");
    await type(p, p.locator("input[name=playerEmail]"), EMAIL, "Email"); await type(p, p.locator("input[name=whatsapp_national]"), PHONE, "WhatsApp");
    await pick(p, p.locator("button[id$='-trigger']").filter({ hasText: "One Window or Two Window" }), "One Window", "Package");
    await type(p, p.locator("input[name=windows]"), "Winter 2027", "Windows");
    await hover(p, p.locator("button[id$='-trigger']").filter({ hasText: "Pay in full" }).first(), "Pay in full", 700);
    await type(p, p.locator("input[name=btPrice]"), "2500", "Bank transfer price"); await pause(700);
    await hover(p, p.getByText(/€2,630\.00/).first(), "Standard price €2,630.00", 1100); await hover(p, p.getByText(/Saving €/).first(), "Saving", 1000);
    await click(p, p.locator("button.ds-date-picker").filter({ hasText: "As agreed on the call" }), "Offer expiry date"); await pause(600);
    await click(p, p.locator("[role=grid] button:not([disabled]):visible").last(), "Last day"); await pause(500);
    await click(p, p.locator("input[name=offerExpiresTime]"), "Offer ends at"); await p.locator("input[name=offerExpiresTime]").fill("18:00"); await pause(400);
    await click(p, p.locator("button[id$='-trigger']").filter({ hasText: "Choose a country" }), "Country"); await pause(300); await p.keyboard.type("Germany", { delay: 60 }); await pause(400); await p.keyboard.press("Enter"); await pause(500);
    const zone = p.locator("button[id$='-trigger']").filter({ hasText: "Choose a time zone" });
    if (await zone.count()) { await click(p, zone, "Time zone"); await pause(400); await click(p, p.getByRole("option").first(), "Default zone"); }
    else await hover(p, p.getByText("Player's time zone").first(), "Time zone (default)", 600);
    await type(p, p.locator("input[name=payerName]"), NAME, "Payer"); await type(p, p.locator("input[name=payerEmail]"), EMAIL, "Payer email"); await type(p, p.locator("input[name=payerWhatsapp_national]"), PHONE, "Payer WhatsApp");
    await hover(p, p.locator("button.ds-date-picker").filter({ hasText: /\d{4}/ }).last(), "Strategy call date (today)", 700);
    await type(p, p.locator("input[name=letterGoal]"), LETTER.goal, "Goal");
    await type(p, p.locator("input[name=playingLevel]"), LETTER.level, "Playing level"); await pause(500);
    await tick(p, p.locator("input[name=playingLevelConfirmed]"), "Confirm level");
    await type(p, p.locator("input[name=targetLevel]"), LETTER.target, "Target"); await type(p, p.locator("input[name=firstMove]"), LETTER.firstMove, "First move");
    const pathway = p.locator("textarea[name=pathway]");
    if ((await pathway.inputValue()).trim()) await hover(p, pathway, "Why this pathway (default)", 900);
    else await type(p, pathway, LETTER.pathway, "Why this pathway");
    await pick(p, p.locator("button[id$='-trigger']").filter({ hasText: "Choose the route" }), "North America to Europe", "Route"); await pause(1200);
    const story = p.locator("button[id$='-trigger']").filter({ hasText: /case study/i });
    if (await story.count() && /Choose a case study/.test(await story.first().innerText())) await pick(p, story.first(), "No case study", "Case study");
    else await hover(p, p.getByText("Case study").first(), "Case study", 700);
    await tick(p, p.locator("input[name=consent]"), "Consent"); await pause(500);
    await click(p, p.getByRole("button", { name: "Save registration" }), "Save registration");
    await wait("save", async () => { for (let i = 0; i < 40 && !id; i++) { const r = sql(`SELECT s.id FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.player_email = '${EMAIL}' AND p.invite_link IS NOT NULL AND p.letter_snapshot_json IS NOT NULL`); if (r[0]) id = r[0].id; else await pause(1000); } });
    if (!id) throw new Error("no submission with invite link and letter snapshot");
    await pause(1800);
    // Admin view after setup.
    await login(p, ADMIN, PASS); await p.goto(`${B}/approvals/${encodeURIComponent(id)}`); await p.waitForLoadState("networkidle"); await p.evaluate(CURSOR).catch(() => {});
    marker("role", "Admin", "Registered: Onboarding done, Payment is current"); marker("hover", "Admin: stepper Onboarding done, Payment current"); await pause(1500);
    await hover(p, p.getByText(/Logins?/).first(), "Logins card (Resend login link)", 1400).catch(() => {});
    await hover(p, p.getByRole("heading", { name: "Payment plan" }).first(), "Payment plan", 1400).catch(() => {}); await wheel(p, 300);
  });

  await run("letter", async () => {
    const plan = sql(`SELECT reference FROM payment_plans WHERE submission_id = '${id}'`)[0];
    fs.mkdirSync(MAIL_DIR, { recursive: true });
    execSync(`npx tsx scripts/.demo-mails.tmp.ts ${JSON.stringify(id)} ${JSON.stringify(NAME)} ${JSON.stringify(EMAIL)}`, { cwd: PORTAL, stdio: "ignore" });
    // Page 1 of the letter (the investment and the amount now, drawn in Courier) at 160 dpi with pdftoppm (Homebrew poppler); sips (72 dpi) if it is missing.
    try { execFileSync("pdftoppm", ["-png", "-r", "160", "-f", "1", "-l", "1", "-singlefile", `${MAIL_DIR}/letter.pdf`, `${MAIL_DIR}/letter`], { stdio: "ignore" }); }
    catch { execSync(`sips -s format png ${MAIL_DIR}/letter.pdf --out ${MAIL_DIR}/letter.png`, { stdio: "ignore" }); }
    mails = JSON.parse(fs.readFileSync(`${MAIL_DIR}/mails.json`, "utf8"));
    step(2, "Email", "One email: the Acceptance Letter and the login"); await showMail("letter", "FUTXPERFORM-Acceptance-Letter.pdf");
    step(3, "Email", `Acceptance Letter PDF · ${plan.reference}`);
    fs.writeFileSync(`${MAIL_DIR}/pdf.html`, FRAME({ subject: "FUTXPERFORM-Acceptance-Letter.pdf", to: EMAIL }, `<img alt="Acceptance Letter" src="letter.png">`, "PDF"));
    await showPage("pdf.html", "Acceptance Letter PDF", 700);
    marker("hover", "Letter amounts"); await pause(3200);
  });

  await run("password", async () => {
    const p = player; await focus(p); const link = sql(`SELECT invite_link FROM payment_plans WHERE submission_id = '${id}'`)[0].invite_link.replace(/^https?:\/\/[^/]+/, B); // the stored origin is the portal's base URL
    await signOut(p); step(4, "Player", "Set a password from the email's button");
    await wait("open link", async () => { await p.goto(link); await p.waitForLoadState("networkidle"); }); await p.evaluate(CURSOR).catch(() => {}); await pause(1200);
    await type(p, p.locator("input[name=password]"), PLAYER_PASS, "Password"); await type(p, p.locator("input[name=confirmPassword]"), PLAYER_PASS, "Confirm password");
    await click(p, p.getByRole("button", { name: /Set password/ }), "Set password");
    await wait("set password", async () => { await p.waitForURL(u => !u.pathname.startsWith("/accept-invite"), { timeout: 30000 }); await p.waitForLoadState("networkidle"); });
    if (p.url().includes("/login")) await login(p, EMAIL, PLAYER_PASS);
    await wait("portal", () => settle(p));
  });

  await run("terms", async () => {
    const p = player; if (!p.url().includes("/player/home")) await wait("home", async () => { await p.goto(`${B}/player/home`); await settle(p); });
    step(5, "Player", "Step 1 Payment: Terms of Service, then the wizard"); await pause(1200);
    await hover(p, p.getByText("Welcome video").first(), "Locked step", 1200).catch(() => {});
    await hover(p, p.getByText("My profile").first(), "My profile locked", 900).catch(() => {});
    await wheel(p, 500); await wheel(p, 700);
    await tick(p, p.locator("input[name=terms]"), "Accept the Terms of Service"); await click(p, p.getByRole("button", { name: "Accept and continue" }), "Accept and continue");
    await wait("terms reload", async () => { await settle(p); await p.locator(".pay-wizard").first().waitFor({ timeout: 30000 }); }); await pause(800);
  });

  const cur = p => p.locator(".pay-wizard__step:not([hidden])"), cont = p => p.locator(".pay-wizard__nav").getByRole("button", { name: "Continue" });
  await run("wizard", async () => {
    const p = player; startMasks(p);
    await hover(p, cur(p).locator(".ds-price__value").first(), "Price"); await hover(p, cur(p).locator(".ds-price__saving").first(), "Saving");
    for (const row of await cur(p).locator(".ds-property").all()) await hover(p, row, "Plan row", 500);
    await hover(p, cur(p).getByText("Bank transfer").first(), "How you pay: Bank transfer", 1000); await click(p, cont(p), "Continue"); await pause(700);
    await hover(p, cur(p).locator(".ds-bank__reference").first(), "Payment reference", 1300);
    const own = (await cur(p).getByRole("tab", { selected: true }).textContent())?.trim();
    await click(p, cur(p).getByRole("tab", { name: "EUR" }), "EUR"); await pause(1200);
    if (own && own !== "EUR") { await click(p, cur(p).getByRole("tab", { name: own }), own); await pause(1200); }
    await hover(p, cur(p).getByText("Drag your proof here").first(), "Upload proof", 500);
    await p.locator(".pay-wizard__step:not([hidden]) input[type=file]").setInputFiles(path.join(ROOT, "capture/proof.png")); await pause(900);
    await hover(p, cur(p).getByText("proof.png").first(), "proof.png", 900).catch(() => {}); await click(p, cont(p), "Continue"); await pause(700);
    const rv = p.locator(".pay-review");
    for (const sec of await rv.locator(".pay-review__section").all()) await hover(p, sec, "Review row", 800);
    await click(p, rv.getByRole("button", { name: /Change\s*transfer/i }), "Change transfer"); await pause(1300); await click(p, cont(p), "Continue"); await pause(1000);
    await click(p, p.locator(".pay-review").getByRole("button", { name: /Preview/ }), "Preview proof"); await pause(1800); await p.keyboard.press("Escape"); await pause(700);
    await hover(p, p.locator(".pay-review__total"), "You send", 1100);
    await click(p, p.locator(".pay-review").getByRole("button", { name: /Copy/ }).first(), "Copy reference"); await pause(800);
    await tick(p, p.locator("input[name=sentTick]"), "I sent the transfer"); await pause(600);
    await click(p, p.locator(".pay-review").getByRole("button", { name: "Send proof" }), "Send proof");
    await wait("send proof", async () => { await settle(p); await p.getByText("Payment sent, we're verifying").first().waitFor({ timeout: 30000 }); });
    stopMasks(); step(6, "Player", "Proof sent: we're verifying, steps 2 to 6 open"); await pause(1300);
    for (const row of await p.locator(".ds-result__row").all()) await hover(p, row, "Receipt row", 450);
    await hover(p, p.getByText("Welcome video").first(), "Step 2 open", 1400).catch(() => {});
  });

  await run("funds", async () => {
    const p = admin; await focus(p);
    await wait("approvals", async () => { await p.goto(`${B}/approvals/${encodeURIComponent(id)}`); await p.waitForLoadState("networkidle"); }); await p.evaluate(CURSOR).catch(() => {});
    step(7, "Admin", "Check the proof, record €2,500.00, Funds received"); await pause(1200);
    await click(p, p.getByRole("button", { name: "Proof checked" }), "Proof checked"); await p.getByText("Proof checked.").first().waitFor(); await pause(1200);
    const f = p.locator('form[aria-label="Record payment"]'); await type(p, f.locator("input[name=amount]"), "2500", "Amount");
    await click(p, f.getByText("Pick a date").first(), "Date"); await click(p, p.locator('[data-today] button, .rdp-today button, button[aria-label^="Today"]').first(), "Today");
    await click(p, f.getByRole("button", { name: "Record payment" }), "Record payment"); await p.getByText("Payment recorded.").first().waitFor(); await pause(1200);
    await click(p, p.getByRole("button", { name: "Funds received" }), "Funds received");
    const confirm = p.getByRole("dialog").getByRole("button", { name: /Funds received|Confirm/ });
    if (await confirm.count()) await click(p, confirm.first(), "Confirm");
    await p.getByText(/Funds received\. The player is in\./).first().waitFor({ timeout: 30000 }); await pause(1300);
    await hover(p, p.getByRole("heading", { name: "Evidence log" }), "Evidence log", 700); await wheel(p, 400); await pause(1000);
  });

  await run("youre", async () => {
    step(8, "Email", "You're in. Go do Step 1"); await showMail("youre");
    const p = player; await focus(p);
    await wait("step 1", async () => { await p.goto(`${B}/player/home?step=onboarding`); await settle(p); await p.getByText("You're in").first().waitFor(); });
    steps.at(-1).role = "Player"; marker("hover", "Step 1: You're in"); await pause(2200);
    await click(p, p.getByRole("button", { name: "Continue" }).first(), "Continue to step 2"); await pause(2500);
  });

  const setup = p => p.locator('[aria-label="Setup steps"]');
  await run("cv", async () => {
    const p = player; await focus(p);
    step(9, "Player", "CV upload: the player's own CV, one PDF");
    await hover(p, setup(p), "Setup steps", 900).catch(() => {});
    await click(p, setup(p).getByText("CV information").first(), "CV information");
    await wait("cv step", async () => { await p.waitForURL(u => u.search.includes("step=cv")); await p.locator(".cv-card__main").waitFor(); await settle(p, 1200); });
    await hover(p, p.locator(".cv-card__progress"), "CV progress", 2000);
    await hover(p, p.getByText("Upload my own CV").first(), "Upload my own CV", 900);
    await hover(p, p.locator(".cv-card__main").getByText("Drag your PDF here").first(), "Drop zone", 600).catch(() => {});
    await p.locator(".cv-card__main input[type=file]").first().setInputFiles(SAMPLES.cv); await pause(900);
    await hover(p, p.getByText(path.basename(SAMPLES.cv)).first(), "CV file", 900).catch(() => {});
    await click(p, p.locator(".cv-card__main").getByRole("button", { name: "Upload", exact: true }), "Upload");
    await wait("cv upload", async () => { await p.getByText("We are doing a quick check").first().waitFor({ timeout: 30000 }); await settle(p, 1000); });
    await hover(p, p.locator(".cv-card__pdf").first(), "The CV you uploaded", 2600).catch(() => {});
    await hover(p, p.locator(".cv-card__progress"), "Quick check", 900);

    const a = admin; await focus(a); marker("role", "Admin", "CV Review: open the PDF, then approve");
    await wait("cv review", async () => { await a.goto(`${B}/cv-review`); await a.waitForLoadState("networkidle"); }); await a.evaluate(CURSOR).catch(() => {}); await pause(900);
    const row = a.getByRole("link", { name: NAME, exact: true }).first();
    await hover(a, row, "Queue: Needs an admin", 1900);
    await click(a, row, "Open the player's CV");
    await wait("cv detail", async () => { await a.waitForURL(u => /\/cv-review\/.+/.test(u.pathname)); await a.getByRole("heading", { name: "Next step" }).waitFor(); await a.waitForLoadState("networkidle"); }); await a.evaluate(CURSOR).catch(() => {}); await pause(900);
    await hover(a, a.locator(".cv-review__hint").first(), "Approve unlocks after the PDF", 1200).catch(() => {});
    await click(a, a.getByRole("link", { name: "Open PDF" }).first(), "Open PDF");
    // The first PDF view compiles the viewer in dev: wait (sped up in phase B) until the page is drawn, then show it at 1x.
    await wait("pdf", async () => { await a.getByRole("dialog").getByText(/Page 1 of/).first().waitFor({ timeout: 60000 }); await pause(500); }); marker("hover", "CV PDF"); await pause(2600);
    await a.keyboard.press("Escape"); await pause(900);
    await click(a, a.getByRole("button", { name: "Approve", exact: true }).first(), "Approve"); await pause(700);
    await click(a, a.getByRole("dialog").getByRole("button", { name: "Approve", exact: true }), "Confirm approve");
    await wait("approve", async () => { await a.getByText("Approved. Nothing more to do.").first().waitFor({ timeout: 30000 }); }); await pause(1200);
    await hover(a, a.getByRole("heading", { name: "History" }), "History", 1400); await wheel(a, 300); await pause(1500);

    await focus(p); marker("role", "Player", "CV approved: ready for partners");
    await wait("cv approved", async () => { await p.goto(`${B}/player/home?step=cv`); await settle(p); await p.locator(".cv-card__main").getByText("Open CV").first().waitFor(); }); await pause(900);
    await hover(p, p.locator(".cv-card__progress"), "CV approved", 2400);
  });

  await run("video", async () => {
    const p = player; await focus(p);
    step(10, "Player", "Video highlights: photos, a clip, the on-screen label");
    await click(p, setup(p).getByText("Footage").first(), "Footage");
    const part = () => p.locator(".footage-wizard__part:not([hidden])"), next = label => p.locator(".footage-form__send").getByRole("button", { name: label });
    const quiet = async label => wait(label, async () => { await p.waitForFunction(() => !document.querySelector(".footage-wizard__part:not([hidden]) .ds-file-slot__bar")); await pause(400); });
    await wait("footage step", async () => { await p.waitForURL(u => u.search.includes("step=video")); await p.locator(".footage-wizard").waitFor(); await settle(p, 1200); });
    await hover(p, p.locator(".video-step__progress"), "Video progress", 1800);
    for (const [i, file] of SAMPLES.photos.entries()) {
      const slot = part().locator(".ds-file-slot:not(.ds-file-slot--filled)").first();
      await hover(p, slot, `Photo ${i + 1}`, 900);
      await slot.locator("input[type=file]").setInputFiles(file); await quiet(`photo ${i + 1}`); await pause(700);
    }
    await hover(p, part().locator(".ds-file-slot--filled").first(), "Photos added", 900);
    await click(p, next("Next: Clips"), "Next: Clips"); await pause(900);
    const clipSlot = part().locator(".ds-file-slot").first();
    await hover(p, clipSlot, "Clip 1", 500);
    await clipSlot.locator("input[type=file]").setInputFiles(SAMPLES.clip); await quiet("clip"); await pause(800);
    await type(p, part().getByPlaceholder("e.g. Header goal from a corner").first(), CLIP_TITLE, "Clip title");
    await hover(p, part().locator(".ds-file-slot--filled").first(), "Clip uploaded", 900);
    await click(p, next("Next: Details"), "Next: Details"); await pause(900);
    await type(p, part().getByPlaceholder("e.g. White shirt, number 9"), "White shirt, number 9", "Clip note");
    await type(p, part().getByPlaceholder("e.g. Alex Cruz, striker, 2026"), ON_SCREEN, "On-screen label");
    await click(p, next("Next: Review & send"), "Next: Review & send"); await pause(1200);
    for (const card of await part().locator(".review-card").all()) await hover(p, card, "Review card", 1300);
    await hover(p, part().locator(".ds-readiness").first(), "Ready to send", 900).catch(() => {});
    await click(p, next("Send for review"), "Send for review");
    await wait("send footage", async () => { await p.locator(".player-video-step").getByText("In review", { exact: true }).first().waitFor({ timeout: 30000 }); await settle(p, 1000); });
    await pause(900); await hover(p, p.locator(".player-video-step").getByText("In review", { exact: true }).first(), "In review", 2600);
    await hover(p, p.locator(".player-video-step").getByText("Your footage").first(), "Your footage", 1800).catch(() => {});
    await hover(p, p.locator(".video-step__progress"), "Video progress", 2000);
  });

  await run("next", async () => {
    const p = admin; await focus(p);
    await wait("approvals", async () => { await p.goto(`${B}/approvals/${encodeURIComponent(id)}`); await p.waitForLoadState("networkidle"); }); await p.evaluate(CURSOR).catch(() => {});
    step(11, "Admin", "Next: Shortlist and Opportunities, locked for now"); await pause(1200);
    const stops = p.locator('[aria-label="Player progress"] .progress-step');
    for (const [i, label] of [[2, "CV Upload: Approved"], [3, "Video Highlights: In review"], [4, "Shortlist: coming soon"], [5, "Opportunities: coming soon"]]) await hover(p, stops.nth(i), label, i > 3 ? 2400 : 1800);
    await pause(2500);
  });
} catch {}

await cdp?.send("Page.stopScreencast").catch(() => {}); await pause(400);
const end = rel(now()); if (steps.at(-1)) steps.at(-1).tEnd ??= end;
fs.writeFileSync(path.join(HERE, "marks.json"), JSON.stringify({
  seed: SEED, size, durationMs: end, steps, waits, typing, markers, masks,
  player: { name: NAME, email: EMAIL, whatsapp: `+1${PHONE}`, letter: LETTER }, fails,
}, null, 2) + "\n");
// raw.mp4: the frames at their real times (concat with durations), constant 30 fps, full window size.
const lines = [];
for (let i = 0; i < frames.length; i++) { const next = frames[i + 1]?.t ?? frames[0].t + end; lines.push(`file '${FRAMES}/${frames[i].n}.jpg'`, `duration ${Math.max((next - frames[i].t) / 1000, 0.001).toFixed(3)}`); }
lines.push(`file '${FRAMES}/${frames.at(-1).n}.jpg'`); fs.writeFileSync(`${FRAMES}/concat.txt`, lines.join("\n"));
fs.mkdirSync(path.join(ROOT, "assets"), { recursive: true });
execSync(`ffmpeg -y -loglevel error -f concat -safe 0 -i ${FRAMES}/concat.txt -vf "fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p" -c:v libx264 -crf 16 -preset medium ${path.join(ROOT, "assets/raw.mp4")}`);
console.log(JSON.stringify({ seed: SEED, steps: steps.length, frames: frames.length, seconds: end / 1000, fails }));
process.exit(0);
