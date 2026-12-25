/**
 * Captures the onboarding deck from STAGING (`pnpm run capture:staging`): one fresh made-up player goes through the real onboarding on
 * https://portal-staging.futxperform1.workers.dev, and every frame in sequence.ts is a full-page screenshot of the real UI.
 *
 *   closer     registers the player on Onboard Player, then opens the stored Acceptance Letter PDF
 *   player     sets a password, pays through the wizard (proof of payment + invoice details), sees You're in, builds and approves the CV
 *   funds approver (the demo admin, a funds reviewer)  checks the proof, records the payment and ticks Funds Received
 *   admin      reviews the CV answers and uploads the CV PDF
 *
 * Safety (the run stops at the first one that fails, before anything is written):
 * - it refuses any host but the staging portal, and `/api/health` must report `environment: staging`;
 * - staging's GHL sync switch (`ghl_staging_writes`) must be absent, so no registration can reach GHL (it is read only otherwise too);
 * - the browser blocks every write except the few calls this flow makes, and drops the web-vitals beacon, so a stray click cannot change anything else;
 * - D1 is only read (the set-password link of the player this run created);
 * - the real people staging lists show (other players, GHL leads) are blurred or replaced, and the demo player's address is shown as @example.test.
 *
 * Usage: pnpm --filter @fxp/demo-slides run capture:staging [-- --run 2] [--resume] [--only closer,funds] [--check]
 *   --run N     the demo player is chpecson+demoslide<N>@gmail.com (default: the next number nobody used)
 *   --resume    keep the shots and continue a run that stopped (state in $TMPDIR/demo-slides/state-N.json)
 *   --only      run just these phases (closer, account, pay, invoice, funds, in, cv, admin-cv, approve-cv); implies --resume
 *   --check     run the safety checks and stop
 * Reads the demo staff password from ~/.config/fxp/staging-demo.env; never prints it.
 */
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import type { Browser, BrowserContext, Page } from "playwright-core";
import { launchBrowser } from "./browser";
import { DOM_CLEANUP_SCRIPT, stagingCleanupScript } from "./mask";
import { deviceOf, DEVICES, FRAME_COUNT, locate, SEQUENCE, shotPath, type Device } from "./sequence";
import { INDEX_PATH, renderDeck } from "./sequence-html";
import { startStaticServer } from "./server-util";
import {
  ADMIN_EMAIL,
  assertStagingHealth,
  assertStagingUrl,
  CLOSER_EMAIL,
  DEMO_PLAYER,
  demoPlayerEmail,
  demoStaffPassword,
  STAGING_URL,
  stagingD1,
} from "./staging-lib";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(HERE, "..");
const REPO_ROOT = path.resolve(PKG_ROOT, "../..");
const SHOTS_DIR = path.join(PKG_ROOT, "shots");
const WORK_DIR = path.join(process.env.TMPDIR ?? tmpdir(), "demo-slides");

/** Staff shots are 1440 x 900 at 1x (a full-page PNG stays a few hundred KB); player shots are iPhone 11, 414 x 896 at 2x. */
const SCALE: Record<Device, number> = { web: 1, mobile: 2 };

const PHASES = ["closer", "account", "pay", "invoice", "funds", "in", "cv", "admin-cv", "approve-cv"] as const;
type Phase = (typeof PHASES)[number];

type State = { run: number; email: string; password: string; submissionId?: string; reference?: string; accountId?: string; done: Phase[] };

// ---------------------------------------------------------------------------------------------------------------------------------
// Arguments, state and the safety checks
// ---------------------------------------------------------------------------------------------------------------------------------

function parseArgs(argv: string[]) {
  const args = { run: 0, resume: false, only: null as Phase[] | null, check: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") continue;
    else if (arg === "--run") args.run = Number(argv[++i]);
    else if (arg === "--resume") args.resume = true;
    else if (arg === "--check") args.check = true;
    else if (arg === "--only") {
      const phases = (argv[++i] ?? "").split(",").filter(Boolean);
      for (const phase of phases) if (!PHASES.includes(phase as Phase)) throw new Error(`Unknown phase "${phase}". Phases: ${PHASES.join(", ")}.`);
      args.only = phases as Phase[];
      args.resume = true;
    } else throw new Error(`Unknown argument ${arg}.`);
  }
  return args;
}

const statePath = (run: number) => path.join(WORK_DIR, `state-${run}.json`);

function loadState(run: number): State | null {
  return existsSync(statePath(run)) ? (JSON.parse(readFileSync(statePath(run), "utf8")) as State) : null;
}

function saveState(state: State): void {
  mkdirSync(WORK_DIR, { recursive: true });
  writeFileSync(statePath(state.run), JSON.stringify(state, null, 2), { mode: 0o600 });
}

/** The first `demoslide<N>` number no account uses yet. */
function nextRunNumber(): number {
  const rows = stagingD1(REPO_ROOT, "SELECT email FROM account WHERE email LIKE 'chpecson+demoslide%@gmail.com'");
  const used = rows.map(row => Number(/demoslide(\d+)@/.exec(String(row.email))?.[1] ?? 0));
  return Math.max(0, ...used) + 1;
}

/** Everything that must hold before the first browser opens. Throws with the reason; nothing has been written yet. */
async function safetyChecks(): Promise<string> {
  const base = process.env.DEMO_BASE_URL ?? STAGING_URL;
  assertStagingUrl(base);
  if (process.env.DEMO_BASE_URL && process.env.DEMO_BASE_URL.replace(/\/+$/, "") !== STAGING_URL) throw new Error("DEMO_BASE_URL must be the staging portal, or unset.");
  const response = await fetch(`${STAGING_URL}/api/health`, { redirect: "error" });
  const { version } = assertStagingHealth(await response.json());
  const sync = stagingD1(REPO_ROOT, "SELECT key FROM portal_settings WHERE key = 'ghl_staging_writes'");
  if (sync.length) throw new Error("Staging's GHL sync switch (ghl_staging_writes) is on, so a registration could reach production GHL. Ask an admin to turn it off, then run again.");
  return version;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// The browser: contexts that can only make the calls this flow makes
// ---------------------------------------------------------------------------------------------------------------------------------

/** Writes to staging this flow makes. Any other POST, PUT, PATCH or DELETE is blocked and fails the run. */
const ALLOWED_WRITES: [RegExp, RegExp][] = [
  [/^POST$/, /^\/api\/auth\//],
  [/^POST$/, /^\/api\/onboarding$/],
  [/^(POST|PUT|PATCH|DELETE)$/, /^\/api\/player\//],
  [/^POST$/, /^\/api\/approvals\/[^/]+\/plan$/],
  [/^POST$/, /^\/api\/cv-review\/[^/]+\/file$/],
];
/** Fired by the portal on its own: dropped, so the run adds nothing to staging's web-vitals. */
const DROPPED = /^\/api\/web-vitals$/;

const blocked: string[] = [];
type Issue = { kind: "console" | "pageerror" | "http" | "requestfailed"; url: string; text: string };
const issues: Issue[] = [];

function watch(page: Page): void {
  page.on("console", msg => { if (msg.type() === "error") issues.push({ kind: "console", url: page.url(), text: msg.text().slice(0, 240) }); });
  page.on("pageerror", err => issues.push({ kind: "pageerror", url: page.url(), text: err.message.slice(0, 240) }));
  page.on("response", res => { if (res.status() >= 400) issues.push({ kind: "http", url: new URL(res.url()).pathname, text: `${res.request().method()} ${res.status()}` }); });
  page.on("requestfailed", req => {
    const reason = req.failure()?.errorText ?? "failed";
    if (/BLOCKED_BY_CLIENT|ERR_ABORTED/i.test(reason)) return;
    issues.push({ kind: "requestfailed", url: new URL(req.url()).pathname, text: `${req.method()} ${reason}` });
  });
}

async function newContext(browser: Browser, device: Device, storage?: Awaited<ReturnType<BrowserContext["storageState"]>>): Promise<BrowserContext> {
  const { viewport, isMobile } = DEVICES[device];
  const ctx = await browser.newContext({ viewport, isMobile, hasTouch: isMobile, colorScheme: "dark", deviceScaleFactor: SCALE[device], storageState: storage });
  await ctx.addInitScript(DOM_CLEANUP_SCRIPT);
  ctx.on("page", watch);
  await ctx.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    if (method === "GET" || method === "HEAD" || method === "OPTIONS") return route.continue();
    if (url.hostname === new URL(STAGING_URL).hostname) {
      if (DROPPED.test(url.pathname)) return route.abort("blockedbyclient");
      if (ALLOWED_WRITES.some(([m, p]) => m.test(method) && p.test(url.pathname))) return route.continue();
    }
    blocked.push(`${method} ${url.hostname}${url.pathname}`);
    return route.abort("blockedbyclient");
  });
  return ctx;
}

function assertNothingBlocked(where: string): void {
  if (blocked.length) throw new Error(`${where}: the browser blocked a write this flow does not make: ${[...new Set(blocked)].join(", ")}`);
}

async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto(`${STAGING_URL}/login`, { waitUntil: "networkidle" });
  const result = await page.evaluate(
    async ({ email: user, password: secret }) => {
      const response = await fetch("/api/auth/sign-in/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: user, password: secret }) });
      return { ok: response.ok, status: response.status };
    },
    { email, password },
  );
  if (!result.ok) throw new Error(`Sign-in failed for ${email}: HTTP ${result.status}.`);
}

/** A signed-in page for one role in one phase. */
async function session(browser: Browser, device: Device, email: string, password: string): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await newContext(browser, device);
  const page = await ctx.newPage();
  await signIn(page, email, password);
  return { ctx, page };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Taking a frame
// ---------------------------------------------------------------------------------------------------------------------------------

/** The staff sidebar is sticky and one screen high: stretch it so a full-page shot has a sidebar all the way down. */
const STRETCH_SIDEBAR_CSS = ".app-sidebar{position:relative!important;height:auto!important;min-height:100svh;align-self:stretch!important}";

/** A full-page shot resizes the page for a moment; a width transition (the sidebar's) would be caught half way, so every shot runs without transitions and animations. */
const NO_MOTION_CSS = "*,*::before,*::after{transition:none!important;animation:none!important}";

/** The player's floating bottom bar sits at the bottom of the first screen; in a full-page shot put it at the bottom of the page. */
const DOCK_PLAYER_NAV = `(() => {
  const nav = document.querySelector('nav[aria-label="Pages"]');
  if (!nav) return;
  let el = nav;
  while (el && el !== document.body && getComputedStyle(el).position !== 'fixed') el = el.parentElement;
  if (!el || el === document.body) return;
  const h = document.documentElement.scrollHeight;
  el.style.position = 'absolute';
  el.style.bottom = 'auto';
  el.style.top = (h - el.getBoundingClientRect().height - 24) + 'px';
})();`;

/** The shot rewrites the demo player's address inside fields (stagingCleanupScript keeps the real value in data-demo-orig); put it back so a form still sends what the player typed. */
const RESTORE_FIELDS = `(() => { for (const el of document.querySelectorAll('[data-demo-orig]')) { el.value = el.getAttribute('data-demo-orig'); el.removeAttribute('data-demo-orig'); } })();`;

/** A dialog's dimmed backdrop is fixed to the first screen; in a full-page shot let it cover the whole page (the dialog stays where the player or reviewer saw it). */
const STRETCH_OVERLAY = `(() => {
  const h = document.documentElement.scrollHeight;
  for (const el of document.querySelectorAll('[data-state="open"]')) {
    const box = el.getBoundingClientRect();
    if (getComputedStyle(el).position !== 'fixed' || box.width < innerWidth - 2 || box.height < innerHeight - 2) continue;
    el.style.position = 'absolute';
    el.style.top = '0px';
    el.style.left = '0px';
    el.style.width = '100%';
    el.style.height = h + 'px';
  }
})();`;

const frames = new Set<string>();

function pngSize(file: string): { width: number; height: number } {
  const bytes = readFileSync(file);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** Saves one frame of sequence.ts as a full-page screenshot, with the real people and bank details covered. */
async function snap(page: Page, id: string, options: { blurRows?: string[]; settleMs?: number } = {}): Promise<void> {
  const { step, index, frame } = locate(id);
  const device = deviceOf(frame);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(options.settleMs ?? 600);
  await page.evaluate(css => { if (!document.getElementById("demo-stretch")) { const s = document.createElement("style"); s.id = "demo-stretch"; s.textContent = css; document.head.append(s); } }, device === "web" ? `${NO_MOTION_CSS}${STRETCH_SIDEBAR_CSS}` : NO_MOTION_CSS);
  if (device === "mobile") await page.evaluate(DOCK_PLAYER_NAV);
  await page.evaluate(DOM_CLEANUP_SCRIPT);
  await page.evaluate(stagingCleanupScript(options.blurRows ?? []));
  await page.evaluate(STRETCH_OVERLAY);
  await page.waitForTimeout(250);
  const rel = shotPath(step, index, frame);
  const file = path.join(PKG_ROOT, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  await page.screenshot({ path: file, fullPage: true });
  await page.evaluate(RESTORE_FIELDS);
  const size = pngSize(file);
  const expectedWidth = DEVICES[device].viewport.width * SCALE[device];
  if (size.width !== expectedWidth) throw new Error(`${rel} is ${size.width}px wide, expected ${expectedWidth}.`);
  frames.add(id);
  console.log(`  captured ${rel} (${size.width} x ${size.height})`);
}

async function open(page: Page, route: string, settleMs = 1200): Promise<void> {
  await page.goto(`${STAGING_URL}${route}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(settleMs);
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Made-up files the flow uploads
// ---------------------------------------------------------------------------------------------------------------------------------

async function makeFiles(browser: Browser, reference: string): Promise<{ proof: string; photo: string; cvPdf: string }> {
  mkdirSync(WORK_DIR, { recursive: true });
  const files = { proof: path.join(WORK_DIR, "proof.png"), photo: path.join(WORK_DIR, "photo.png"), cvPdf: path.join(WORK_DIR, "cv-demo.pdf") };
  const ctx = await browser.newContext({ viewport: { width: 700, height: 460 } });
  const page = await ctx.newPage();
  await page.setContent(`<body style="margin:0;font-family:Helvetica,Arial,sans-serif;background:#fff;color:#111"><div style="padding:36px"><h2 style="margin:0 0 6px">Transfer confirmation (demo)</h2><p style="margin:0 0 22px;color:#555">Made up for the FUTXPERFORM onboarding slides. Not a real payment.</p><table style="font-size:18px;line-height:1.9"><tr><td style="color:#666;padding-right:28px">Amount</td><td><b>EUR 2,500.00</b></td></tr><tr><td style="color:#666">To</td><td>FUTXPERFORM LTD</td></tr><tr><td style="color:#666">Reference</td><td>${reference}</td></tr><tr><td style="color:#666">Status</td><td style="color:#0a7a3b"><b>Completed</b></td></tr></table></div></body>`);
  await page.screenshot({ path: files.proof });
  await page.setViewportSize({ width: 600, height: 800 });
  await page.setContent(`<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1b1b1b"/><stop offset="1" stop-color="#3a2f17"/></linearGradient></defs><rect width="600" height="800" fill="url(#g)"/><circle cx="300" cy="300" r="120" fill="#c9a24a"/><path d="M80 800 C80 560 200 470 300 470 C400 470 520 560 520 800 Z" fill="#c9a24a"/><text x="300" y="740" font-family="Helvetica,Arial" font-size="34" fill="#111" text-anchor="middle" font-weight="700">DEMO PLAYER</text></svg></body>`);
  await page.screenshot({ path: files.photo });
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.setContent(`<body style="margin:0;font-family:Helvetica,Arial,sans-serif;color:#111"><div style="padding:48px"><h1 style="margin:0">${DEMO_PLAYER.first} ${DEMO_PLAYER.last}</h1><p style="color:#8a6d1f;font-weight:700;margin:4px 0 24px">Striker / Right Winger &middot; Demo FXP CV</p><p>Direct centre-forward and wide attacker who attacks space behind the back line, presses from the front and finishes cleanly with both feet.</p><h3>Club history</h3><p>CD Ejemplo B, Spain, 2024 to 2026</p><h3>Stats 2025/26</h3><p>28 appearances &middot; 16 goals &middot; 7 assists</p><p style="margin-top:40px;color:#777;font-size:12px">Demo CV made up for the FUTXPERFORM onboarding slides. Not a real player.</p></div></body>`);
  await page.pdf({ path: files.cvPdf, format: "A4", printBackground: true });
  await ctx.close();
  return files;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// The phases
// ---------------------------------------------------------------------------------------------------------------------------------

type Run = { browser: Browser; state: State; staffPassword: string; files: { proof: string; photo: string; cvPdf: string } };

/** Closer: Onboard Player (lead lookup, the form), save, the registration, the stored letter. */
async function phaseCloser({ browser, state, staffPassword }: Run): Promise<void> {
  const { ctx, page } = await session(browser, "web", CLOSER_EMAIL, staffPassword);
  try {
    await open(page, "/onboarding", 2000);
    await snap(page, "onboard-player");

    // Lead lookup: the real search runs; its matches are real leads, so the shot shows made-up ones in their place.
    const find = page.getByRole("combobox", { name: "Find the lead" });
    await find.click();
    await find.fill("mateo");
    await page.getByRole("option").first().waitFor({ timeout: 30_000 });
    await snap(page, "lead-search");
    await find.fill("");
    // The form saves a draft in the browser; start the filled-in frame from an empty form, not "earlier answers were restored".
    await page.addInitScript(() => localStorage.removeItem("fxp-onboarding-draft"));
    await open(page, "/onboarding", 1500);

    const form = page.getByRole("form", { name: "Player Onboarding" });
    const pick = async (name: string, option: string) => {
      await form.getByRole("combobox", { name: new RegExp(`^${name}`) }).click();
      await page.getByRole("option", { name: option, exact: true }).click();
    };
    const tick = async (button: string, labels: string[]) => {
      await form.getByRole("button", { name: new RegExp(`^${button}`) }).click();
      for (const label of labels) await page.getByRole("checkbox", { name: label, exact: true }).check();
      await page.keyboard.press("Escape");
    };
    await page.getByRole("button", { name: "Expand all sections" }).click();
    await form.getByRole("textbox", { name: "First name *" }).fill(DEMO_PLAYER.first);
    await form.getByRole("textbox", { name: "Last name *" }).fill(DEMO_PLAYER.last);
    await form.getByRole("textbox", { name: "Player's email address *" }).fill(state.email);
    await form.getByRole("textbox", { name: "WhatsApp number *" }).fill("202 555 0147");
    await pick("Country \\*", "Spain");
    await form.getByRole("button", { name: /^Date of birth/ }).click();
    const calendar = page.getByRole("dialog");
    await calendar.getByRole("combobox", { name: "Choose the Year" }).selectOption("2004");
    await calendar.getByRole("combobox", { name: "Choose the Month" }).selectOption("June");
    await calendar.getByRole("button", { name: /June 14(th)?, 2004/ }).click();
    await tick("Passports", ["Spain", "Italy"]);
    await tick("Positions", ["Striker (ST)", "Right Winger (RW)"]);
    await pick("Program \\*", "Two Window");
    await form.getByRole("combobox", { name: /^Price/ }).click();
    await page.getByRole("option").first().click();
    if (/Choose a currency/.test(await form.getByRole("combobox", { name: /^Currency \*/ }).innerText())) await pick("Currency \\*", "EUR");
    await form.getByRole("radio", { name: "72 hours" }).check();
    await form.getByRole("radio", { name: "Yes", exact: true }).check();
    await form.getByRole("radio", { name: "Committed Two Window" }).check();
    await pick("Window 1 \\*", "Early 2027 (Jan to Mar)");
    await pick("Window 1 level", "Semi pro");
    await pick("Why window 1", "Regular game time is the fastest way to raise your level.");
    await pick("Window 2 timing", "12 months later");
    await pick("Window 2 level", "Low pro");
    await form.getByRole("combobox", { name: /^Why window 2/ }).click();
    await page.getByRole("option").first().click();
    await pick("Current level", "Semi pro");
    await pick("The move", "Move abroad for the first time");
    await tick("What it's for", ["Get regular men's minutes"]);
    await form.getByRole("checkbox", { name: "Western Europe", exact: true }).check();
    await pick("Target country", "Germany");
    await form.getByRole("checkbox", { name: /^I confirmed the route/ }).check();
    await form.getByRole("checkbox", { name: /has agreed to the privacy statement/ }).check();
    await snap(page, "form-filled");

    assertNothingBlocked("closer, before saving");
    const saved = page.waitForResponse(res => /\/api\/onboarding$/.test(res.url()) && res.request().method() === "POST", { timeout: 60_000 });
    await form.getByRole("button", { name: "Save registration" }).click();
    const response = await saved;
    const body = (await response.json().catch(() => ({}))) as { ok?: boolean; id?: string; reference?: string };
    if (response.status() !== 200 || !body.ok || !body.id) throw new Error(`Save registration answered ${response.status()}.`);
    state.submissionId = body.id;
    state.reference = body.reference;
    saveState(state);
    console.log(`  registered ${state.email} (${body.reference})`);
    await page.waitForLoadState("networkidle");

    await open(page, `/approvals/${state.submissionId}`, 2500);
    await snap(page, "registered");
    assertNothingBlocked("closer");

    // The stored Acceptance Letter PDF, fetched with the closer's session and drawn with pdf.js (the email address in it is covered).
    const letter = await ctx.request.get(`${STAGING_URL}/api/approvals/${state.submissionId}/letter`);
    if (letter.status() !== 200) throw new Error(`The letter PDF answered ${letter.status()}.`);
    await shootLetterPdf(browser, Buffer.from(await letter.body()));
  } finally {
    await ctx.close();
  }
}

/** Draws a PDF in a local page with pdf.js, covers every email address, phone number, bank number (IBAN, BIC) and the director's name in it, and shoots the page. */
async function shootLetterPdf(browser: Browser, pdf: Buffer): Promise<void> {
  const dir = path.join(WORK_DIR, "letter");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "letter.pdf"), pdf);
  const fromDesignSystem = createRequire(path.join(REPO_ROOT, "apps", "shared", "design-system", "package.json"));
  const fromReactPdf = createRequire(fromDesignSystem.resolve("react-pdf"));
  const pdfjsDir = path.join(path.dirname(fromReactPdf.resolve("pdfjs-dist/package.json")), "build");
  writeFileSync(
    path.join(dir, "pdf.html"),
    `<!doctype html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><style>
  * { box-sizing: border-box; }
  body { margin: 0; background: #1f1f1f; padding: 16px; display: flex; flex-direction: column; align-items: center; gap: 16px; }
  canvas { width: 100%; max-width: 900px; height: auto; border-radius: 6px; box-shadow: 0 8px 24px rgba(0,0,0,0.45); }
</style></head><body><script type="module">
  try {
    const pdfjsLib = await import("/pdfjs/pdf.min.mjs");
    pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
    const doc = await pdfjsLib.getDocument({ url: "/letter.pdf" }).promise;
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      document.body.appendChild(canvas);
      const context = canvas.getContext("2d");
      await page.render({ canvas, canvasContext: context, viewport }).promise;
      const text = await page.getTextContent();
      let label = "";
      for (const item of text.items) {
        const str = item.str.trim();
        if (!str) continue;
        const afterBankLabel = /^(IBAN|BIC|SWIFT|Sort code|Account number)|routing/i.test(label);
        label = str;
        const cover = /@|\\+\\d{8,}/.test(str) || afterBankLabel || /^[A-Z]{2}\\d{2}[A-Z0-9 ]{10,}$/.test(str) || /Gasking/.test(str);
        if (!cover) continue;
        const t = pdfjsLib.Util.transform(viewport.transform, item.transform);
        const height = Math.hypot(t[2], t[3]);
        context.fillStyle = "#2a2a2a";
        context.fillRect(t[4] - 4, t[5] - height * 1.05, item.width * viewport.scale + 8, height * 1.35);
      }
    }
    window.__pdfDone = true;
  } catch (err) {
    window.__pdfError = String(err && err.stack ? err.stack : err);
  }
</script></body></html>`,
  );
  const { url, close } = await startStaticServer({ rootDir: dir, aliases: { "/pdfjs/": pdfjsDir }, host: "127.0.0.1", port: 0 });
  const ctx = await browser.newContext({ viewport: DEVICES.web.viewport, deviceScaleFactor: SCALE.web, colorScheme: "dark" });
  try {
    const page = await ctx.newPage();
    await page.goto(`${url}/pdf.html`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => Boolean((window as unknown as { __pdfDone?: boolean; __pdfError?: string }).__pdfDone || (window as unknown as { __pdfError?: string }).__pdfError), { timeout: 60_000 });
    const error = await page.evaluate(() => (window as unknown as { __pdfError?: string }).__pdfError ?? "");
    if (error) throw new Error(`PDF render error: ${error}`);
    await snap(page, "letter-pdf");
  } finally {
    await ctx.close();
    await close();
  }
}

/** The set-password link the app stored on the plan (it is the one in the player's email); read from D1, never printed. */
function inviteLink(state: State): string {
  const rows = stagingD1(REPO_ROOT, `SELECT p.invite_link AS link FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id WHERE s.player_email = '${state.email}'`);
  const link = String(rows[0]?.link ?? "");
  if (!link.startsWith(`${STAGING_URL}/accept-invite?token=`)) throw new Error("No set-password link on the demo player's plan (staging's mail guard may have refused the address).");
  return link;
}

/** Player: open the link, choose a password. */
async function phaseAccount({ browser, state }: Run): Promise<void> {
  const ctx = await newContext(browser, "mobile");
  try {
    const page = await ctx.newPage();
    await page.goto(inviteLink(state), { waitUntil: "networkidle" });
    await page.getByRole("heading", { level: 1 }).waitFor();
    await snap(page, "invite", { settleMs: 1000 });
    for (const field of await page.locator('input[type="password"]').all()) await field.fill(state.password);
    await snap(page, "password-filled");
    await page.getByRole("button", { name: "Set password" }).click();
    await page.waitForURL(url => !url.pathname.startsWith("/accept-invite"), { timeout: 60_000 });
    assertNothingBlocked("account");
  } finally {
    await ctx.close();
  }
}

/** Player: Unpaid Home, the payment wizard up to "I have paid". */
async function phasePay({ browser, state, files }: Run): Promise<void> {
  const { ctx, page } = await session(browser, "mobile", state.email, state.password);
  try {
    await open(page, "/player/home", 2000);
    await snap(page, "unpaid-home");
    await page.getByRole("link", { name: /secure my spot/i }).click();
    await page.getByRole("heading", { name: "Your plan" }).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(800);
    await snap(page, "wizard-plan");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("heading", { name: "Pay and upload proof" }).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(1500);
    await page.locator('input[type="file"]').first().setInputFiles(files.proof);
    await page.getByText("proof.png", { exact: false }).first().waitFor({ timeout: 30_000 });
    await snap(page, "wizard-pay");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("heading", { name: "Review and send" }).waitFor({ timeout: 30_000 });
    await page.getByRole("checkbox", { name: /I sent/ }).check();
    await snap(page, "wizard-review");
    await page.getByRole("button", { name: "I have paid" }).click();
    await page.getByRole("form", { name: "Your invoice details" }).waitFor({ timeout: 60_000 });
    assertNothingBlocked("pay");
  } finally {
    await ctx.close();
  }
}

/** Player: the invoice details gate (it comes right after the proof), then Payment sent. */
async function phaseInvoice({ browser, state }: Run): Promise<void> {
  const { ctx, page } = await session(browser, "mobile", state.email, state.password);
  try {
    await open(page, "/player/home?step=onboarding", 2000);
    const invoice = page.getByRole("form", { name: "Your invoice details" });
    await invoice.waitFor({ timeout: 60_000 });
    await invoice.getByRole("textbox", { name: "Street address *" }).fill("22 Calle Ejemplo");
    await invoice.getByRole("textbox", { name: "City *" }).fill("Valencia");
    await invoice.getByRole("textbox", { name: "Postcode *" }).fill("46001");
    await invoice.getByRole("checkbox").check();
    await snap(page, "invoice-details");
    await invoice.getByRole("button", { name: "Save my invoice details" }).click();
    await page.getByRole("heading", { name: /Payment sent/ }).waitFor({ timeout: 60_000 });
    await snap(page, "payment-sent");
    assertNothingBlocked("invoice");
  } finally {
    await ctx.close();
  }
}

/** Funds approver (the demo admin, a funds reviewer): the queue, the proof, record the payment and tick Funds Received. */
async function phaseFunds({ browser, state, staffPassword }: Run): Promise<void> {
  const { ctx, page } = await session(browser, "web", ADMIN_EMAIL, staffPassword);
  try {
    await open(page, "/approvals", 1500);
    await page.getByRole("tab", { name: /Payments to check/ }).click();
    await page.getByText("Mateo Demoslide").first().waitFor({ timeout: 30_000 });
    await snap(page, "approvals-queue", { blurRows: ["tbody tr"] });
    await open(page, `/approvals/${state.submissionId}`, 2500);
    await snap(page, "proof-review");
    await page.getByRole("button", { name: "Funds Received" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor({ timeout: 30_000 });
    await snap(page, "funds-confirm");
    const saved = page.waitForResponse(res => /\/api\/approvals\/[^/]+\/plan$/.test(res.url()) && res.request().method() === "POST", { timeout: 60_000 });
    await dialog.getByRole("button", { name: "Funds Received" }).click();
    const response = await saved;
    if (response.status() !== 200) throw new Error(`Funds Received answered ${response.status()}.`);
    await page.getByText(/Funds received\. The player is in/).first().waitFor({ timeout: 60_000 });
    await page.waitForTimeout(2500);
    await snap(page, "funds-received");
    assertNothingBlocked("funds");
  } finally {
    await ctx.close();
  }
}

/** Player: You're in, then Home with the Window ready score. */
async function phaseIn({ browser, state }: Run): Promise<void> {
  const { ctx, page } = await session(browser, "mobile", state.email, state.password);
  try {
    await open(page, "/player/home", 2000);
    await page.getByRole("heading", { name: /You're in/ }).waitFor({ timeout: 30_000 });
    await snap(page, "youre-in");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.waitForTimeout(2500);
    await open(page, "/player/home", 2500);
    await page.getByRole("img", { name: /Window ready, 40 of 100/ }).waitFor({ timeout: 30_000 });
    await snap(page, "window-ready");
    assertNothingBlocked("in");
  } finally {
    await ctx.close();
  }
}

/** Player: confirm the details, build the CV, send it. */
async function phaseCv({ browser, state, files }: Run): Promise<void> {
  const { ctx, page } = await session(browser, "mobile", state.email, state.password);
  try {
    await open(page, "/player/home?step=details", 2000);
    await page.getByRole("button", { name: "My details are correct" }).click();
    await page.getByText("Details confirmed").waitFor({ timeout: 30_000 });
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("heading", { name: "Build your CV" }).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(1500);
    await page.locator('input[type="file"]').first().setInputFiles(files.photo);
    await page.getByRole("button", { name: "Remove photo" }).waitFor({ timeout: 30_000 });
    await page.getByRole("textbox", { name: "Place of birth *" }).fill("Valencia, Spain");
    await page.getByRole("textbox", { name: "Current club (optional)" }).fill("CD Ejemplo B");
    await page.getByRole("textbox", { name: "Height, centimetres" }).fill("181");
    await page.getByRole("textbox", { name: "Weight, kilograms" }).fill("74");
    await page.getByRole("combobox", { name: /^Preferred foot/ }).click();
    await page.getByRole("option", { name: "Right" }).first().click();
    await page.getByRole("textbox", { name: "Season (optional)" }).fill("2025/26");
    await page.getByRole("textbox", { name: "Appearances (optional)" }).fill("28");
    await page.getByRole("textbox", { name: "Goals (optional)" }).fill("16");
    await page.getByRole("textbox", { name: "Assists (optional)" }).fill("7");
    await page.getByRole("textbox", { name: "Club *", exact: true }).fill("CD Ejemplo B");
    await page.getByRole("textbox", { name: "Country or division *" }).fill("Spain, Tercera RFEF");
    await page.getByRole("textbox", { name: "Years *" }).fill("2024 to 2026");
    await page.getByRole("textbox", { name: "Language *" }).fill("Spanish");
    await page.getByRole("combobox", { name: /^Level \*/ }).click();
    await page.getByRole("option", { name: "Native" }).click();
    await page.getByRole("textbox", { name: /^About me/ }).fill(
      "Direct centre-forward and wide attacker who attacks space behind the back line, presses from the front and finishes cleanly with both feet. Strong in the air for my size and quick over ten metres. Looking for regular senior men's minutes at semi pro level in Northern or Central Europe.",
    );
    await page.getByText("Saved").first().waitFor({ timeout: 15_000 }).catch(() => undefined);
    await page.waitForTimeout(2000);
    await snap(page, "cv-form");
    await page.getByRole("button", { name: "Send to team" }).click();
    await page.getByText("With the team").first().waitFor({ timeout: 60_000 });
    await snap(page, "cv-sent");
    assertNothingBlocked("cv");
  } finally {
    await ctx.close();
  }
}

/** Admin: the CV Review queue, the answers, upload the CV PDF. */
async function phaseAdminCv({ browser, staffPassword, files, state }: Run): Promise<void> {
  const { ctx, page } = await session(browser, "web", ADMIN_EMAIL, staffPassword);
  try {
    await open(page, "/cv-review", 1500);
    // Both demo players are named alike: open the row that belongs to this run's player, by its contact id.
    const contact = stagingD1(REPO_ROOT, `SELECT c.contact_id AS id FROM player_cvs c JOIN account a ON a.id = c.player_account_id WHERE a.email = '${state.email}'`)[0]?.id;
    if (typeof contact !== "string") throw new Error("This run's player has no CV row on staging yet.");
    const row = page.locator(`a[href="/cv-review/${contact}"]`).first();
    await row.waitFor({ timeout: 30_000 });
    await snap(page, "cv-queue", { blurRows: ["tbody tr"] });
    await row.click();
    await page.getByRole("heading", { name: "Generate & Upload CV" }).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(1500);
    await snap(page, "cv-review");
    await page.locator('input[type="file"]').first().setInputFiles(files.cvPdf);
    const saved = page.waitForResponse(res => /\/api\/cv-review\/[^/]+\/file$/.test(new URL(res.url()).pathname) && res.request().method() === "POST", { timeout: 60_000 });
    await page.getByRole("button", { name: "Upload PDF" }).click();
    const response = await saved;
    if (response.status() !== 200) throw new Error(`The CV upload answered ${response.status()}.`);
    await page.getByText("Saved. The player was emailed.").waitFor({ timeout: 60_000 });
    await page.waitForTimeout(1500);
    await snap(page, "cv-uploaded");
    assertNothingBlocked("admin-cv");
  } finally {
    await ctx.close();
  }
}

/** Player: look at the CV, approve it, Home, the footage step. */
async function phaseApproveCv({ browser, state }: Run): Promise<void> {
  const { ctx, page } = await session(browser, "mobile", state.email, state.password);
  try {
    await open(page, "/player/home?step=cv", 2000);
    const approve = page.getByRole("button", { name: "Approve" });
    // A resumed run may find the CV approved already (the click went through, a later step failed): go on to Home.
    if (await approve.waitFor({ timeout: 30_000 }).then(() => true, () => false)) {
      await snap(page, "cv-ready");
      await approve.click();
      await page.waitForTimeout(4000);
    }
    await open(page, "/player/home", 2500);
    await page.getByRole("img", { name: /Window ready, 80 of 100/ }).waitFor({ timeout: 30_000 });
    await snap(page, "cv-approved");
    await open(page, "/player/home?step=video", 3000);
    await snap(page, "highlights");
    assertNothingBlocked("approve-cv");
  } finally {
    await ctx.close();
  }
}

const RUNNERS: Record<Phase, (run: Run) => Promise<void>> = {
  closer: phaseCloser,
  account: phaseAccount,
  pay: phasePay,
  invoice: phaseInvoice,
  funds: phaseFunds,
  in: phaseIn,
  cv: phaseCv,
  "admin-cv": phaseAdminCv,
  "approve-cv": phaseApproveCv,
};

// ---------------------------------------------------------------------------------------------------------------------------------

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const version = await safetyChecks();
  console.log(`Staging is up (portal ${version}), GHL sync switch is off.`);
  if (args.check) {
    console.log("Safety checks passed.");
    return;
  }

  const staffPassword = demoStaffPassword();
  let state: State | null = null;
  if (args.resume) {
    if (!args.run) throw new Error("--resume and --only need --run N.");
    state = loadState(args.run);
    if (!state) throw new Error(`No saved state for run ${args.run} (${statePath(args.run)}).`);
  } else {
    const run = args.run || nextRunNumber();
    if (loadState(run) || stagingD1(REPO_ROOT, `SELECT 1 AS used FROM account WHERE email = '${demoPlayerEmail(run)}'`).length) {
      throw new Error(`Run ${run} already exists on staging. Use --resume --run ${run}, or another number.`);
    }
    state = { run, email: demoPlayerEmail(run), password: `Fxp-${randomBytes(9).toString("base64url")}!9`, done: [] };
    for (const device of Object.keys(DEVICES)) {
      rmSync(path.join(SHOTS_DIR, device), { recursive: true, force: true });
      mkdirSync(path.join(SHOTS_DIR, device), { recursive: true });
    }
    saveState(state);
  }
  console.log(`Demo player: ${state.email} (run ${state.run}).`);

  const browser = await launchBrowser();
  try {
    const files = await makeFiles(browser, state.reference ?? "FXP-DEMO");
    for (const phase of PHASES) {
      if (args.only && !args.only.includes(phase)) continue;
      if (!args.only && state.done.includes(phase)) {
        console.log(`\nSkipping ${phase} (done).`);
        continue;
      }
      console.log(`\nPhase ${phase}:`);
      if (phase === "pay") files.proof = (await makeFiles(browser, state.reference ?? "FXP-DEMO")).proof;
      await RUNNERS[phase]({ browser, state, staffPassword, files });
      if (!state.done.includes(phase)) state.done.push(phase);
      saveState(state);
    }
  } finally {
    await browser.close();
  }

  console.log(`\nCaptured ${frames.size} frames this run (the deck has ${FRAME_COUNT}).`);
  if (issues.length) {
    console.log(`QA: ${issues.length} console error(s), page error(s) or failed request(s):`);
    for (const issue of issues) console.log(`  [${issue.kind}] ${issue.text} (${issue.url})`);
  } else {
    console.log("QA: no console errors, page errors or failed requests.");
  }
  if (!args.only) {
    const absent = listMissingFrames();
    if (absent.length) throw new Error(`Missing frames: ${absent.join(", ")}`);
    writeFileSync(INDEX_PATH, renderDeck(readFileSync(INDEX_PATH, "utf8")), "utf8");
    console.log("Wrote the deck into index.html.");
  }
}

function listMissingFrames(): string[] {
  return Object.entries(SEQUENCE).flatMap(([step, list]) =>
    list.flatMap((frame, index) => (existsSync(path.join(PKG_ROOT, shotPath(Number(step), index, frame))) ? [] : [`${step}-${index + 1}-${frame.id}`])),
  );
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
