/**
 * Issue #660, slice 1: the signed-out lab. Loads each auth route (AUTH_PATHS in scripts/lib/perf-auth.ts) `--runs` times (5 by default) in 2 profiles (desktop, and a
 * throttled mobile), cold (a new browser context) and warm (a second load in the same context), and prints FCP, LCP, CLS, TTFB, Server-Timing total, JS and CSS gzip
 * bytes, request count, the longest main-thread task (#660 slice 5) and whether fonts.googleapis.com was asked, at p75, and the first hop's `cf-cache-status`
 * (issue #660 slice 6: HIT where Cloudflare's cache in front of the Worker answered; none on a local build).
 *
 *   pnpm perf:auth --url http://localhost:8787 --budget     a local build (scripts/preview-no-key.sh); exits 1 when a value is over AUTH_BUDGET.local
 *   pnpm perf:auth --url https://portal-staging.futxperform1.workers.dev --budget     exits 1 on bytes, requests, longest task, Server-Timing, CLS or edge; FCP, LCP
 *                                                                                    and TTFB overruns are warnings (the network of the measuring machine)
 *   pnpm perf:auth --url <base> --runs 2 --routes /login,/terms --profiles mobile
 *   pnpm perf:auth --suggest-budget a.json,b.json            print budget lines (upper median of the files, +10%, with a floor), measuring nothing
 *
 * It never signs in and sends no web-vitals report (the beacon is dropped, as in scripts/perf-baseline.ts). Page loads (GET) only; `/pay/<token>` counts toward
 * that page's per-address limit like any visitor. Chromium resolves no host but the portal and Google Fonts (OFF_PORTAL), so `/privacy`'s redirect to the marketing site
 * stops at its 308, which is what that row measures, and no other site is loaded.
 * Results: the Markdown table on stdout and JSON in e2e/artifacts/perf/ (git-ignored).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { chromium } from "@playwright/test";
import type { Browser, BrowserContext, Page, Request, Response } from "@playwright/test";
import { AUTH_BUDGET, AUTH_PATHS, AUTH_ROUTES, budgetSource, coloOf, coloSummary, markdownTable, overBudget, parseServerTiming, PROFILES, splitBudget, suggestBudget } from "./lib/perf-auth";
import type { AuthRoute, AuthRow, AuthRun, Cache, ProfileName } from "./lib/perf-auth";
import { clsFromShifts, serverTimes, targetOf } from "./lib/perf-baseline";

const args = process.argv.slice(2);
const option = (name: string) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : undefined; };
const list = (name: string) => option(name)?.split(",").map(item => item.trim()).filter(Boolean);
const OUT_DIR = resolve("e2e/artifacts/perf");

// Layout shifts and LCP from the start of the load (buffered observers), before any portal script runs; the portal's web-vitals beacon is dropped (Playwright's
// request routing does not see sendBeacon). Same as scripts/perf-baseline.ts.
const OBSERVE = () => {
  const beacon = navigator.sendBeacon?.bind(navigator);
  navigator.sendBeacon = (url, data) => String(url).includes("/api/web-vitals") ? true : beacon ? beacon(url, data) : false;
  const store = { lcp: null as number | null, shifts: [] as { startTime: number; value: number; hadRecentInput: boolean }[], longTask: 0 };
  (window as unknown as { __perf: typeof store }).__perf = store;
  new PerformanceObserver(list => { for (const entry of list.getEntries()) store.lcp = entry.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
  new PerformanceObserver(list => {
    for (const entry of list.getEntries() as unknown as { startTime: number; value: number; hadRecentInput: boolean }[]) store.shifts.push({ startTime: entry.startTime, value: entry.value, hadRecentInput: entry.hadRecentInput });
  }).observe({ type: "layout-shift", buffered: true });
  // Issue #660 (slice 5): Chromium reports each main-thread task over 50 ms; the longest one counts.
  new PerformanceObserver(list => { for (const entry of list.getEntries()) store.longTask = Math.max(store.longTask, entry.duration); }).observe({ type: "longtask", buffered: true });
};

/**
 * Chromium resolves only the portal and Google Fonts; every other host fails DNS in the browser. Playwright's routes do not see the target of a redirect, so this is
 * what keeps `/privacy`'s 308 from loading the marketing site, and a third-party script from being fetched at all.
 */
const OFF_PORTAL = (portalHost: string) => `MAP * ~NOTFOUND, EXCLUDE ${portalHost}, EXCLUDE localhost, EXCLUDE 127.0.0.1, EXCLUDE fonts.googleapis.com, EXCLUDE fonts.gstatic.com`;

/** gzip size of a response body by URL; hashed assets are the same file on every load, so each is compressed once. */
const gzipped = new Map<string, number>();

async function context(browser: Browser, baseUrl: string, profile: ProfileName): Promise<BrowserContext> {
  const { viewport, deviceScaleFactor, isMobile } = PROFILES[profile];
  const created = await browser.newContext({ baseURL: baseUrl, viewport, deviceScaleFactor, isMobile, hasTouch: isMobile });
  await created.route("**/api/web-vitals", route => route.abort());
  await created.addInitScript(OBSERVE);
  return created;
}

async function throttle(page: Page, profile: ProfileName) {
  const { network, cpu } = PROFILES[profile];
  if (!network && cpu === 1) return;
  const cdp = await page.context().newCDPSession(page);
  if (network) await cdp.send("Network.emulateNetworkConditions", { offline: false, ...network });
  if (cpu !== 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
}

async function load(page: Page, baseUrl: string, path: string): Promise<AuthRun> {
  const origin = new URL(baseUrl).origin;
  const bodies: Promise<{ type: "js" | "css"; bytes: number }>[] = [];
  let requests = 0, googleFonts = false, navigation: Request | undefined;
  const onRequest = (request: Request) => {
    if (!navigation && request.isNavigationRequest() && request.frame() === page.mainFrame()) navigation = request;
    const url = new URL(request.url());
    if (url.hostname === "fonts.googleapis.com") googleFonts = true;
    if (url.origin === origin || url.hostname.startsWith("fonts.")) requests++;
  };
  const onResponse = (response: Response) => {
    const type = response.request().resourceType() === "script" ? "js" : response.request().resourceType() === "stylesheet" ? "css" : null;
    if (!type || response.status() !== 200 && response.status() !== 304) return;
    const url = response.url();
    bodies.push((async () => {
      if (!gzipped.has(url)) gzipped.set(url, gzipSync(await response.body()).length);
      return { type, bytes: gzipped.get(url)! };
    })().catch(() => ({ type, bytes: 0 })));
  };
  page.on("request", onRequest);
  page.on("response", onResponse);
  try {
    // A redirect off the portal (/privacy) ends in a DNS error (see OFF_PORTAL), so the navigation fails there and only the portal's own hop is measured.
    const response = await page.goto(path, { waitUntil: "load", timeout: 90_000 }).catch((error: Error) => { if (/ERR_NAME_NOT_RESOLVED/.test(error.message)) return null; throw error; });
    // The first hop of the navigation: its status and Server-Timing (for /privacy, the 308 itself).
    const first = navigation, firstResponse = await first?.response();
    if (!first || !firstResponse) throw new Error(`${path}: no response from the portal`);
    const offPortal = !response;
    // LCP and CLS settle after load (late images, fonts); a fixed wait, as in perf-baseline.
    if (!offPortal) await page.waitForTimeout(2_500);
    const raw = offPortal ? null : await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
      const store = (window as unknown as { __perf: { lcp: number | null; shifts: { startTime: number; value: number; hadRecentInput: boolean }[]; longTask: number } }).__perf;
      return { ttfb: nav.responseStart, fcp: performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? null, lcp: store.lcp, shifts: store.shifts, longTask: store.longTask, timing: nav.serverTiming.map(entry => ({ name: entry.name, duration: entry.duration })) };
    });
    const timing = first.timing();
    const firstTiming = serverTimes(parseServerTiming(firstResponse.headers()["server-timing"] ?? ""));
    const sizes = await Promise.all(bodies);
    const sum = (type: "js" | "css") => sizes.filter(size => size.type === type).reduce((total, size) => total + size.bytes, 0);
    return {
      fcp: raw?.fcp ?? null, lcp: raw?.lcp ?? null, cls: raw ? clsFromShifts(raw.shifts) : null,
      ttfb: raw?.ttfb ?? Math.max(0, timing.responseStart),
      total: raw ? serverTimes(raw.timing).total ?? firstTiming.total : firstTiming.total,
      js: sum("js"), css: sum("css"), requests, googleFonts, status: firstResponse.status(), finalUrl: offPortal ? new URL(firstResponse.headers().location ?? "", page.url()).href : page.url(),
      longTask: raw ? Math.round(raw.longTask) : null,
      edge: firstResponse.headers()["cf-cache-status"] ?? null,
      colo: coloOf(firstResponse.headers()["cf-ray"]),
    };
  } finally { page.off("request", onRequest); page.off("response", onResponse); }
}

async function measure(browser: Browser, baseUrl: string, routes: readonly AuthRoute[], profiles: readonly ProfileName[], runs: number): Promise<AuthRow[]> {
  const rows: AuthRow[] = [];
  for (const profile of profiles) for (const route of routes) {
    const results: Record<Cache, AuthRun[]> = { cold: [], warm: [] };
    let skipped: string | undefined;
    for (let run = 1; run <= runs && !skipped; run++) {
      const created = await context(browser, baseUrl, profile);
      try {
        const page = await created.newPage();
        await throttle(page, profile);
        results.cold.push(await load(page, baseUrl, AUTH_PATHS[route]));
        results.warm.push(await load(page, baseUrl, AUTH_PATHS[route]));
        process.stderr.write(`${profile} ${route} run ${run}/${runs}\n`);
      } catch (error) {
        skipped = error instanceof Error ? error.message.split("\n")[0] : "failed";
      } finally { await created.close(); }
    }
    for (const cache of ["cold", "warm"] as const) rows.push(skipped ? { route, profile, cache, runs: [], skipped } : { route, profile, cache, runs: results[cache] });
  }
  return rows;
}

function suggest(files: string[]) {
  const saved = files.map(file => JSON.parse(readFileSync(file, "utf8")) as { target: string; rows: AuthRow[] });
  console.log(`// ${[...new Set(saved.map(run => run.target))].join(", ")}: from ${files.join(", ")}`);
  for (const line of suggestBudget(saved.map(run => run.rows))) console.log(budgetSource(line));
}

async function main() {
  const suggestFrom = list("suggest-budget");
  if (suggestFrom) return suggest(suggestFrom);
  const baseUrl = (option("url") ?? "").replace(/\/+$/, "");
  if (!baseUrl) throw new Error("Give the portal with --url (for example http://localhost:8787).");
  const target = targetOf(baseUrl);
  const runs = Math.max(1, Math.min(20, Number(option("runs") ?? 5) || 5));
  const routes = AUTH_ROUTES.filter(route => !list("routes") || list("routes")!.includes(route));
  const profiles = (["desktop", "mobile"] as const).filter(profile => !list("profiles") || list("profiles")!.includes(profile));
  const browser = await chromium.launch({ args: [`--host-resolver-rules=${OFF_PORTAL(new URL(baseUrl).hostname)}`] });
  let rows: AuthRow[];
  try { rows = await measure(browser, baseUrl, routes, profiles, runs); } finally { await browser.close(); }
  const at = new Date().toISOString();
  mkdirSync(OUT_DIR, { recursive: true });
  const file = resolve(OUT_DIR, `auth-${target}-${at.replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify({ target, baseUrl, at, runs, rows }, null, 2));
  console.log(markdownTable(rows, `### ${target} (${baseUrl}), ${at}, p75 of ${runs} runs, signed out`, baseUrl));
  console.log(`\nColo of each load (cf-ray): ${coloSummary(rows)}`);
  console.log(`Raw runs: ${file}`);
  if (!args.includes("--budget")) return;
  if (target === "production") { console.error("\nNo budget for production yet (#660 slice 9): --budget checks local and staging only."); process.exitCode = 1; return; }
  const budget = AUTH_BUDGET[target].filter(line => routes.includes(line.route) && profiles.includes(line.profile));
  // Staging: FCP, LCP and TTFB are the measuring machine's network (NETWORK_METRICS), so their overruns are warnings; local has no network in between.
  const { gate, advisory } = target === "staging" ? splitBudget(budget) : { gate: budget, advisory: [] };
  const slow = overBudget(rows.filter(row => row.skipped === undefined && row.runs.length), advisory);
  if (slow.length) { console.warn(`\nOver the ${target} time lines, a warning (the network sets them, see scripts/lib/perf-auth.ts):`); for (const line of slow) console.warn(`  ${line}`); }
  const problems = overBudget(rows, gate);
  if (problems.length) { console.error(`\nOver the ${target} budget (scripts/lib/perf-auth.ts):`); for (const problem of problems) console.error(`  ${problem}`); process.exitCode = 1; }
  else console.log(`\nWithin the ${target} budget: ${budget.length} lines checked${advisory.length ? " (FCP, LCP and TTFB as warnings)" : ""}.`);
}

main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
