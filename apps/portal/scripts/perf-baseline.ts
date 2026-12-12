/**
 * Issue #536 (PRD #535, decision 12): the before/after baseline. Loads each of the 10 in-scope pages `--runs` times (5 by default) in a fresh desktop Chromium
 * context (1280 x 800, cold cache, no throttling) and prints FCP, LCP, CLS and TTFB at p75, plus the Server-Timing gate and total when the Worker sends them.
 *
 *   pnpm perf:baseline --url https://portal-staging.futxperform1.workers.dev            staging, with the seeded test accounts (STAGING_SEED_PASSWORD)
 *   pnpm perf:baseline --url https://portal.futxperform.com                             production: PERF_STAFF_EMAIL/PASSWORD, PERF_PLAYER_EMAIL/PASSWORD and PERF_PLAYER_ID required
 *   pnpm perf:baseline --url http://localhost:3101 --runs 2 --pages /players,/settings  a local check
 *
 * Accounts are test accounts only (ACCOUNT_ENV in scripts/lib/perf-baseline.ts): production has no defaults, so a real player is never signed in by accident.
 * Read-only: page loads (GET) only. The only writes are the portal's own: one sign-in per account (a session row; a saved session younger than 20 minutes is reused)
 * and whatever a page load already writes for any visitor. The script blocks the page's own web-vitals beacon, so its runs never land in the web_vitals table.
 * Values come from the root .env or the process environment and are never printed. Results: the Markdown table on stdout and JSON in e2e/artifacts/perf/.
 */
import { mkdirSync, statSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import type { Browser } from "@playwright/test";
import { loadRootEnv } from "../e2e/support/env";
import { ACCOUNT_ENV, clsFromShifts, markdownTable, nothingMeasured, plan, serverTimes, STAGING_DEFAULTS, targetOf } from "./lib/perf-baseline";
import type { PerfRole, PerfRow, PerfRun } from "./lib/perf-baseline";

loadRootEnv();
const args = process.argv.slice(2);
const option = (name: string) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : undefined; };
const baseUrl = (option("url") ?? process.env.FUTXPERFORM_PORTAL_URL ?? "").replace(/\/+$/, "");
if (!baseUrl) throw new Error("Give the portal with --url (or FUTXPERFORM_PORTAL_URL).");
const runs = Math.max(1, Math.min(20, Number(option("runs") ?? 5) || 5));
const target = targetOf(baseUrl);
const pages = plan(option("player-id") ?? process.env.PERF_PLAYER_ID ?? (target === "staging" ? STAGING_DEFAULTS.playerId : undefined), option("pages")?.split(",").map(page => page.trim()));
const AUTH_DIR = resolve("e2e/.auth"), OUT_DIR = resolve("e2e/artifacts/perf");

/** The account for a role, or the reason there is none. Staging falls back to its seeded test accounts; local and production never fall back. */
function account(role: PerfRole): { email: string; password: string } | string {
  const names = ACCOUNT_ENV[role];
  const email = process.env[names.email] ?? (target === "staging" ? STAGING_DEFAULTS[role] : undefined);
  const password = process.env[names.password] ?? (target === "staging" ? process.env.STAGING_SEED_PASSWORD : undefined);
  if (!email || !password) return `no ${role} test account (${names.email} and ${names.password}${target === "staging" ? ", or STAGING_SEED_PASSWORD" : ""})`;
  return { email, password };
}

/** Signs in once and keeps the session in e2e/.auth (git-ignored); a saved session younger than 20 minutes is used again (the portal allows 10 sign-ins in 15 minutes). */
async function signIn(browser: Browser, role: PerfRole): Promise<string> {
  const details = account(role);
  if (typeof details === "string") throw new Error(details);
  const file = resolve(AUTH_DIR, `perf-${target}-${role}.json`);
  if (existsSync(file) && Date.now() - statSync(file).mtimeMs < 20 * 60_000) return file;
  mkdirSync(AUTH_DIR, { recursive: true });
  const context = await browser.newContext({ baseURL: baseUrl });
  try {
    const page = await context.newPage();
    await page.goto("/login");
    await page.getByLabel("Email address").fill(details.email);
    await page.locator('input[name="password"]').fill(details.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(url => !url.pathname.startsWith("/login"), { timeout: 30_000 });
    if (/password/.test(new URL(page.url()).pathname)) throw new Error(`the ${role} test account must change its password first`);
    await context.storageState({ path: file });
    return file;
  } finally { await context.close(); }
}

// Collects layout shifts and LCP from the start of the load (buffered observers), in the page, before any portal script runs. Also drops the portal's own
// web-vitals beacon (Playwright's request routing does not see sendBeacon), so baseline runs never reach the web_vitals table.
const OBSERVE = () => {
  const beacon = navigator.sendBeacon?.bind(navigator);
  navigator.sendBeacon = (url, data) => String(url).includes("/api/web-vitals") ? true : beacon ? beacon(url, data) : false;
  const store = { lcp: null as number | null, shifts: [] as { startTime: number; value: number; hadRecentInput: boolean }[] };
  (window as unknown as { __perf: typeof store }).__perf = store;
  new PerformanceObserver(list => { for (const entry of list.getEntries()) store.lcp = entry.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
  new PerformanceObserver(list => {
    for (const entry of list.getEntries() as unknown as { startTime: number; value: number; hadRecentInput: boolean }[]) store.shifts.push({ startTime: entry.startTime, value: entry.value, hadRecentInput: entry.hadRecentInput });
  }).observe({ type: "layout-shift", buffered: true });
};

async function measure(browser: Browser, state: string, path: string): Promise<PerfRun> {
  const context = await browser.newContext({ baseURL: baseUrl, storageState: state, viewport: { width: 1280, height: 800 } });
  try {
    // The reporter's fetch fallback; the beacon itself is dropped in OBSERVE.
    await context.route("**/api/web-vitals", route => route.abort());
    await context.addInitScript(OBSERVE);
    const page = await context.newPage();
    await page.goto(path, { waitUntil: "load", timeout: 60_000 });
    // LCP and CLS settle after load (late images, streamed sections); polls keep the network busy, so a fixed wait instead of network idle.
    await page.waitForTimeout(2_500);
    const finalPath = new URL(page.url()).pathname;
    if (finalPath.startsWith("/login")) throw new Error(`${path} sent the test account to sign-in: the session is not valid`);
    const raw = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
      const fcp = performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? null;
      const store = (window as unknown as { __perf: { lcp: number | null; shifts: { startTime: number; value: number; hadRecentInput: boolean }[] } }).__perf;
      return { ttfb: nav.responseStart, fcp, lcp: store.lcp, shifts: store.shifts, timing: nav.serverTiming.map(entry => ({ name: entry.name, duration: entry.duration })) };
    });
    return { fcp: raw.fcp, lcp: raw.lcp, cls: clsFromShifts(raw.shifts), ttfb: raw.ttfb, ...serverTimes(raw.timing), finalPath };
  } finally { await context.close(); }
}

async function main() {
  const browser = await chromium.launch();
  const rows: PerfRow[] = [], sessions = new Map<PerfRole, string | Error>();
  try {
    for (const page of pages) {
      if (!page.path) { rows.push({ route: page.route, path: "", role: page.role, runs: [], skipped: "no player id (--player-id or PERF_PLAYER_ID)" }); continue; }
      if (!sessions.has(page.role)) sessions.set(page.role, await signIn(browser, page.role).catch((error: Error) => error));
      const state = sessions.get(page.role)!;
      if (state instanceof Error) { rows.push({ route: page.route, path: page.path, role: page.role, runs: [], skipped: state.message }); continue; }
      const results: PerfRun[] = [];
      try {
        for (let run = 1; run <= runs; run++) {
          results.push(await measure(browser, state, page.path));
          process.stderr.write(`${page.route} run ${run}/${runs}\n`);
        }
        rows.push({ route: page.route, path: page.path, role: page.role, runs: results });
      } catch (error) {
        rows.push({ route: page.route, path: page.path, role: page.role, runs: [], skipped: error instanceof Error ? error.message.split("\n")[0] : "failed" });
      }
    }
  } finally { await browser.close(); }
  const at = new Date().toISOString();
  const table = markdownTable(rows, `### ${target} (${baseUrl}), ${at}, p75 of ${runs} runs, desktop 1280x800, cold cache`);
  mkdirSync(OUT_DIR, { recursive: true });
  const file = resolve(OUT_DIR, `${target}-${at.replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify({ target, baseUrl, at, runs, rows }, null, 2));
  console.log(table);
  console.log(`\nRaw runs: ${file}`);
  if (nothingMeasured(rows)) { console.error("No page was measured: every page was skipped (see the table)."); process.exitCode = 1; }
}

main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
