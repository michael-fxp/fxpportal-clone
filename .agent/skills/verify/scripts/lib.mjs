// Shared parts of the verify helpers: the target guard, the run state of the local server, sign-in, a browser session at 2x and the evidence capture.
// Walk scripts import it by absolute path: import { open, capture, evidenceDir } from "<repo>/.agent/skills/verify/scripts/lib.mjs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
export const PORTAL = join(REPO, "apps/portal");
export const STAGING_URL = "https://portal-staging.futxperform1.workers.dev";
export const ADMIN_EMAIL = "verify-admin@example.test";
export const DEFAULT_PORT = 3100;

/** Why these arguments must not run, or null. Anything that names production, a production database or a futxperform.com host is refused before any work. */
export function refusal(args) {
  for (const arg of args) {
    if (/production|portal-db-(?!staging|local)|futxperform\.com/i.test(arg)) return `"${arg}" names production.`;
    if (/^https?:\/\//i.test(arg)) {
      let url;
      try { url = new URL(arg); } catch { return `${arg} is not a URL.`; }
      if (url.origin !== STAGING_URL && !["localhost", "127.0.0.1"].includes(url.hostname)) return `${url.origin} is neither the local server nor ${STAGING_URL}.`;
    }
  }
  return null;
}
export function refuseOrExit(args) {
  const why = refusal(args);
  if (why) { console.error(`Refusing to run: ${why}`); process.exit(3); }
}

/** `--name value` and `--flag` options; positional arguments in `_`. */
export function parseArgs(argv, flags = []) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) { out._.push(arg); continue; }
    const name = arg.slice(2);
    if (flags.includes(name)) out[name] = true;
    else out[name] = argv[++i];
  }
  return out;
}

// ---------- local run state: one dev server per worktree (Next keeps one .next and one local D1 per checkout) ----------
export const stateDir = () => join(tmpdir(), "fxp-verify", createHash("sha1").update(REPO).digest("hex").slice(0, 10));
export const statePath = () => join(stateDir(), "state.json");
export const readState = () => (existsSync(statePath()) ? JSON.parse(readFileSync(statePath(), "utf8")) : null);
export const adminPassword = () => readFileSync(join(stateDir(), "admin.password"), "utf8").trim();
export const groupAlive = pgid => { try { process.kill(-pgid, 0); return true; } catch { return false; } };
export const keyPresent = () => !!(process.env.DOTENV_PRIVATE_KEY_PRODUCTION || process.env.DOTENV_PRIVATE_KEY || existsSync(join(PORTAL, ".env.keys")));
export const gitHead = () => spawnSync("git", ["-C", REPO, "rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim();

/** The process groups listening on `port` (ss on Linux, lsof elsewhere). Empty when the port is free. */
export function listenerGroups(port) {
  let pids = [];
  const ss = spawnSync("ss", ["-ltnpH", `sport = :${port}`], { encoding: "utf8" });
  if (ss.status === 0) pids = [...ss.stdout.matchAll(/pid=(\d+)/g)].map(match => Number(match[1]));
  else {
    const lsof = spawnSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], { encoding: "utf8" });
    pids = lsof.stdout.split("\n").filter(Boolean).map(Number);
  }
  const listening = ss.status === 0 ? ss.stdout.trim() !== "" : pids.length > 0;
  const groups = [...new Set(pids.map(pid => Number(spawnSync("ps", ["-o", "pgid=", "-p", String(pid)], { encoding: "utf8" }).stdout.trim())).filter(Boolean))];
  return { listening, groups };
}

// ---------- targets and credentials ----------
/** The base URL of `local` (the server launch.mjs started in this worktree) or `staging`. */
export function baseOf(target = "local") {
  if (target === "staging") return STAGING_URL;
  if (target !== "local") throw new Error(`unknown target ${target}: use local or staging`);
  const state = readState();
  if (!state) throw new Error("no local server from launch.mjs in this worktree: run launch.mjs first");
  return `http://localhost:${state.port}`;
}
const fileValue = path => readFileSync(path, "utf8").trim();
/**
 * Who signs in. `admin`: the local verify admin. `player:<seed state>`: the local payment-flow seed player pay-<state>@example.test (same password).
 * `emailFile`/`passwordFile`: any account, the only way on staging. Values are read from files and never printed.
 */
export function credentialsOf({ target = "local", as, emailFile, passwordFile }) {
  if (emailFile || passwordFile) {
    if (!emailFile || !passwordFile) throw new Error("pass both --email-file and --password-file");
    return { email: fileValue(emailFile), password: fileValue(passwordFile) };
  }
  if (!as) return null;
  if (target !== "local") throw new Error("--as works on the local server only; on staging pass --email-file and --password-file");
  if (as === "admin") return { email: ADMIN_EMAIL, password: adminPassword() };
  const seed = /^player:([a-z_]+)$/.exec(as);
  if (seed) return { email: `pay-${seed[1].replaceAll("_", "-")}@example.test`, password: adminPassword() };
  throw new Error(`--as ${as}: use admin or player:<seed state>`);
}

/**
 * Issue #897: the Shortlist form is open only to a player who is paid in full. The SQL that confirms the last payment of these seeded plans (submission IDs), and the SQL that puts their rows back. `sql`: the walk's
 * own runner. To prove the payment itself, use the plan page's calls (`walks/shortlist-locked.mjs`).
 */
export function paidInFull(sql, plans) {
  const quoted = value => (value === null ? "NULL" : `'${String(value).replaceAll("'", "''")}'`), at = quoted(new Date().toISOString());
  const rows = sql(`SELECT s.id, s.status, p.funds_received_at AS funds, e.submission_id AS extras, e.club_outreach_started_at AS outreach FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id
    LEFT JOIN payment_plan_extras e ON e.submission_id = s.id WHERE s.id IN (${plans.map(quoted).join(",")})`);
  if (rows.length !== plans.length) throw new Error(`Not every plan is there: ${plans.join(", ")}`);
  return {
    pay: rows.map(({ id }) => `UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = ${quoted(id)}; UPDATE payment_plans SET funds_received_at = COALESCE(funds_received_at, ${at}) WHERE submission_id = ${quoted(id)};
      INSERT INTO payment_plan_extras(submission_id, club_outreach_started_at) VALUES (${quoted(id)}, ${at}) ON CONFLICT(submission_id) DO UPDATE SET club_outreach_started_at = excluded.club_outreach_started_at`).join("; "),
    undo: rows.map(({ id, status, funds, extras, outreach }) => `UPDATE onboarding_submissions SET status = ${quoted(status)} WHERE id = ${quoted(id)}; UPDATE payment_plans SET funds_received_at = ${quoted(funds)} WHERE submission_id = ${quoted(id)};
      ${extras ? `UPDATE payment_plan_extras SET club_outreach_started_at = ${quoted(outreach)} WHERE submission_id = ${quoted(id)}` : `DELETE FROM payment_plan_extras WHERE submission_id = ${quoted(id)}`}`).join("; "),
  };
}

// ---------- browser session ----------
export const playwright = () => createRequire(join(PORTAL, "package.json"))("@playwright/test");

/** Signs the context in through the same endpoint the /login form posts to. Throws with the status, never with the credentials. */
export async function signIn(context, base, { email, password }) {
  const res = await context.request.post(`${base}/api/auth/sign-in/email`, { data: { email, password }, headers: { origin: base }, failOnStatusCode: false, maxRedirects: 0 });
  if (res.status() !== 200) throw new Error(`sign-in answered ${res.status()}`);
}

/**
 * A signed-in page at 2x. `width` 390 = player phone (mobile, touch), anything else = staff desk (1280 by default). Records failed requests (method, path without query,
 * status), console errors and warnings and page errors in `session.log`, without headers, cookies or query strings.
 */
export async function open({ target = "local", as, emailFile, passwordFile, width = 390, theme = "dark", headed = false } = {}) {
  const base = baseOf(target), credentials = credentialsOf({ target, as, emailFile, passwordFile });
  const phone = Number(width) <= 480;
  const browser = await playwright().chromium.launch({ headless: !headed });
  const context = await browser.newContext({
    baseURL: base, colorScheme: theme, deviceScaleFactor: 2,
    viewport: phone ? { width: Number(width), height: 844 } : { width: Number(width) || 1280, height: 900 }, isMobile: phone, hasTouch: phone,
  });
  if (credentials) await signIn(context, base, credentials);
  const page = await context.newPage(), log = { target, base, as: as ?? (credentials ? "file credentials" : "signed out"), width: Number(width), network: [], console: [], pageErrors: [] };
  const path = raw => { try { const url = new URL(raw); return url.origin === base ? url.pathname : `${url.origin}${url.pathname}`; } catch { return "?"; } };
  page.on("response", res => { if (res.status() >= 400) log.network.push(`${res.request().method()} ${path(res.url())} ${res.status()}`); });
  page.on("requestfailed", req => log.network.push(`${req.method()} ${path(req.url())} failed ${req.failure()?.errorText ?? ""}`));
  page.on("console", msg => { if (["error", "warning"].includes(msg.type())) log.console.push(`${msg.type()}: ${msg.text().slice(0, 200)}`); });
  page.on("pageerror", error => log.pageErrors.push(String(error.message).slice(0, 200)));
  return { browser, context, page, base, log, close: () => browser.close() };
}

/** Where a run's proof goes. Outside the state dir, so cleanup.mjs never removes it. */
export function evidenceDir(label = "run") {
  const root = process.env.FXP_VERIFY_EVIDENCE ?? join(tmpdir(), "fxp-verify-evidence");
  const dir = join(root, `${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}-${label.replace(/[^a-z0-9-]+/gi, "-")}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** Waits for the network to go quiet and for every Skeleton status (the route's "Loading the page", a panel's loading line) to go away. */
export async function settle(page, timeout = 30_000) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.locator(".ds-skeleton-label").first().waitFor({ state: "detached", timeout }).catch(() => undefined);
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

/** Writes `<outBase>.png` (2x), `<outBase>.aria.txt` (ARIA snapshot of the body) and `<outBase>.log.json` (URL, title, the session log so far). Answers the PNG path. */
export async function capture(session, outBase, { fullPage = false, blur = "" } = {}) {
  const base = outBase.replace(/\.png$/, "");
  mkdirSync(dirname(base), { recursive: true });
  await settle(session.page);
  if (blur) await session.page.addStyleTag({ content: `${blur} { filter: blur(8px) !important; }` });
  await session.page.screenshot({ path: `${base}.png`, fullPage });
  const aria = await session.page.locator("body").ariaSnapshot().catch(error => `(no ARIA snapshot: ${error.message})`);
  writeFileSync(`${base}.aria.txt`, aria);
  writeFileSync(`${base}.log.json`, JSON.stringify({ url: new URL(session.page.url()).pathname, title: await session.page.title(), at: new Date().toISOString(), ...session.log }, null, 2));
  return `${base}.png`;
}

/** Width and height of a PNG from its header, to prove a capture is 2x. */
export const pngSize = path => { const head = readFileSync(path); return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) }; };
