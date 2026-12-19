// The runtime of verify.mjs: the D1 of the target, the local server, Playwright sessions (assertions) and the evidence shooter (Ardia, profile FXP QA). Nothing here decides a result.
import { spawn, spawnSync } from "node:child_process";
import { createServer as netServer } from "node:net";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { GENERATOR_URL, GHL_SWITCH_SQL, LOCAL_DB, NAME_MARK, PREFIX, STAGING_DB, STAGING_URL, classify, ghlSwitchRefusal, isReadOnlySql } from "./lib.mjs";
import { CLEANUP_COLUMNS_SQL, FOREIGN_KEYS_SQL, ACCOUNTS_SQL, SUBMISSIONS_SQL, cleanupSql, cleanupTargets, r2Prefixes } from "./cleanup.mjs";
import { blurPage } from "./page-scripts.mjs";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO = resolve(HERE, "../../..");
export const PORTAL = join(REPO, "apps/portal");
export const WRANGLER = join(PORTAL, "node_modules/.bin/wrangler");
const TSX = join(PORTAL, "node_modules/.bin/tsx");
export const sleep = ms => new Promise(done => setTimeout(done, ms));
export const short = error => String(error?.message ?? error).split("\n")[0].slice(0, 220);
export const playwright = () => createRequire(join(PORTAL, "package.json"))("@playwright/test");

// ---------- D1 of the target: reads always, writes only with --yes ----------
export function makeD1(target, { yes }) {
  const remote = target === "staging";
  const run = extra => spawnSync(WRANGLER, ["d1", "execute", remote ? STAGING_DB : LOCAL_DB, ...(remote ? ["--env", "staging", "--remote"] : ["--local"]), ...extra], { cwd: PORTAL, encoding: "utf8", maxBuffer: 128 * 1024 * 1024, env: process.env });
  return {
    target,
    read(sql) {
      if (!isReadOnlySql(sql)) throw new Error(`read-only query refused: ${sql.slice(0, 60)}`);
      // The local dev server holds the same sqlite file: a read that meets its write lock fails once in a while, so a local read is tried up to three times.
      let result = run(["--json", "--command", sql]);
      for (let attempt = 1; result.status !== 0 && !remote && attempt < 3; attempt++) { spawnSync("sleep", ["1"]); result = run(["--json", "--command", sql]); }
      if (result.status !== 0) throw new Error(`wrangler d1 execute failed (exit ${result.status}): ${(result.stderr || result.stdout).split("\n").find(line => /ERROR|error/.test(line))?.slice(0, 200) ?? ""}${remote ? `; run \`wrangler login\` with access to ${STAGING_DB}` : ""}`);
      return JSON.parse(result.stdout)[0]?.results ?? [];
    },
    write(sql) {
      if (!yes) throw new Error("a write was attempted without --yes");
      const dir = mkdtempSync(join(tmpdir(), "fxp-e657-")), file = join(dir, "write.sql");
      try {
        writeFileSync(file, sql, { mode: 0o600 });
        const result = run(["--yes", "--file", file]);
        if (result.status !== 0) throw new Error(`${target} write failed (exit ${result.status}): ${(result.stderr || result.stdout).split("\n").find(line => /ERROR|error/.test(line))?.slice(0, 220) ?? ""}`);
      } finally { rmSync(dir, { recursive: true, force: true }); }
    },
  };
}
export const quote = value => `'${String(value).replace(/'/g, "''")}'`;

/** The GHL sync switch of staging is on (a `ghl_staging_writes` row exists): the run must not start or go on. verify.mjs lets this one stop the whole run, not just a scene. */
export class GhlSwitchOn extends Error { constructor(message) { super(message); this.name = "GhlSwitchOn"; } }
/**
 * Staging only (a local server's GHL is a dead port or a loopback stub): reads `ghl_staging_writes` from the target's portal_settings and throws GhlSwitchOn when a row exists, whatever its expiry.
 * Called before anything is seeded, at the start of every scene, and before a save that can reach GHL (#659 Edit player).
 */
export function guardGhlSwitch(d1) {
  if (d1.target !== "staging") return;
  const refused = ghlSwitchRefusal(d1.read(GHL_SWITCH_SQL));
  if (refused) throw new GhlSwitchOn(refused);
}

// ---------- staging R2 (the CV files the portal stores for the test players): the Cloudflare API with wrangler's own login ----------
let cloudflare;
async function r2(bucket, method, path) {
  cloudflare ??= await (async () => {
    const auth = spawnSync(WRANGLER, ["auth", "token", "--json"], { cwd: PORTAL, encoding: "utf8" });
    if (auth.status !== 0) throw new Error("wrangler auth token failed; run `wrangler login`");
    const headers = { authorization: `Bearer ${JSON.parse(auth.stdout).token}` };
    const accounts = await (await fetch("https://api.cloudflare.com/client/v4/accounts", { headers })).json();
    if (!accounts.success || accounts.result.length !== 1) throw new Error("cannot tell the Cloudflare account");
    return { headers, account: accounts.result[0].id };
  })();
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${cloudflare.account}/r2/buckets/${bucket}/objects${path}`, { method, headers: cloudflare.headers });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.success === false) throw new Error(`R2 ${method} answered ${res.status}: ${body?.errors?.[0]?.message ?? ""}`);
  return body;
}
/** Deletes every object under the test folders. A folder is named by a test id or by the id of a plan a test account made in the app (#658 AC4 saves a setup, so its letter sits under a random plan id); a key outside its folder is refused. Answers how many it deleted. */
export async function r2Clear(targets, bucket = "portal-files-staging") {
  let deleted = 0;
  for (const folder of r2Prefixes(targets)) {
    let cursor;
    do {
      const page = await r2(bucket, "GET", `?prefix=${encodeURIComponent(folder)}&per_page=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      for (const item of page.result ?? []) {
        if (!item.key.startsWith(folder)) throw new Error(`refusing to delete ${item.key}: not under the test folder ${folder}`);
        await r2(bucket, "DELETE", `/${item.key.split("/").map(encodeURIComponent).join("/")}`);
        deleted++;
      }
      cursor = page.result_info?.is_truncated ? page.result_info.cursor : undefined;
    } while (cursor);
  }
  return deleted;
}

/** Puts one test file into the target's R2 bucket (local: the dev stack's own state; staging: the staging bucket through wrangler's login). Refuses without --yes (`{ yes }`, as the D1 write does) and a key that holds no test id. */
export function r2Put(target, key, bytes, { yes } = {}) {
  if (!yes) throw new Error("an R2 write was attempted without --yes");
  if (!key.includes(PREFIX)) throw new Error(`refusing to write ${key}: no test id`);
  const dir = mkdtempSync(join(tmpdir(), "fxp-e657-r2-")), file = join(dir, "object.pdf"), remote = target === "staging";
  try {
    writeFileSync(file, bytes, { mode: 0o600 });
    const res = spawnSync(WRANGLER, ["r2", "object", "put", `${remote ? "portal-files-staging" : "portal-files"}/${key}`, "--file", file, "--content-type", "application/pdf", remote ? "--remote" : "--local"], { cwd: PORTAL, encoding: "utf8", env: process.env });
    if (res.status !== 0) throw new Error(`R2 put failed (exit ${res.status}): ${(res.stderr || res.stdout).split("\n").find(line => /ERROR|error/.test(line))?.slice(0, 200) ?? ""}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
/** Deletes one local R2 test file (the local stack keeps no listing a run could sweep). */
export function r2DeleteLocal(key) {
  if (!key.includes(PREFIX)) return false;
  return spawnSync(WRANGLER, ["r2", "object", "delete", `portal-files/${key}`, "--local"], { cwd: PORTAL, encoding: "utf8", env: process.env }).status === 0;
}
/** The size of a server log now, and the GHL write events it holds after that size (the portal logs `ghl_write_skipped` when a write is refused by the read-only gate). Nit 1 of #673's review. */
export const logSize = path => existsSync(path) ? readFileSync(path).length : 0;
export const ghlEventsSince = (path, from) => (readFileSync(path).subarray(from).toString("utf8").match(/"event":"ghl_[a-z_]*write[a-z_]*"/g) ?? []);
/** A free TCP port on the loopback address. */
export const freePort = () => new Promise((done, fail) => { const server = netServer(); server.once("error", fail); server.listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => done(port)); }); });

/** Removes the throwaway rows (and on staging the R2 files). Answers { statements, accounts, deleted }. `dry` only counts. */
export async function cleanData(d1, { dry = false, prefix }) {
  const accounts = d1.read(ACCOUNTS_SQL).map(row => row.id), submissions = d1.read(SUBMISSIONS_SQL);
  const targets = cleanupTargets(accounts, [...submissions.map(row => row.id), ...submissions.map(row => row.ghl_contact_id).filter(Boolean)]);
  targets.submissions.push(...submissions.map(row => row.id).filter(id => !targets.submissions.includes(id)));
  targets.contacts.push(...submissions.map(row => row.ghl_contact_id).filter(id => id && !targets.contacts.includes(id)));
  // Contacts that have no account or submission (the CV link players, the Edit player players): found by their id and email.
  const contacts = d1.read(`SELECT contact_id FROM player_contacts WHERE contact_id LIKE '%${prefix}%' OR email LIKE '%${prefix}%'`).map(row => row.contact_id);
  targets.contacts.push(...contacts.filter(id => /^[A-Za-z0-9-]{1,64}$/.test(id) && !targets.contacts.includes(id)));
  const keys = d1.target === "local" && !dry ? d1.read(`SELECT file_key FROM player_cvs WHERE contact_id LIKE '%${prefix}%' AND file_key IS NOT NULL`).map(row => row.file_key) : [];
  const columns = d1.read(CLEANUP_COLUMNS_SQL), fks = d1.read(FOREIGN_KEYS_SQL);
  const sql = cleanupSql(columns, targets, fks);
  if (dry) return { statements: sql.split(";\n").filter(Boolean).length, accounts: accounts.length, deleted: 0, sql };
  d1.write(sql);
  const deleted = d1.target === "staging" ? await r2Clear(targets) : keys.filter(key => r2DeleteLocal(key)).length;
  return { statements: sql.split(";\n").filter(Boolean).length, accounts: accounts.length, deleted };
}

/** Runs fixtures.mts (through tsx in apps/portal): the SQL of every slot. Secrets go in through the environment of the child only. */
export function buildFixtures({ target, password, resetToken, ghlFields }) {
  const result = spawnSync(TSX, [join(HERE, "fixtures.mts")], { cwd: PORTAL, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, env: { ...process.env, E657_PASSWORD: password, E657_RESET_TOKEN: resetToken, E657_TARGET: target, ...(ghlFields ? { E657_GHL_FIELDS: JSON.stringify(ghlFields) } : {}) } });
  if (result.status !== 0) throw new Error(`fixtures.mts failed (exit ${result.status}): ${(result.stderr || "").split("\n").slice(-4).join(" ").slice(0, 300)}`);
  return JSON.parse(result.stdout);
}

// ---------- the local server: dev-no-key.sh (GHL to a dead port, GHL_READ_ONLY=true, fake mail and payments) in its own process group ----------
const listening = port => {
  const lsof = spawnSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], { encoding: "utf8" });
  return lsof.stdout.split("\n").filter(Boolean).map(Number);
};
const groupAlive = pgid => { try { process.kill(-pgid, 0); return true; } catch { return false; } };
export const keyPresent = () => !!(process.env.DOTENV_PRIVATE_KEY_PRODUCTION || process.env.DOTENV_PRIVATE_KEY || existsSync(join(PORTAL, ".env.keys")));

/**
 * Runs `cleanup` when the process gets SIGINT or SIGTERM (`process.once("exit")` does not run for a signal), then exits with the shell's code for that signal. Answers a function that removes the handlers.
 * Nothing else is cleaned here: a staging run that is interrupted leaves its `e657verify` rows, which `node verify.mjs cleanup --target staging --yes` removes.
 */
export function cleanupOnSignal(cleanup) {
  const handlers = ["SIGINT", "SIGTERM"].map(signal => {
    const handler = () => { try { cleanup(signal); } catch { /* keep going: the exit below must happen */ } process.exit(signal === "SIGINT" ? 130 : 143); };
    process.on(signal, handler);
    return [signal, handler];
  });
  return () => { for (const [signal, handler] of handlers) process.off(signal, handler); };
}

/**
 * Starts the dev server. `mode` "dead": dev-no-key.sh as it is (GHL to a dead port, read-only). "stub": a temp copy of that script with GHL_READ_ONLY=false and GHL_API_BASE on a loopback
 * stub, so a write can only reach the stub (the portal accepts a loopback GHL address only). The stub copy also sets APP_URL to 127.0.0.1: the CV link rule needs a domain name, and localhost has none. Refuses a port someone else holds and a dotenvx key.
 */
export async function startServer({ port, mode = "dead", stubPort, logPath, step = () => undefined }) {
  if (keyPresent()) throw new Error("a dotenvx key is present (apps/portal/.env.keys or DOTENV_PRIVATE_KEY*): with it `pnpm dev` talks to live GHL, mail and payments. Refusing.");
  if (listening(port).length) throw new Error(`port ${port} is taken by a process this run did not start; pass --port <free port>. Never stop someone else's server.`);
  const base = mode === "stub" ? `http://127.0.0.1:${port}` : `http://localhost:${port}`, original = join(REPO, ".agent/skills/fxp-qa/scripts/dev-no-key.sh");
  // A temp copy of dev-no-key.sh with the edits this run needs, each checked: the CV Generator address (the script's http://localhost one is not an https address, so the page would hide Open CV Generator;
  // the address here is a made-up https one that Playwright answers itself and that nothing resolves), and in "stub" mode the GHL stub and read-write switch.
  const text = readFileSync(original, "utf8"), edits = [["CV_GENERATOR_URL=http://localhost:$port/", `CV_GENERATOR_URL=${GENERATOR_URL}`],
    ...(mode === "stub" ? [["GHL_READ_ONLY=true", "GHL_READ_ONLY=false"], ["GHL_API_BASE=http://127.0.0.1:9", `GHL_API_BASE=http://127.0.0.1:${stubPort}`], ["APP_URL=http://localhost:$port", "APP_URL=http://127.0.0.1:$port"]] : [])];
  let changed = text;
  for (const [from, to] of edits) { if (!changed.includes(from)) throw new Error(`dev-no-key.sh no longer has "${from}", which this run rewrites.`); changed = changed.replace(from, to); }
  const temp = mkdtempSync(join(tmpdir(), "fxp-e657-server-")), script = join(temp, "dev-e657.sh");
  writeFileSync(script, changed, { mode: 0o700 }); chmodSync(script, 0o700);
  const cronSecret = randomBytes(16).toString("hex");
  // The portal reads a Worker binding before the process environment, and wrangler.jsonc binds APP_URL to http://localhost:3000, a host with no domain: the CV link rule refuses it. In "stub" mode a
  // `.dev.vars` (git-ignored; wrangler's local override of vars) names the loopback address instead. This run writes it only when none exists, and removes it when the server stops or the run ends.
  const devVars = join(PORTAL, ".dev.vars"), ownDevVars = mode === "stub";
  const dropDevVars = () => { if (ownDevVars) rmSync(devVars, { force: true }); };
  if (ownDevVars) {
    if (existsSync(devVars)) throw new Error("apps/portal/.dev.vars already exists; this run does not overwrite or remove a file it did not make.");
    writeFileSync(devVars, `APP_URL=http://127.0.0.1:${port}\n`, { mode: 0o600 });
    process.once("exit", dropDevVars);
  }
  let pgid = 0, status = 0;
  const killGroup = () => { if (pgid) { try { process.kill(-pgid, "SIGTERM"); } catch { /* gone */ } } };
  // A SIGINT or SIGTERM removes `.dev.vars` and stops the server's process group before the process exits: the next run would refuse to start on a file left behind.
  const dropSignalHandlers = cleanupOnSignal(() => { dropDevVars(); killGroup(); rmSync(temp, { recursive: true, force: true }); });
  const NOTICE = /Retry the same command to continue/g, notices = () => existsSync(logPath) ? (readFileSync(logPath, "utf8").match(NOTICE) ?? []).length : 0;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const before = notices();
    step(`dev server on port ${port} (${mode === "stub" ? `GHL stub on 127.0.0.1:${stubPort}, writes allowed to the stub only` : "GHL to a dead port, GHL_READ_ONLY=true"}), log ${logPath}`);
    // FX_FAKE_RATES=on gives the offer fixed test rates (outside production only): the closer's save needs rates, and the Airwallex key of this stack is fake.
    const out = openSync(logPath, "a"), env = { ...process.env, PORT: String(port), MAIL_CAPTURE: "text", SYNC_CRON_SECRET: cronSecret, FX_FAKE_RATES: "on" };
    delete env.DOTENV_PRIVATE_KEY; delete env.DOTENV_PRIVATE_KEY_PRODUCTION;
    const child = spawn("bash", [script], { cwd: REPO, detached: true, stdio: ["ignore", out, out], env });
    child.unref();
    pgid = child.pid;
    const deadline = Date.now() + 300_000;
    status = 0;
    while (Date.now() < deadline && groupAlive(pgid)) {
      status = await fetch(`${base}/login`).then(res => res.status).catch(() => 0);
      if (status === 200) break;
      await sleep(1000);
    }
    if (status === 200) await sleep(5000); // Next can still stop itself for its upgrade notice right after the first page
    if (status === 200 && groupAlive(pgid) && notices() === before) break;
    // Next 16 stops `next dev` once under a coding agent to print an upgrade notice ("Retry the same command to continue") and lets a retry within 5 minutes through. The notice is
    // for the operator: this run neither follows it nor upgrades anything; it starts the server once more.
    if (attempt === 1 && notices() > before) { try { process.kill(-pgid, "SIGTERM"); } catch { /* gone */ } await sleep(1500); step("next dev stopped for its upgrade notice; starting it again as the notice allows"); continue; }
    break;
  }
  if (status !== 200 || !groupAlive(pgid)) { dropDevVars(); killGroup(); dropSignalHandlers(); throw new Error(`the server did not become ready (/login answered ${status || "nothing"}); read ${logPath}`); }
  return {
    base, port, pgid, mode, logPath, cronSecret,
    async stop() {
      try { process.kill(-pgid, "SIGTERM"); } catch { /* gone */ }
      for (let i = 0; i < 20 && (groupAlive(pgid) || listening(port).length); i++) await sleep(500);
      // The group is gone; a straggler that still holds the port is a child that left it: only that listener of ours is stopped.
      if (listening(port).length && !groupAlive(pgid)) for (const pid of listening(port)) { try { process.kill(pid, "SIGTERM"); } catch { /* gone */ } }
      rmSync(temp, { recursive: true, force: true });
      dropDevVars();
      dropSignalHandlers();
      return !listening(port).length;
    },
  };
}

// ---------- Playwright sessions: the assertions (role locators), with the console, page errors and responses of 400 or more kept per session ----------
export async function launchBrowser({ headed }) { return playwright().chromium.launch({ headless: !headed }); }

/** Signs the context in through the endpoint the /login form posts to. Throws with the status, never with the credentials. */
export async function signInContext(context, base, { email, password }, jar) {
  // One sign-in per account per run: the sign-in route is rate limited, and every later session of the account takes the cookies of the first.
  if (jar?.has(email)) { await context.addCookies(jar.get(email)); return; }
  const res = await context.request.post(`${base}/api/auth/sign-in/email`, { data: { email, password }, headers: { origin: base }, failOnStatusCode: false, maxRedirects: 0 });
  if (res.status() !== 200) throw new Error(`sign-in answered ${res.status()}`);
  jar?.set(email, await context.cookies());
}

/**
 * A page at `width` for `as` (a key of ctx.creds, or null for signed out). `scopes` name the scenes whose expected errors apply to it (lib.mjs ALLOWED_RESPONSES).
 * `session.log` keeps requests that answered 400 or more (method, path without query, status), failed requests, console errors and warnings, and page errors; `mark()` and `since()` slice it.
 */
export async function openSession(ctx, { as = null, width = 1440, height, scopes = [], theme = "dark" } = {}) {
  const phone = width <= 480, base = ctx.base;
  const context = await ctx.browser.newContext({ baseURL: base, colorScheme: theme, acceptDownloads: true, viewport: { width, height: height ?? (phone ? 844 : 900) }, isMobile: phone, hasTouch: phone });
  if (as) await signInContext(context, base, ctx.creds[as], (ctx.cookieJar ??= new Map()));
  const page = await context.newPage(), log = { as: as ?? "signed out", width, scopes, network: [], console: [], pageErrors: [], trace: [] };
  const path = raw => { try { const url = new URL(raw); return url.origin === base ? url.pathname : `${url.origin}${url.pathname}`; } catch { return "?"; } };
  page.on("response", res => { if (res.status() >= 400) log.network.push(`${res.request().method()} ${path(res.url())} ${res.status()}`); });
  // The writes of the session in order (for a failure's diagnosis, report.json): response and finish of every non-GET request.
  const answered = new Map(); // request -> the status it was answered with
  page.on("response", res => { answered.set(res.request(), res.status()); if (res.request().method() !== "GET") log.trace.push(`${res.request().method()} ${path(res.url())} ${res.status()}`); });
  page.on("requestfinished", req => { if (req.method() !== "GET") log.trace.push(`${req.method()} ${path(req.url())} finished`); });
  // A write the server answered (below 400) whose body the browser dropped because the page moved on is not a failed write: "cut after 200". One that never got an answer stays "failed".
  page.on("requestfailed", req => {
    const status = answered.get(req), error = req.failure()?.errorText ?? "";
    log.network.push(req.method() !== "GET" && status && status < 400 && /ERR_ABORTED/.test(error) ? `${req.method()} ${path(req.url())} cut after ${status}` : `${req.method()} ${path(req.url())} failed ${error}`);
  });
  page.on("console", msg => { if (["error", "warning"].includes(msg.type())) log.console.push(`${msg.type()}: ${msg.text().slice(0, 220)}`); });
  page.on("pageerror", error => log.pageErrors.push(String(error.message).slice(0, 220)));
  const session = {
    as, page, context, log, base,
    mark: () => ({ network: log.network.length, console: log.console.length, pageErrors: log.pageErrors.length }),
    since: mark => ({ network: log.network.slice(mark.network), console: log.console.slice(mark.console), pageErrors: log.pageErrors.slice(mark.pageErrors) }),
    /** A request through this session's cookies (the same origin header the forms send). `body`: JSON, `{ multipart }` or `{ raw, type }`. Answers { status, json }. */
    async api(method, apiPath, body, headers = {}) {
      const data = body?.multipart ? { multipart: body.multipart } : body?.raw ? { data: body.raw, headers: { "content-type": body.type } } : body === undefined ? {} : { data: body };
      const res = await context.request.fetch(apiPath, { method, failOnStatusCode: false, maxRedirects: 0, ...data, headers: { origin: base, ...data.headers, ...headers } });
      let json = null;
      try { json = await res.json(); } catch { /* not JSON */ }
      // A request made with this session's cookies counts like one the page made: a refusal the check provokes has to be on the allow-list.
      if (res.status() >= 400) log.network.push(`${method} ${apiPath.split("?")[0]} ${res.status()}`);
      return { status: res.status(), json };
    },
    async close() { await context.close(); },
  };
  ctx.sessions.push(session);
  return session;
}

/** Waits for the network to go quiet and for every Skeleton status (the route's "Loading the page") to go away. */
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
export const textOf = page => page.locator("body").innerText().catch(() => "");

// ---------- the evidence shooter: Ardia, profile FXP QA ----------
const ardiaCli = (args, { cwd = REPO, input, timeout = 90_000 } = {}) => spawnSync("ardia", args, { cwd, encoding: "utf8", input, timeout, maxBuffer: 64 * 1024 * 1024 });
export const ardiaReachable = () => { const result = ardiaCli(["windows"], { timeout: 15_000 }); return result.status === 0; };
const untrusted = text => String(text).replace(/<<<(END_)?UNTRUSTED_PAGE_CONTENT[^>]*>>>[^\n]*\n?/g, "");

/**
 * Ardia, in the FXP QA profile only. The tab is opened with `ardia call apply` (profile id read from `ardia call profiles.list` by name, never the default profile), picked for this
 * directory's `ardia browse` session by a marker in its URL, and moved with `tabs.navigate` on that tab id. `ardia browse open` and `goto` are NEVER used: on this Ardia they open the tab in
 * the Personal window. Never `--here`, `tab active` or an attached user tab. `close()` closes the one tab this run opened.
 */
export class Ardia {
  constructor({ profileName = "FXP QA", base }) { this.profileName = profileName; this.base = base; this.tabId = null; this.ref = null; this.as = null; this.width = null; this.sessions = new Map(); this.worn = []; }
  static call(method, params) { const result = ardiaCli(["call", method, "--params", JSON.stringify(params), "--json"]); if (result.status !== 0) throw new Error(`ardia call ${method} failed: ${short(result.stderr || result.stdout)}`); return JSON.parse(result.stdout); }
  profileId() {
    const result = ardiaCli(["call", "profiles.list", "--json"]);
    if (result.status !== 0) throw new Error(`ardia call profiles.list failed: ${short(result.stderr)}`);
    const profile = JSON.parse(result.stdout).find(item => item.name === this.profileName);
    if (!profile || profile.default) throw new Error(`no Ardia profile named "${this.profileName}" (never the default profile)`);
    return profile.id;
  }
  async open() {
    const profile = this.profileId(), mark = `fxpqa${randomBytes(3).toString("hex")}`;
    const opened = Ardia.call("apply", { ops: [{ op: "open", urls: [`${this.base}/login?${mark}`], profile, activate: false }] });
    this.tabId = opened.results?.[0]?.tabs?.[0];
    if (!this.tabId) throw new Error("Ardia opened no tab");
    for (let i = 0; i < 15 && !this.ref; i++) {
      const list = ardiaCli(["browse", "tab", "list"]).stdout.split("\n").find(line => line.includes(mark));
      this.ref = list?.match(/\bt\d+\b/)?.[0] ?? null;
      if (!this.ref) await sleep(1000);
    }
    if (!this.ref) { await this.close(); throw new Error("the Ardia tab was opened but not listed"); }
    ardiaCli(["browse", "tab", this.ref]);
    // The windows list proves the tab is in the FXP QA window and nowhere else.
    const where = ardiaCli(["windows"]).stdout.split(/\n(?=window )/).find(block => block.includes(this.tabId));
    if (!where || !new RegExp(`^window \\S+\\s+.*\\b${this.profileName}\\s*$`, "m").test(where.split("\n")[0])) { await this.close(); throw new Error(`the Ardia tab is not in the ${this.profileName} window`); }
    await this.settle();
    this.startCapture();
    return this;
  }
  browse(args, options) { return ardiaCli(["browse", ...args], options); }
  /** Evaluates JS in the tab and answers its JSON result. `script` goes through stdin, so a password never reaches a process list. */
  eval(script) {
    const result = this.browse(["eval", "--stdin", "--json"], { input: script });
    try { const body = JSON.parse(untrusted(result.stdout).trim().split("\n").filter(line => line.startsWith("{")).pop() ?? "{}"); if (!body.success) throw new Error(body.error?.message ?? body.error ?? "eval failed"); return body.data?.result; }
    catch (error) { throw new Error(`ardia eval failed: ${short(error)} ${short(result.stderr)}`); }
  }
  async navigate(url) {
    Ardia.call("tabs.navigate", { tab: this.tabId, url });
    await sleep(400);
    await this.settle();
  }
  async settle(timeout = 30_000) {
    const deadline = Date.now() + timeout;
    let calm = 0;
    while (Date.now() < deadline) {
      let ready = false;
      try { ready = this.eval(`document.readyState === "complete" && !document.querySelector(".ds-skeleton-label") && !document.querySelector("[aria-busy='true']")`); } catch { /* the page is changing */ }
      calm = ready ? calm + 1 : 0;
      if (calm >= 2) break;
      await sleep(500);
    }
    await sleep(600);
  }
  startCapture() { this.browse(["errors"]); this.browse(["console", "--clear"]); this.browse(["network", "requests", "--clear"]); }
  /**
   * What the tab logged since the last call, as the log shape of lib.mjs classify: uncaught errors (`errors`), console errors and warnings (`console`) and requests of 400 or more
   * (`network requests --status 4xx|5xx`). Each is read first and cleared after: `--clear` prints nothing of what it clears.
   */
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
      let path = match[2]; try { const url = new URL(match[2]); path = url.origin === this.base ? url.pathname : `${url.origin}${url.pathname}`; } catch { /* keep as is */ }
      log.network.push(`${match[1]} ${path} ${match[3]}`);
    }
    this.browse(["network", "requests", "--clear"]);
    return log;
  }
  /**
   * Signs the tab in as `who` with the session cookies of a Playwright sign-in (`getCookies`: an async function answering a Playwright cookie list, called once for each account of the run), never
   * with the password: an Ardia eval script, its stderr and its session record would hold it. Changing role only swaps the cookies (a sign-out would end a session on the server and cost a new
   * sign-in, which the portal limits to 10 for each address in 15 minutes); `close()` signs every one of these sessions out. Any failure is the one generic error: no detail can carry a secret.
   */
  async signIn(who, getCookies) {
    if (this.as === who) return;
    try {
      await this.navigate(`${this.base}/login`);
      this.expireCookies();
      const cookies = this.sessions.get(who) ?? await getCookies();
      for (const cookie of cookies) {
        const args = ["cookies", "set", cookie.name, cookie.value, "--url", this.base, "--path", cookie.path || "/", ...(cookie.httpOnly ? ["--httpOnly"] : []), ...(cookie.secure ? ["--secure"] : []),
          ...(["Strict", "Lax", "None"].includes(cookie.sameSite) ? ["--sameSite", cookie.sameSite] : []), ...(cookie.expires > 0 ? ["--expires", String(Math.floor(cookie.expires))] : [])];
        if (this.browse(args).status !== 0) throw new Error("cookie");
      }
      this.sessions.set(who, cookies); this.worn = cookies;
      if (this.eval(`fetch('/api/auth/get-session').then(r => r.status).catch(() => 0)`) !== 200) throw new Error("session");
    } catch { throw new Error("Ardia sign-in failed"); }
    this.as = who;
  }
  /** Takes the cookies this tab holds out of it (set with a date in the past): the next role's cookies do not meet them. */
  expireCookies() {
    for (const cookie of this.worn) this.browse(["cookies", "set", cookie.name, "x", "--url", this.base, "--path", cookie.path || "/", "--expires", "1"]);
    this.worn = [];
  }
  /** Ends the session of the role the tab holds on the server too, and forgets its cookies. */
  async signOut() {
    if (!this.as) return;
    await this.navigate(`${this.base}/login`);
    this.eval(`fetch('/api/auth/sign-out', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then(r => r.status)`);
    this.expireCookies();
    this.sessions.delete(this.as);
    this.as = null;
  }
  setViewport(width, height) {
    if (this.width === width) return;
    const params = JSON.stringify({ width, height: height ?? (width <= 480 ? 844 : 900), deviceScaleFactor: 1, mobile: width <= 480 });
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
  /** One step of a shot's plan. Answers null, or the reason it failed (the shot is still taken). */
  step(step) {
    try {
      let result;
      if (step.click) result = this.browse(["find", "role", step.click.role ?? "button", "click", "--name", step.click.name]);
      else if (step.clickText) result = this.browse(["find", "text", step.clickText, "click"]);
      else if (step.fill) result = this.browse(["find", "label", step.fill.label, "fill", step.fill.value]);
      else if (step.press) result = this.browse(["press", step.press]);
      else if (step.scrollTo) result = this.browse(["scrollintoview", `text=${step.scrollTo}`]);
      else if (step.upload) result = this.browse(["upload", step.upload.selector, step.upload.file]);
      else if (step.eval) { this.eval(step.eval); return null; }
      else if (step.wait) { spawnSync("sleep", [String(step.wait / 1000)]); return null; }
      return result && result.status !== 0 ? short(untrusted(result.stdout + result.stderr).split("\n").filter(Boolean).pop()) : null;
    } catch (error) { return short(error); }
  }
  async close() {
    // Ends every session of the run on the target (staging included), not only the one in this tab.
    await this.signOut().catch(() => undefined);
    for (const [who, cookies] of [...this.sessions]) { try { await this.signIn(who, async () => cookies); await this.signOut(); } catch { this.sessions.delete(who); } }
    this.browse(["close"]);
    if (this.tabId) { try { Ardia.call("apply", { ops: [{ op: "tab.close", tabs: [this.tabId] }] }); } catch { /* already gone */ } }
    const gone = !ardiaCli(["windows"]).stdout.includes(this.tabId ?? "never");
    this.tabId = null;
    return gone;
  }
}

/**
 * The cookies of a new session of `as`: one Playwright sign-in in a context that is closed at once. Never the cookies of a Playwright scene session: the tab signs that session out at the end
 * of the run, and a sign-out ends a session on the server, so a shared one would sign the scene's own pages out. (The Ardia class keeps them for the run: one sign-in for each account.)
 */
async function sessionCookies(ctx, as) {
  const jar = new Map(), context = await ctx.browser.newContext({ baseURL: ctx.base });
  try { await signInContext(context, ctx.base, ctx.creds[as], jar); return jar.get(ctx.creds[as].email); } finally { await context.close(); }
}

/**
 * The shots of the run. Ardia is the shooter that counts; Playwright headless is used only when Ardia is not reachable (`ardia windows` exits 2), and the report says so.
 * `shot({ id, label, as, path, widths, full, steps, blur })` answers the files written. Steps only show state (open a form, fill a field): a shot never presses a save button.
 */
export function makeEvidence(ctx) {
  const driver = {
    name: ctx.opts.ardia && ardiaReachable() ? "ardia" : "playwright", ardia: null, session: null, count: 0, logs: [], notes: [],
    /** The Ardia tab's logs judged with the allow-list of the scene each shot belonged to. */
    judge() { const out = { expected: [], unexpected: [] }; for (const item of driver.logs) { const verdict = classify(item.log, { scopes: item.scopes, target: ctx.target, used: ctx.used }); out.expected.push(...verdict.expected); out.unexpected.push(...[...verdict.unexpected.network, ...verdict.unexpected.console, ...verdict.unexpected.pageErrors].map(line => `${item.label}: ${line}`)); } return out; },
  };
  const file = (issue, label, width) => join(ctx.shotsDir, `${String(++driver.count).padStart(2, "0")}-${issue}-${label}-${width}.png`);
  const mark = NAME_MARK;
  return {
    driver,
    async shot({ issue, label, as, path, widths = [1440, 390], full = false, steps = [], blur = true, fold = false }) {
      const written = [];
      if (driver.name === "ardia") {
        driver.ardia ??= await new Ardia({ profileName: ctx.opts.ardiaProfile, base: ctx.base }).open();
        const a = driver.ardia;
        if (as) await a.signIn(as, () => sessionCookies(ctx, as)); else await a.signOut();
        for (const width of widths) {
          a.setViewport(width);
          await a.navigate(`${ctx.base}${path}`);
          for (const step of steps) { const failed = a.step(step); if (failed) driver.notes.push(`${label} ${width}: step failed (${failed})`); await sleep(400); }
          if (steps.length) await a.settle();
          if (blur) a.eval(`(${blurPage})(${JSON.stringify({ mark })})`);
          written.push(a.screenshot(file(issue, label, width), { full }));
          if (fold && full) written.push(a.screenshot(file(issue, `${label}-fold`, width)));
          driver.logs.push({ label: `${label} ${width}`, scopes: ctx.scopes, log: a.collect() });
        }
      } else {
        for (const width of widths) {
          const s = await openSession(ctx, { as, width, scopes: ["evidence"] });
          await visit(s, path);
          for (const step of steps) { try { if (step.click) await s.page.getByRole(step.click.role ?? "button", { name: step.click.name, exact: step.click.exact ?? false }).click(); else if (step.clickText) await s.page.getByText(step.clickText, { exact: true }).click(); else if (step.fill) await s.page.getByLabel(step.fill.label).fill(step.fill.value); else if (step.press) await s.page.keyboard.press(step.press); } catch (error) { driver.notes.push(`${label} ${width}: step failed (${short(error)})`); } }
          if (steps.length) await settle(s.page);
          if (blur) await s.page.evaluate(blurPage, { mark });
          mkdirSync(ctx.shotsDir, { recursive: true });
          const out = file(issue, label, width);
          await s.page.screenshot({ path: out, fullPage: full });
          written.push(out);
          await s.close();
        }
      }
      return written;
    },
    /** A Playwright shot of a page the caller holds (a result that lives in the page's own state, which Ardia cannot reach without pressing the button itself). Blurred like the others. */
    async pageShot(page, { issue, label, width, full = false }) {
      mkdirSync(ctx.shotsDir, { recursive: true });
      await page.evaluate(blurPage, { mark });
      const out = file(issue, label, width);
      await page.screenshot({ path: out, fullPage: full });
      driver.notes.push(`${label} ${width}: taken with Playwright (the result sits in the page state of the button press)`);
      return out;
    },
    async close() { if (driver.ardia) return driver.ardia.close(); return true; },
  };
}


// ---------- the unit tests that an issue's last AC names ----------
/** Runs the named test files of apps/portal with the repo's own test command and reads the node:test summary. Answers { result, detail }. */
export function runUnit(check) {
  const files = check.tests.map(name => `tests/${name}`);
  const started = Date.now();
  const res = spawnSync(TSX, ["--import", "./tests/setup-env.ts", "--test", "--test-concurrency=2", "--test-force-exit", "--test-timeout=600000", ...files], { cwd: PORTAL, encoding: "utf8", maxBuffer: 128 * 1024 * 1024, timeout: 900_000, env: { ...process.env, NODE_ENV: "test", TMPDIR: process.env.TMPDIR ?? "/Volumes/external-ssd/tmp/" } });
  const out = `${res.stdout}\n${res.stderr}`, number = key => Number(new RegExp(`^(?:ℹ|#) ${key} (\\d+)`, "m").exec(out)?.[1] ?? NaN);
  const [tests, pass, fail] = [number("tests"), number("pass"), number("fail")];
  const seconds = Math.round((Date.now() - started) / 1000);
  if (Number.isNaN(tests)) return { result: "FAIL", detail: `the test run printed no summary (exit ${res.status}): ${out.trim().split("\n").slice(-3).join(" | ").slice(0, 200)}` };
  return { result: res.status === 0 && fail === 0 && tests > 0 ? "PASS" : "FAIL", detail: `${files.length} files: ${pass} of ${tests} tests pass, ${fail} fail (${seconds}s)` };
}

// ---------- the local GHL stub: accepts only the CV Link write of #652, on a loopback port ----------
import { createServer } from "node:http";
/**
 * A GHL on 127.0.0.1 for the local #652 run: the made-up contacts of this run with their CV Link, the field list, reads, and the one write Update makes (PUT /contacts/<id> with `customFields`).
 * Any other write is refused with 405. `log` keeps every request so a check can prove what was written; nothing here reaches a real location.
 */
export function startGhlStub({ port, contacts }) {
  const CV_FIELD = "e657-cv-link", fields = [{ id: CV_FIELD, name: "CV Link", fieldKey: "contact.cv_link", dataType: "TEXT" }];
  const state = new Map(contacts.map(contact => [contact.id, { ...contact, customFields: contact.link ? [{ id: CV_FIELD, value: contact.link }] : [] }]));
  const log = [];
  const server = createServer((request, response) => {
    const chunks = [];
    request.on("data", chunk => chunks.push(chunk));
    request.on("end", () => {
      const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`), path = url.pathname, method = request.method ?? "GET";
      const json = (body, status = 200) => { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify(body)); };
      let body; try { body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined; } catch { body = undefined; }
      if (path === "/_log") return json(log);
      log.push({ method, path, ...(body === undefined ? {} : { body }) });
      const read = method === "GET" || (method === "POST" && path === "/contacts/search");
      if (!read) {
        const found = state.get(decodeURIComponent(path.replace(/^\/contacts\//, "")));
        if (method !== "PUT" || !found || !body || typeof body !== "object") return json({ error: "This stub takes only a PUT of a known contact." }, 405);
        const { customFields = [], ...standard } = body;
        for (const entry of customFields) { const at = found.customFields.findIndex(item => item.id === entry.id); const next = { id: entry.id, value: entry.field_value }; if (at >= 0) found.customFields[at] = next; else found.customFields.push(next); }
        Object.assign(found, standard);
        return json({ contact: toGhl(found) });
      }
      if (path.startsWith("/locations/")) return json({ customFields: fields });
      if (path === "/contacts/search") return json({ contacts: [...state.values()].map(toGhl), total: state.size });
      const found = state.get(decodeURIComponent(path.replace(/^\/contacts\//, "")));
      return found ? json({ contact: toGhl(found) }) : json({ error: "Unknown." }, 404);
    });
  });
  const toGhl = ({ id, first, last, email, customFields }) => ({ id, type: "player", contactName: `${first} ${last}`, firstName: first, lastName: last, email, tags: ["pro_pathway", "shortlist_completed"], customFields });
  return new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(port, "127.0.0.1", () => done({
      port, log, fieldId: CV_FIELD, fields,
      linkOf: id => String(state.get(id)?.customFields.find(item => item.id === CV_FIELD)?.value ?? ""),
      writes: () => log.filter(item => item.method !== "GET" && !(item.method === "POST" && item.path === "/contacts/search")),
      stop: () => new Promise(res => server.close(() => res())),
    }));
  });
}
