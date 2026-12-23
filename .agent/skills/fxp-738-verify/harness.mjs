// Runtime helpers for fxp-738-verify: D1, staging GHL switch guard, local dev server, 2x Playwright sessions, Ardia FXP QA shooter, and unit test runner.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { GHL_SWITCH_SQL, LOCAL_DB, NAME_MARK, PREFIX, STAGING_DB, SYNTHETIC_PHONE, classify, ghlSwitchRefusal, isReadOnlySql } from "./lib.mjs";
import { ACCOUNTS_SQL, CLEANUP_COLUMNS_SQL, FOREIGN_KEYS_SQL, SUBMISSIONS_SQL, cleanupSql, cleanupTargets } from "./cleanup.mjs";
import { blurPage } from "./page-scripts.mjs";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO = resolve(HERE, "../../..");
export const PORTAL = join(REPO, "apps/portal");
export const WRANGLER = join(PORTAL, "node_modules/.bin/wrangler");
const TSX = join(PORTAL, "node_modules/.bin/tsx");

export const sleep = ms => new Promise(done => setTimeout(done, ms));
export const short = error => {
  const base = String(error?.message ?? error).split("\n")[0];
  const cause = error?.cause ? ` (${error.cause.code ?? error.cause.message ?? error.cause})` : "";
  return `${base}${cause}`.slice(0, 240);
};
export const playwright = () => createRequire(join(PORTAL, "package.json"))("@playwright/test");

export function makeD1(target, { yes }) {
  const remote = target === "staging";
  const run = extra => spawnSync(WRANGLER, ["d1", "execute", remote ? STAGING_DB : LOCAL_DB, ...(remote ? ["--env", "staging", "--remote"] : ["--local"]), ...extra], { cwd: PORTAL, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, env: process.env });
  return {
    target,
    read(sql) {
      if (!isReadOnlySql(sql)) throw new Error(`read-only query refused: ${sql.slice(0, 60)}`);
      let result = run(["--json", "--command", sql]);
      for (let attempt = 1; result.status !== 0 && !remote && attempt < 3; attempt++) {
        spawnSync("sleep", ["1"]);
        result = run(["--json", "--command", sql]);
      }
      if (result.status !== 0) throw new Error(`wrangler d1 execute failed (exit ${result.status}): ${(result.stderr || result.stdout).split("\n").find(line => /ERROR|error/.test(line))?.slice(0, 200) ?? ""}`);
      return JSON.parse(result.stdout)[0]?.results ?? [];
    },
    write(sql) {
      if (!yes) throw new Error("a write was attempted without --yes");
      const dir = mkdtempSync(join(tmpdir(), "fxp-738-"));
      const file = join(dir, "write.sql");
      try {
        writeFileSync(file, sql, { mode: 0o600 });
        const result = run(["--yes", "--file", file]);
        if (result.status !== 0) throw new Error(`${target} write failed (exit ${result.status}): ${(result.stderr || result.stdout).split("\n").find(line => /ERROR|error/.test(line))?.slice(0, 220) ?? ""}`);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}

export class GhlSwitchOn extends Error {
  constructor(message) { super(message); this.name = "GhlSwitchOn"; }
}

export function guardGhlSwitch(d1) {
  if (d1.target !== "staging") return;
  const refused = ghlSwitchRefusal(d1.read(GHL_SWITCH_SQL));
  if (refused) throw new GhlSwitchOn(refused);
}

export function cleanData(d1, { dry = false, restoreLaunchKey = null, dropLaunchKey = false } = {}) {
  const accounts = d1.read(ACCOUNTS_SQL).map(row => row.id);
  const subs = d1.read(SUBMISSIONS_SQL);
  const targets = cleanupTargets(accounts, [...subs.map(row => row.id), ...subs.map(row => row.ghl_contact_id).filter(Boolean)]);
  const columns = d1.read(CLEANUP_COLUMNS_SQL);
  const fks = d1.read(FOREIGN_KEYS_SQL);
  const sql = cleanupSql(columns, targets, fks, { restoreLaunchKey, dropLaunchKey });
  const statements = sql.split(";\n").filter(Boolean).length;
  if (dry) return { statements, accounts: accounts.length };
  d1.write(sql);
  return { statements, accounts: accounts.length };
}

export function buildFixtures({ target, password, launchedAt }) {
  const env = { ...process.env, E738_PASSWORD: password, E738_TARGET: target, ...(launchedAt ? { E738_LAUNCHED_AT: launchedAt } : {}) };
  const result = spawnSync(TSX, [join(HERE, "fixtures.mts")], { cwd: PORTAL, encoding: "utf8", maxBuffer: 32 * 1024 * 1024, env });
  if (result.status !== 0) throw new Error(`fixtures.mts failed (exit ${result.status}): ${(result.stderr || result.stdout).split("\n").slice(-4).join(" ").slice(0, 300)}`);
  return JSON.parse(result.stdout);
}

// ---------- local dev server ----------
const listening = port => {
  const lsof = spawnSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], { encoding: "utf8" });
  if (lsof.status === 0 && lsof.stdout.trim()) return lsof.stdout.split("\n").filter(Boolean).map(Number);
  const ss = spawnSync("ss", ["-ltnH", `sport = :${port}`], { encoding: "utf8" });
  return ss.status === 0 && ss.stdout.trim() ? [1] : [];
};
const groupAlive = pgid => { try { process.kill(-pgid, 0); return true; } catch { return false; } };
export const keyPresent = () => !!(process.env.DOTENV_PRIVATE_KEY_PRODUCTION || process.env.DOTENV_PRIVATE_KEY || existsSync(join(PORTAL, ".env.keys")));

const signalCleanups = new Set();
let signalHandlersInstalled = false;
function installSignalHandlers() {
  if (signalHandlersInstalled) return;
  signalHandlersInstalled = true;
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      for (const fn of [...signalCleanups].reverse()) {
        try { fn(signal); } catch { /* ignore */ }
      }
      process.exit(signal === "SIGINT" ? 130 : 143);
    });
  }
}

export function cleanupOnSignal(cleanup) {
  installSignalHandlers();
  signalCleanups.add(cleanup);
  return () => { signalCleanups.delete(cleanup); };
}

export async function startServer({ port, logPath, step = () => undefined }) {
  if (keyPresent()) throw new Error("a dotenvx key is present (.env.keys or DOTENV_PRIVATE_KEY*): refusing to start local server with live keys.");
  if (listening(port).length) throw new Error(`port ${port} is already in use; pass --port <free port>.`);
  const base = `http://localhost:${port}`;
  const script = join(REPO, ".agent/skills/fxp-qa/scripts/dev-no-key.sh");
  const cronSecret = randomBytes(16).toString("hex");
  let pgid = 0, status = 0;
  const killGroup = () => { if (pgid) { try { process.kill(-pgid, "SIGTERM"); } catch { /* gone */ } } };
  const dropSignals = cleanupOnSignal(() => { killGroup(); });
  const NOTICE = /Retry the same command to continue/g;
  const notices = () => existsSync(logPath) ? (readFileSync(logPath, "utf8").match(NOTICE) ?? []).length : 0;

  for (let attempt = 1; attempt <= 2; attempt++) {
    const before = notices();
    step(`starting dev server on ${base} (GHL_READ_ONLY=true, MAIL_CAPTURE=text), log ${logPath}`);
    const out = openSync(logPath, "a");
    const env = { ...process.env, PORT: String(port), MAIL_CAPTURE: "text", SYNC_CRON_SECRET: cronSecret, FX_FAKE_RATES: "on" };
    delete env.DOTENV_PRIVATE_KEY;
    delete env.DOTENV_PRIVATE_KEY_PRODUCTION;
    const child = spawn("bash", [script], { cwd: REPO, detached: true, stdio: ["ignore", out, out], env });
    child.unref();
    pgid = child.pid;
    const deadline = Date.now() + 240_000;
    status = 0;
    while (Date.now() < deadline && groupAlive(pgid)) {
      status = await fetch(`${base}/login`, { headers: { connection: "close" } }).then(res => res.status).catch(() => 0);
      if (status === 200) break;
      await sleep(1000);
    }
    if (status === 200) {
      // Warm /api/health and wait long enough for Next 16's one-time async security nudge (if any) to fire before returning.
      await fetch(`${base}/api/health`, { headers: { connection: "close" } }).catch(() => undefined);
      for (let i = 0; i < 8 && groupAlive(pgid) && notices() === before; i++) await sleep(1000);
    }
    if (status === 200 && groupAlive(pgid) && notices() === before) break;
    if (attempt === 1 && notices() > before) {
      killGroup();
      await sleep(1500);
      step("next dev exited after upgrade notice; retrying once");
      continue;
    }
    break;
  }
  if (status !== 200 || !groupAlive(pgid)) {
    killGroup();
    dropSignals();
    throw new Error(`local dev server did not become ready (/login answered ${status || "nothing"}); check ${logPath}`);
  }
  return {
    base, port, pgid, logPath, cronSecret,
    async stop() {
      killGroup();
      for (let i = 0; i < 20 && (groupAlive(pgid) || listening(port).length); i++) await sleep(500);
      dropSignals();
      return !groupAlive(pgid);
    },
  };
}

export function capturedMailsSince(logPath, offset = 0) {
  if (!existsSync(logPath)) return [];
  const text = readFileSync(logPath).subarray(offset).toString("utf8");
  const mails = [];
  for (const line of text.split("\n")) {
    if (!line.includes("local_mail_captured")) continue;
    try {
      const parsed = JSON.parse(line.trim());
      if (parsed?.event === "local_mail_captured") mails.push(parsed);
    } catch { /* ignore non-JSON */ }
  }
  return mails;
}

export const logSize = path => existsSync(path) ? readFileSync(path).length : 0;

// ---------- Playwright 2x sessions ----------
export async function launchBrowser({ headed }) {
  return playwright().chromium.launch({ headless: !headed });
}

export async function signInContext(context, base, { email, password }, jar) {
  if (jar?.has(email)) { await context.addCookies(jar.get(email)); return; }
  const res = await context.request.post(`${base}/api/auth/sign-in/email`, { data: { email, password }, headers: { origin: base }, failOnStatusCode: false, maxRedirects: 0 });
  if (res.status() !== 200) throw new Error(`sign-in answered ${res.status()}`);
  jar?.set(email, await context.cookies());
}

export async function openSession(ctx, { as = null, width = 1440, height, scopes = [], theme = "dark" } = {}) {
  const phone = width <= 480;
  const base = ctx.base;
  const context = await ctx.browser.newContext({
    baseURL: base,
    colorScheme: theme,
    viewport: { width, height: height ?? (phone ? 844 : 900) },
    deviceScaleFactor: 2,
    isMobile: phone,
    hasTouch: phone,
  });
  if (as) await signInContext(context, base, ctx.creds[as], (ctx.cookieJar ??= new Map()));
  const page = await context.newPage();
  const log = { as: as ?? "signed out", width, scopes, network: [], console: [], pageErrors: [] };
  const pathOf = raw => { try { const url = new URL(raw); return url.origin === base ? url.pathname : `${url.origin}${url.pathname}`; } catch { return "?"; } };
  const answered = new Map();
  page.on("response", res => {
    answered.set(res.request(), res.status());
    if (res.status() >= 400) log.network.push(`${res.request().method()} ${pathOf(res.url())} ${res.status()}`);
  });
  page.on("requestfailed", req => {
    const status = answered.get(req);
    const error = req.failure()?.errorText ?? "";
    log.network.push(req.method() !== "GET" && status && status < 400 && /ERR_ABORTED/.test(error)
      ? `${req.method()} ${pathOf(req.url())} cut after ${status}`
      : `${req.method()} ${pathOf(req.url())} failed ${error}`);
  });
  page.on("console", msg => { if (["error", "warning"].includes(msg.type())) log.console.push(`${msg.type()}: ${msg.text().slice(0, 220)}`); });
  page.on("pageerror", error => log.pageErrors.push(String(error.message).slice(0, 220)));
  const session = {
    as, page, context, log, base,
    mark: () => ({ network: log.network.length, console: log.console.length, pageErrors: log.pageErrors.length }),
    async close() { await context.close(); },
  };
  ctx.sessions.push(session);
  return session;
}

export async function settle(page, timeout = 30_000) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.locator(".ds-skeleton-label").first().waitFor({ state: "detached", timeout }).catch(() => undefined);
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

export async function visit(session, path) {
  const res = await session.page.goto(path, { waitUntil: "domcontentloaded" }).catch(error => ({ status: () => 0, error }));
  await settle(session.page);
  return res;
}

// ---------- Ardia FXP QA evidence shooter (with Playwright headless fallback) ----------
const ardiaCli = (args, { cwd = REPO, input, timeout = 90_000 } = {}) => spawnSync("ardia", args, { cwd, encoding: "utf8", input, timeout, maxBuffer: 64 * 1024 * 1024 });
export const ardiaReachable = () => {
  if (process.platform !== "darwin") return false;
  const result = ardiaCli(["windows"], { timeout: 10_000 });
  return result.status === 0;
};
const untrusted = text => String(text).replace(/<<<(END_)?UNTRUSTED_PAGE_CONTENT[^>]*>>>[^\n]*\n?/g, "");

export class Ardia {
  constructor({ profileName = "FXP QA", base }) {
    this.profileName = profileName; this.base = base; this.tabId = null; this.ref = null; this.as = null; this.width = null; this.sessions = new Map(); this.worn = [];
  }
  static call(method, params) {
    const result = ardiaCli(["call", method, "--params", JSON.stringify(params), "--json"]);
    if (result.status !== 0) throw new Error(`ardia call ${method} failed: ${short(result.stderr || result.stdout)}`);
    return JSON.parse(result.stdout);
  }
  profileId() {
    const result = ardiaCli(["call", "profiles.list", "--json"]);
    if (result.status !== 0) throw new Error(`ardia call profiles.list failed: ${short(result.stderr)}`);
    const profile = JSON.parse(result.stdout).find(item => item.name === this.profileName);
    if (!profile || profile.default) throw new Error(`no non-default Ardia profile named "${this.profileName}"`);
    return profile.id;
  }
  async open() {
    const profile = this.profileId(), mark = `fxp738${randomBytes(3).toString("hex")}`;
    const opened = Ardia.call("apply", { ops: [{ op: "open", urls: [`${this.base}/login?${mark}`], profile, activate: false }] });
    this.tabId = opened.results?.[0]?.tabs?.[0];
    if (!this.tabId) throw new Error("Ardia opened no tab");
    for (let i = 0; i < 15 && !this.ref; i++) {
      const list = ardiaCli(["browse", "tab", "list"]).stdout.split("\n").find(line => line.includes(mark));
      this.ref = list?.match(/\bt\d+\b/)?.[0] ?? null;
      if (!this.ref) await sleep(1000);
    }
    if (!this.ref) { await this.close(); throw new Error("Ardia tab not listed"); }
    ardiaCli(["browse", "tab", this.ref]);
    // Confirm the opened tab is in the FXP QA window before setting cookies or taking screenshots.
    const where = ardiaCli(["windows"]).stdout.split(/\n(?=window )/).find(block => block.includes(this.tabId));
    if (!where || !new RegExp(`^window \\S+\\s+.*\\b${this.profileName}\\s*$`, "m").test(where.split("\n")[0])) {
      await this.close();
      throw new Error(`the Ardia tab is not in the ${this.profileName} window`);
    }
    await this.settle();
    this.startCapture();
    return this;
  }
  browse(args, options) { return ardiaCli(["browse", ...args], options); }
  eval(script) {
    const result = this.browse(["eval", "--stdin", "--json"], { input: script });
    const body = JSON.parse(untrusted(result.stdout).trim().split("\n").filter(line => line.startsWith("{")).pop() ?? "{}");
    if (!body.success) throw new Error(body.error?.message ?? body.error ?? "eval failed");
    return body.data?.result;
  }
  async navigate(url) { Ardia.call("tabs.navigate", { tab: this.tabId, url }); await sleep(400); await this.settle(); }
  async settle(timeout = 30_000) {
    const deadline = Date.now() + timeout;
    let calm = 0;
    while (Date.now() < deadline) {
      let ready = false;
      try { ready = this.eval(`document.readyState === "complete" && !document.querySelector(".ds-skeleton-label") && !document.querySelector("[aria-busy='true']")`); } catch { /* changing */ }
      calm = ready ? calm + 1 : 0;
      if (calm >= 2) break;
      await sleep(500);
    }
    await sleep(500);
  }
  startCapture() { this.browse(["errors"]); this.browse(["console", "--clear"]); this.browse(["network", "requests", "--clear"]); }
  collect() {
    const read = args => untrusted(this.browse(args).stdout).split("\n").map(line => line.trim()).filter(Boolean).filter(line => !/^\((no errors|no requests|no messages)\)$/i.test(line));
    const log = { network: [], console: [], pageErrors: [] };
    log.pageErrors.push(...read(["errors"]).filter(line => !/^at\s/.test(line)).map(line => line.slice(0, 220)));
    this.browse(["errors", "--clear"]);
    for (const line of read(["console"])) { const match = /^\[(error|warning)\]\s*(.*)$/.exec(line); if (match) log.console.push(`${match[1]}: ${match[2].slice(0, 220)}`); }
    this.browse(["console", "--clear"]);
    for (const status of ["4xx", "5xx"]) for (const line of read(["network", "requests", "--status", status])) {
      const match = /\]\s+(\w+)\s+(\S+)\s+(?:\(\w+\)\s+)?(\d{3})\s*$/.exec(line);
      if (!match) continue;
      let path = match[2]; try { const url = new URL(match[2]); path = url.origin === this.base ? url.pathname : `${url.origin}${url.pathname}`; } catch { /* keep */ }
      log.network.push(`${match[1]} ${path} ${match[3]}`);
    }
    this.browse(["network", "requests", "--clear"]);
    return log;
  }
  async signIn(who, getCookies) {
    if (this.as === who) return;
    await this.navigate(`${this.base}/login`);
    for (const cookie of this.worn) this.browse(["cookies", "set", cookie.name, "x", "--url", this.base, "--path", cookie.path || "/", "--expires", "1"]);
    this.worn = [];
    const cookies = this.sessions.get(who) ?? await getCookies();
    for (const cookie of cookies) {
      const args = ["cookies", "set", cookie.name, cookie.value, "--url", this.base, "--path", cookie.path || "/", ...(cookie.httpOnly ? ["--httpOnly"] : []), ...(cookie.secure ? ["--secure"] : []),
        ...(["Strict", "Lax", "None"].includes(cookie.sameSite) ? ["--sameSite", cookie.sameSite] : []), ...(cookie.expires > 0 ? ["--expires", String(Math.floor(cookie.expires))] : [])];
      if (this.browse(args).status !== 0) throw new Error("Ardia cookie set failed");
    }
    this.sessions.set(who, cookies);
    this.worn = cookies;
    this.as = who;
  }
  setViewport(width, height) {
    if (this.width === width) return;
    const params = JSON.stringify({ width, height: height ?? (width <= 480 ? 844 : 900), deviceScaleFactor: 2, mobile: width <= 480 });
    const result = this.browse(["cdp", "Emulation.setDeviceMetricsOverride", "--params", params]);
    if (result.status !== 0) throw new Error(`viewport override failed: ${short(result.stderr || result.stdout)}`);
    this.width = width;
  }
  screenshot(path, { full = false } = {}) {
    mkdirSync(dirname(path), { recursive: true });
    const result = this.browse(["screenshot", ...(full ? ["--full"] : []), path]);
    if (result.status !== 0 || !existsSync(path)) throw new Error(`screenshot failed: ${short(result.stderr || result.stdout)}`);
    return path;
  }
  async close() {
    this.browse(["close"]);
    if (this.tabId) { try { Ardia.call("apply", { ops: [{ op: "tab.close", tabs: [this.tabId] }] }); } catch { /* gone */ } }
    const gone = !ardiaCli(["windows"]).stdout.includes(this.tabId ?? "never");
    this.tabId = null;
    return gone;
  }
}

async function sessionCookies(ctx, as) {
  const jar = new Map(), context = await ctx.browser.newContext({ baseURL: ctx.base });
  try { await signInContext(context, ctx.base, ctx.creds[as], jar); return jar.get(ctx.creds[as].email); } finally { await context.close(); }
}

export function makeEvidence(ctx) {
  const driver = {
    name: ctx.opts.ardia && ardiaReachable() ? "ardia" : "playwright",
    ardia: null,
    count: 0,
    logs: [],
    notes: [],
    judge() {
      const out = { expected: [], unexpected: [] };
      for (const item of driver.logs) {
        const verdict = classify(item.log, { scopes: item.scopes, target: ctx.target, used: ctx.used });
        out.expected.push(...verdict.expected);
        out.unexpected.push(...[...verdict.unexpected.network, ...verdict.unexpected.console, ...verdict.unexpected.pageErrors].map(line => `${item.label}: ${line}`));
      }
      return out;
    },
  };
  const blurOpts = { prefix: PREFIX, mark: NAME_MARK, allowedPhones: [SYNTHETIC_PHONE] };
  const file = (label, width) => join(ctx.shotsDir, `${String(++driver.count).padStart(2, "0")}-738-${label}-${width}.png`);
  return {
    driver,
    async pageShot(page, { label, width, full = false }) {
      mkdirSync(ctx.shotsDir, { recursive: true });
      await page.evaluate(blurPage, blurOpts);
      const out = file(label, width);
      await page.screenshot({ path: out, fullPage: full });
      return out;
    },
    async shot({ label, as, path, widths = [1440, 390], full = false }) {
      const written = [];
      if (driver.name === "ardia") {
        driver.ardia ??= await new Ardia({ profileName: ctx.opts.ardiaProfile, base: ctx.base }).open();
        const a = driver.ardia;
        if (as) await a.signIn(as, () => sessionCookies(ctx, as));
        for (const width of widths) {
          a.setViewport(width);
          await a.navigate(`${ctx.base}${path}`);
          a.eval(`(${blurPage})(${JSON.stringify(blurOpts)})`);
          written.push(a.screenshot(file(label, width), { full }));
          driver.logs.push({ label: `${label} ${width}`, scopes: ctx.scopes, log: a.collect() });
        }
      } else {
        for (const width of widths) {
          const s = await openSession(ctx, { as, width, scopes: ["evidence"] });
          await visit(s, path);
          await s.page.evaluate(blurPage, blurOpts);
          mkdirSync(ctx.shotsDir, { recursive: true });
          const out = file(label, width);
          await s.page.screenshot({ path: out, fullPage: full });
          written.push(out);
          await s.close();
        }
      }
      return written;
    },
    async close() { if (driver.ardia) return driver.ardia.close(); return true; },
  };
}

export function runUnit(check) {
  const files = check.tests.map(name => `tests/${name}`);
  const started = Date.now();
  const res = spawnSync(TSX, ["--import", "./tests/setup-env.ts", "--test", "--test-concurrency=2", "--test-force-exit", "--test-timeout=600000", ...files], {
    cwd: PORTAL,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    timeout: 600_000,
    env: { ...process.env, NODE_ENV: "test" },
  });
  const out = `${res.stdout}\n${res.stderr}`;
  const number = key => Number(new RegExp(`^(?:ℹ|#) ${key} (\\d+)`, "m").exec(out)?.[1] ?? NaN);
  const [tests, pass, fail] = [number("tests"), number("pass"), number("fail")];
  const seconds = Math.round((Date.now() - started) / 1000);
  if (Number.isNaN(tests)) return { result: "FAIL", detail: `no node:test summary (exit ${res.status}): ${out.trim().split("\n").slice(-3).join(" | ").slice(0, 200)}` };
  return { result: res.status === 0 && fail === 0 && tests > 0 ? "PASS" : "FAIL", detail: `${files.length} files: ${pass} of ${tests} tests pass, ${fail} fail (${seconds}s)` };
}
