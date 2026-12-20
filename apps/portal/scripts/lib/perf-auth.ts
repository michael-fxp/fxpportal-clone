/**
 * Issue #660, slice 1: the pure parts of `pnpm perf:auth` (scripts/perf-auth.ts): the signed-out routes, the 2 profiles, the budget table and its check, the byte sum
 * and the result table. Tested in tests/perf-auth.test.ts. p75 and CLS come from the #536 baseline (scripts/lib/perf-baseline.ts).
 */
import { p75 } from "./perf-baseline";
import type { PerfTarget } from "./perf-baseline";

/** The signed-out pages, in the issue's order. `/pay` gets a token that never existed; `/accept-invite` a token that is not valid. */
export const AUTH_ROUTES = ["/login", "/reset-password", "/accept-invite", "/change-password", "/launch", "/pay/[token]", "/terms", "/privacy"] as const;
export type AuthRoute = (typeof AUTH_ROUTES)[number];
export const AUTH_PATHS: Record<AuthRoute, string> = {
  "/login": "/login", "/reset-password": "/reset-password", "/accept-invite": "/accept-invite?token=x", "/change-password": "/change-password", "/launch": "/launch",
  "/pay/[token]": "/pay/perf-auth-invalid-token", "/terms": "/terms", "/privacy": "/privacy",
};

export type ProfileName = "desktop" | "mobile";
export type Profile = {
  viewport: { width: number; height: number }; deviceScaleFactor: number; isMobile: boolean;
  /** CDP Network.emulateNetworkConditions (bytes per second, ms) and Emulation.setCPUThrottlingRate; null is no throttling. */
  network: { latency: number; downloadThroughput: number; uploadThroughput: number } | null; cpu: number;
};
/** Desktop: 1280x800, no throttling. Mobile: 390x844 (a 3x phone) on 1.6 Mbps down, 750 Kbps up, 150 ms RTT and a 4x slower CPU (Lighthouse's slow 4G). */
export const PROFILES: Record<ProfileName, Profile> = {
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, network: null, cpu: 1 },
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, network: { latency: 150, downloadThroughput: 1_600_000 / 8, uploadThroughput: 750_000 / 8 }, cpu: 4 },
};
export type Cache = "cold" | "warm";

/**
 * One page load. Times in ms from the start of the navigation; bytes are gzip of the JS and CSS bodies the page loaded (so they do not depend on the server's compression).
 * `longTask` (#660 slice 5) is the longest main-thread task from the start of the load to the end of the settle wait, 0 when no task took over 50 ms.
 * `edge` is the first hop's `cf-cache-status` (HIT when Cloudflare's cache in front of the Worker answered, issue #660 slice 6); null with no header (a local build).
 */
export type AuthRun = {
  fcp: number | null; lcp: number | null; cls: number | null; ttfb: number; total: number | null;
  js: number; css: number; requests: number; googleFonts: boolean; status: number; finalUrl: string; longTask: number | null; edge?: string | null;
};
export type AuthRow = { route: AuthRoute; profile: ProfileName; cache: Cache; runs: AuthRun[]; skipped?: string };

export const METRICS = ["fcp", "lcp", "cls", "ttfb", "total", "js", "css", "requests", "longTask"] as const;
export type Metric = (typeof METRICS)[number];
export type Summary = Record<Metric, number | null> & { googleFonts: boolean };

/** p75 of each metric over the runs; `googleFonts` is true when any run asked fonts.googleapis.com. */
export function summarize(runs: readonly AuthRun[]): Summary {
  const pick = (metric: Metric) => p75(runs.map(run => run[metric]).filter((value): value is number => value !== null));
  return { ...Object.fromEntries(METRICS.map(metric => [metric, pick(metric)])) as Record<Metric, number | null>, googleFonts: runs.some(run => run.googleFonts) };
}

export type BudgetTarget = Exclude<PerfTarget, "production">;
/**
 * One budget line: the most each metric may be at p75. A metric left out (or null) is not checked, for example LCP on `/privacy`, which redirects off the portal.
 * `edge`: the `cf-cache-status` every run must have (slice 6: HIT on the second load of a page Cloudflare's cache keeps).
 */
export type BudgetLine = { route: AuthRoute; profile: ProfileName; cache: Cache; edge?: string } & Partial<Record<Metric, number | null>>;

/**
 * The budget, per target, so one table serves a local preview of the built Worker (`scripts/preview-no-key.sh`) and staging. Slice 1 sets each line from a measured p75 with `budgetFrom` (+10%, with a floor);
 * each later slice of #660 lowers its own lines. Regenerate a target with `pnpm perf:auth --suggest-budget <run.json>[,<run.json>]` (the higher p75 of the files counts).
 */
export const AUTH_BUDGET: Record<BudgetTarget, readonly BudgetLine[]> = {
  // 0.204.0 (#646 auth shell): the built Worker on scripts/preview-no-key.sh, the highest p75 of 4 runs on 19 Dec 2026 (mobile LCP varies about 10% run to run).
  // 0.207.0 (#647, self-hosted Geist), 2 runs on 19 Dec 2026: CLS is 0 on every page (the 3 routes #660 names must stay at 0) and the Google Fonts requests are gone.
  // Mobile FCP (and LCP where it is the FCP) went up about 150 ms: the preloaded Geist latin (28 KB) shares the throttled 1.6 Mbps link with the render-blocking
  // CSS, so the first paint waits for both. Without the preload the font lands about 1.2 s after the first paint and CLS is 0.057 (A/B on one build, #647 PR).
  // `/privacy` from slice 3 (0.208.0): worker.ts answers the 308 before Next.js, so TTFB is 8-9 ms desktop and the 150 ms RTT on mobile (2 runs, 19 Dec 2026; the
  // 50 ms floor of budgetFrom sets the line). It has no Server-Timing, so no `total`.
  // Slice 7 (0.209.0), 2 runs on 19 Dec 2026, lowered only where `--suggest-budget` came out lower: `/change-password` desktop TTFB (worker.ts answers the 307; the row's other
  // values are /login's) and `/launch` cold total. Local D1 answers in about 1 ms, so the D1 calls slice 7 saves on `/pay` and `/launch` show on staging, not here.
  // Slice 4 (0.210.0, the auth CSS bundle): css and requests only, from 2 runs on 19 Dec 2026 (budgetFrom, +10%): 1 stylesheet of 12.0 KB gzip instead of 9 of
  // 96.8 KB, so 8 fewer requests on each page. The timing lines stay: they are noisy on this shared machine (A/B against main on the PR).
  // 0.211.0 (#660 slice 5, on top of slice 4): js, requests and longTask from 3 runs of 5 on 20 Dec 2026 (budgetFrom): 153.8-164.4 KB gzip, was 510-571 KB. Mobile cold
  // keeps a task of 364-535 ms: Chromium's EvaluateScript of Next's root main chunk (webpack runtime, react-dom, App Router bootstrap; then hydration in its microtasks)
  // under the 4x CPU, with about 10 ms of portal code in it (CPU profile of /terms). origin/main 547a6dde measured 482-723 ms there. A warm load (V8 code cache) has
  // none, or 50-60 ms on some runs, so the warm lines are 50 where no run had one and about 105 where one did.
  local: [
    { route: "/login", profile: "desktop", cache: "cold", fcp: 382, lcp: 382, cls: 0, ttfb: 87, total: 49, js: 178096, css: 13496, requests: 16, longTask: 140 },
    { route: "/login", profile: "desktop", cache: "warm", fcp: 218, lcp: 218, cls: 0, ttfb: 83, total: 47, js: 178096, css: 13496, requests: 16, longTask: 50 },
    { route: "/reset-password", profile: "desktop", cache: "cold", fcp: 310, lcp: 310, cls: 0, ttfb: 81, total: 44, js: 178717, css: 13496, requests: 17, longTask: 154 },
    { route: "/reset-password", profile: "desktop", cache: "warm", fcp: 210, lcp: 210, cls: 0, ttfb: 78, total: 42, js: 178717, css: 13496, requests: 17, longTask: 50 },
    { route: "/accept-invite", profile: "desktop", cache: "cold", fcp: 326, lcp: 326, cls: 0.01, ttfb: 79, total: 42, js: 178717, css: 13496, requests: 17, longTask: 164 },
    { route: "/accept-invite", profile: "desktop", cache: "warm", fcp: 206, lcp: 206, cls: 0.01, ttfb: 81, total: 44, js: 178717, css: 13496, requests: 17, longTask: 50 },
    { route: "/change-password", profile: "desktop", cache: "cold", fcp: 350, lcp: 350, cls: 0.01, ttfb: 104, total: 39, js: 178096, css: 13496, requests: 17, longTask: 159 },
    { route: "/change-password", profile: "desktop", cache: "warm", fcp: 258, lcp: 258, cls: 0.01, ttfb: 104, total: 40, js: 178096, css: 13496, requests: 17, longTask: 50 },
    { route: "/launch", profile: "desktop", cache: "cold", fcp: 334, lcp: 334, cls: 0.01, ttfb: 89, total: 51, js: 180292, css: 13496, requests: 16, longTask: 145 },
    { route: "/launch", profile: "desktop", cache: "warm", fcp: 246, lcp: 246, cls: 0.01, ttfb: 85, total: 50, js: 180292, css: 13496, requests: 16, longTask: 50 },
    { route: "/pay/[token]", profile: "desktop", cache: "cold", fcp: 354, lcp: 354, cls: 0.01, ttfb: 95, total: 58, js: 185178, css: 13496, requests: 14, longTask: 148 },
    { route: "/pay/[token]", profile: "desktop", cache: "warm", fcp: 234, lcp: 234, cls: 0.01, ttfb: 92, total: 57, js: 185178, css: 13496, requests: 14, longTask: 50 },
    { route: "/terms", profile: "desktop", cache: "cold", fcp: 362, lcp: 362, cls: 0, ttfb: 75, total: 38, js: 173193, css: 13496, requests: 14, longTask: 153 },
    { route: "/terms", profile: "desktop", cache: "warm", fcp: 314, lcp: 314, cls: 0, ttfb: 77, total: 40, js: 173193, css: 13496, requests: 14, longTask: 50 },
    { route: "/privacy", profile: "desktop", cache: "cold", ttfb: 59, js: 1024, css: 1024, requests: 3 },
    { route: "/privacy", profile: "desktop", cache: "warm", ttfb: 59, js: 1024, css: 1024, requests: 3 },
    { route: "/login", profile: "mobile", cache: "cold", fcp: 1562, lcp: 1721, cls: 0, ttfb: 203, total: 41, js: 178096, css: 13496, requests: 16, longTask: 516 },
    { route: "/login", profile: "mobile", cache: "warm", fcp: 1545, lcp: 1598, cls: 0, ttfb: 203, total: 44, js: 178096, css: 13496, requests: 16, longTask: 100 },
    { route: "/reset-password", profile: "mobile", cache: "cold", fcp: 1510, lcp: 1747, cls: 0, ttfb: 203, total: 42, js: 178717, css: 13496, requests: 17, longTask: 480 },
    { route: "/reset-password", profile: "mobile", cache: "warm", fcp: 1536, lcp: 1593, cls: 0, ttfb: 203, total: 42, js: 178717, css: 13496, requests: 17, longTask: 103 },
    { route: "/accept-invite", profile: "mobile", cache: "cold", fcp: 1545, lcp: 1730, cls: 0.01, ttfb: 203, total: 43, js: 178717, css: 13496, requests: 17, longTask: 519 },
    { route: "/accept-invite", profile: "mobile", cache: "warm", fcp: 1545, lcp: 1602, cls: 0.01, ttfb: 203, total: 44, js: 178717, css: 13496, requests: 17, longTask: 50 },
    { route: "/change-password", profile: "mobile", cache: "cold", fcp: 1725, lcp: 1914, cls: 0.01, ttfb: 358, total: 43, js: 178096, css: 13496, requests: 17, longTask: 559 },
    { route: "/change-password", profile: "mobile", cache: "warm", fcp: 1703, lcp: 1787, cls: 0.01, ttfb: 362, total: 41, js: 178096, css: 13496, requests: 17, longTask: 107 },
    { route: "/launch", profile: "mobile", cache: "cold", fcp: 1532, lcp: 1747, cls: 0.01, ttfb: 203, total: 50, js: 180292, css: 13496, requests: 16, longTask: 567 },
    { route: "/launch", profile: "mobile", cache: "warm", fcp: 1536, lcp: 1580, cls: 0.01, ttfb: 203, total: 51, js: 180292, css: 13496, requests: 16, longTask: 102 },
    { route: "/pay/[token]", profile: "mobile", cache: "cold", fcp: 1501, lcp: 1501, cls: 0.01, ttfb: 203, total: 61, js: 185178, css: 13496, requests: 14, longTask: 569 },
    { route: "/pay/[token]", profile: "mobile", cache: "warm", fcp: 1488, lcp: 1488, cls: 0.01, ttfb: 203, total: 60, js: 185178, css: 13496, requests: 14, longTask: 107 },
    { route: "/terms", profile: "mobile", cache: "cold", fcp: 1510, lcp: 1510, cls: 0, ttfb: 203, total: 41, js: 173193, css: 13496, requests: 14, longTask: 589 },
    { route: "/terms", profile: "mobile", cache: "warm", fcp: 1514, lcp: 1514, cls: 0, ttfb: 203, total: 41, js: 173193, css: 13496, requests: 14, longTask: 50 },
    { route: "/privacy", profile: "mobile", cache: "cold", ttfb: 204, js: 1024, css: 1024, requests: 3 },
    { route: "/privacy", profile: "mobile", cache: "warm", ttfb: 207, js: 1024, css: 1024, requests: 3 },
  ],
  // 0.203.1, the old auth shell (before #646): 2 runs on 19 Dec 2026. Re-measure after the next staging deploy. Server total is 0 where the Worker does no I/O
  // (a deployed Worker's clock only moves on I/O).
  // Slice 6 (0.212.0): the second load (warm) of /login, /reset-password and /terms comes from Cloudflare's cache in front of the Worker (`edge: "HIT"`, both
  // profiles) and desktop TTFB is at most 80 ms, the line #660 sets. Mobile TTFB keeps its line: the profile adds 150 ms of round trip. A HIT has no Server-Timing.
  staging: [
    { route: "/login", profile: "desktop", cache: "cold", fcp: 643, lcp: 643, cls: 0.011, ttfb: 190, total: 20, js: 574661, css: 109775, requests: 27 },
    { route: "/login", profile: "desktop", cache: "warm", fcp: 322, lcp: 322, cls: 0.011, ttfb: 80, total: 20, js: 574661, css: 109775, requests: 27, edge: "HIT" },
    { route: "/reset-password", profile: "desktop", cache: "cold", fcp: 502, lcp: 502, cls: 0.011, ttfb: 170, total: 20, js: 575165, css: 109775, requests: 28 },
    { route: "/reset-password", profile: "desktop", cache: "warm", fcp: 314, lcp: 314, cls: 0.011, ttfb: 80, total: 20, js: 575165, css: 109775, requests: 28, edge: "HIT" },
    { route: "/accept-invite", profile: "desktop", cache: "cold", fcp: 466, lcp: 466, cls: 0.011, ttfb: 165, total: 20, js: 575165, css: 109775, requests: 28 },
    { route: "/accept-invite", profile: "desktop", cache: "warm", fcp: 306, lcp: 306, cls: 0.011, ttfb: 105, total: 20, js: 575165, css: 109775, requests: 28 },
    { route: "/change-password", profile: "desktop", cache: "cold", fcp: 526, lcp: 526, cls: 0.011, ttfb: 231, total: 20, js: 574661, css: 109775, requests: 28 },
    { route: "/change-password", profile: "desktop", cache: "warm", fcp: 330, lcp: 330, cls: 0.011, ttfb: 163, total: 20, js: 574661, css: 109775, requests: 28 },
    { route: "/launch", profile: "desktop", cache: "cold", fcp: 691, lcp: 691, cls: 0.011, ttfb: 236, total: 104, js: 576029, css: 109775, requests: 27 },
    { route: "/launch", profile: "desktop", cache: "warm", fcp: 422, lcp: 422, cls: 0.011, ttfb: 149, total: 65, js: 576029, css: 109775, requests: 27 },
    { route: "/pay/[token]", profile: "desktop", cache: "cold", fcp: 638, lcp: 638, cls: 0.011, ttfb: 364, total: 132, js: 641255, css: 109775, requests: 31 },
    { route: "/pay/[token]", profile: "desktop", cache: "warm", fcp: 454, lcp: 454, cls: 0.011, ttfb: 279, total: 135, js: 641255, css: 109775, requests: 31 },
    { route: "/terms", profile: "desktop", cache: "cold", fcp: 474, lcp: 474, cls: 0.011, ttfb: 174, total: 20, js: 573461, css: 109775, requests: 27 },
    { route: "/terms", profile: "desktop", cache: "warm", fcp: 330, lcp: 330, cls: 0.011, ttfb: 80, total: 20, js: 573461, css: 109775, requests: 27, edge: "HIT" },
    { route: "/privacy", profile: "desktop", cache: "cold", ttfb: 167, total: 20, js: 1024, css: 1024, requests: 3 },
    { route: "/privacy", profile: "desktop", cache: "warm", ttfb: 114, total: 20, js: 1024, css: 1024, requests: 3 },
    { route: "/login", profile: "mobile", cache: "cold", fcp: 1514, lcp: 1514, cls: 0.011, ttfb: 261, total: 20, js: 574661, css: 109775, requests: 27 },
    { route: "/login", profile: "mobile", cache: "warm", fcp: 1395, lcp: 1395, cls: 0.011, ttfb: 206, total: 20, js: 574661, css: 109775, requests: 27, edge: "HIT" },
    { route: "/reset-password", profile: "mobile", cache: "cold", fcp: 1461, lcp: 1461, cls: 0.01, ttfb: 256, total: 20, js: 575165, css: 109775, requests: 28 },
    { route: "/reset-password", profile: "mobile", cache: "warm", fcp: 1391, lcp: 1391, cls: 0.01, ttfb: 206, total: 20, js: 575165, css: 109775, requests: 28, edge: "HIT" },
    { route: "/accept-invite", profile: "mobile", cache: "cold", fcp: 1483, lcp: 1483, cls: 0.011, ttfb: 260, total: 20, js: 575165, css: 109775, requests: 28 },
    { route: "/accept-invite", profile: "mobile", cache: "warm", fcp: 1400, lcp: 1400, cls: 0.011, ttfb: 205, total: 20, js: 575165, css: 109775, requests: 28 },
    { route: "/change-password", profile: "mobile", cache: "cold", fcp: 1655, lcp: 1655, cls: 0.011, ttfb: 419, total: 20, js: 574661, css: 109775, requests: 28 },
    { route: "/change-password", profile: "mobile", cache: "warm", fcp: 1571, lcp: 1571, cls: 0.011, ttfb: 364, total: 20, js: 574661, css: 109775, requests: 28 },
    { route: "/launch", profile: "mobile", cache: "cold", fcp: 1347, lcp: 1347, cls: 0.011, ttfb: 262, total: 65, js: 576029, css: 109775, requests: 27 },
    { route: "/launch", profile: "mobile", cache: "warm", fcp: 1272, lcp: 1272, cls: 0.011, ttfb: 203, total: 71, js: 576029, css: 109775, requests: 27 },
    { route: "/pay/[token]", profile: "mobile", cache: "cold", fcp: 1329, lcp: 1329, cls: 0.011, ttfb: 324, total: 135, js: 641255, css: 109775, requests: 31 },
    { route: "/pay/[token]", profile: "mobile", cache: "warm", fcp: 1285, lcp: 1285, cls: 0.011, ttfb: 322, total: 145, js: 641255, css: 109775, requests: 31 },
    { route: "/terms", profile: "mobile", cache: "cold", fcp: 1382, lcp: 1382, cls: 0.011, ttfb: 260, total: 20, js: 573461, css: 109775, requests: 27 },
    { route: "/terms", profile: "mobile", cache: "warm", fcp: 1312, lcp: 1312, cls: 0.011, ttfb: 203, total: 20, js: 573461, css: 109775, requests: 27, edge: "HIT" },
    { route: "/privacy", profile: "mobile", cache: "cold", ttfb: 265, total: 20, js: 1024, css: 1024, requests: 3 },
    { route: "/privacy", profile: "mobile", cache: "warm", ttfb: 207, total: 20, js: 1024, css: 1024, requests: 3 },
  ],
};

/**
 * Budget = measured × 1.1, but at least measured + a floor, so a value of 0 (CLS on a still page) or a few ms of TTFB still leaves room for noise. A long task is a task
 * over 50 ms, so a page with none (0) gets 50: still no long task.
 */
export const BUDGET_FLOOR: Record<Metric, number> = { fcp: 50, lcp: 50, cls: 0.01, ttfb: 50, total: 20, js: 1024, css: 1024, requests: 2, longTask: 50 };
export function budgetFrom(metric: Metric, measured: number): number {
  const value = Math.max(measured * 1.1, measured + BUDGET_FLOOR[metric]);
  // toFixed drops float noise (1000 × 1.1 is 1100.0000000000002) before rounding up.
  return metric === "cls" ? Math.ceil(Number((value * 1000).toFixed(6))) / 1000 : Math.ceil(Number(value.toFixed(6)));
}

const LABEL: Record<Metric, string> = { fcp: "FCP", lcp: "LCP", cls: "CLS", ttfb: "TTFB", total: "Server-Timing total", js: "JS gzip", css: "CSS gzip", requests: "requests", longTask: "longest task" };
const unit = (metric: Metric, value: number) =>
  metric === "cls" ? value.toFixed(3) : metric === "js" || metric === "css" ? `${(value / 1024).toFixed(1)} KB` : metric === "requests" ? String(Math.round(value)) : `${Math.round(value)} ms`;
const key = (row: { route: string; profile: string; cache: string }) => `${row.route} ${row.profile} ${row.cache}`;

/**
 * The lines over budget (empty when every value is within it; a value equal to its budget passes). A measured row with no budget line fails too, so a new route or
 * profile cannot pass unchecked; a skipped row fails, since it measured nothing.
 */
export function overBudget(rows: readonly AuthRow[], budget: readonly BudgetLine[]): string[] {
  const lines = new Map(budget.map(line => [key(line), line]));
  const problems: string[] = [];
  for (const row of rows) {
    if (row.skipped !== undefined || !row.runs.length) { problems.push(`${key(row)}: not measured (${row.skipped ?? "no runs"})`); continue; }
    const line = lines.get(key(row));
    if (!line) { problems.push(`${key(row)}: no budget line`); continue; }
    const summary = summarize(row.runs);
    for (const metric of METRICS) {
      const limit = line[metric], value = summary[metric];
      if (limit === undefined || limit === null || value === null) continue;
      if (value > limit) problems.push(`${key(row)}: ${LABEL[metric]} ${unit(metric, value)} > budget ${unit(metric, limit)}`);
    }
    if (line.edge !== undefined && row.runs.some(run => run.edge !== line.edge)) problems.push(`${key(row)}: cf-cache-status ${edgeSummary(row.runs)}, budget ${line.edge} on every run`);
  }
  return problems;
}

/** Budget lines from one or more measured runs of the whole table: the higher p75 of the runs, through `budgetFrom`. */
export function suggestBudget(measured: readonly (readonly AuthRow[])[]): BudgetLine[] {
  const lines = new Map<string, BudgetLine>();
  for (const rows of measured) for (const row of rows) {
    if (row.skipped !== undefined || !row.runs.length) continue;
    const summary = summarize(row.runs);
    const line = lines.get(key(row)) ?? { route: row.route, profile: row.profile, cache: row.cache };
    for (const metric of METRICS) {
      const value = summary[metric];
      if (value === null) continue;
      line[metric] = Math.max(line[metric] ?? 0, budgetFrom(metric, value));
    }
    // A cache status every run of every file had is kept; one miss anywhere drops it.
    const edge = row.runs.every(run => run.edge === "HIT") && (!lines.has(key(row)) || line.edge === "HIT") ? "HIT" : undefined;
    if (edge) line.edge = edge; else delete line.edge;
    lines.set(key(row), line);
  }
  return [...lines.values()];
}

/** A budget line as one line of TypeScript, for pasting into AUTH_BUDGET. */
export function budgetSource(line: BudgetLine): string {
  const values = METRICS.filter(metric => line[metric] !== undefined && line[metric] !== null).map(metric => `${metric}: ${line[metric]}`);
  return `{ route: "${line.route}", profile: "${line.profile}", cache: "${line.cache}", ${values.join(", ")}${line.edge === undefined ? "" : `, edge: "${line.edge}"`} },`;
}

/** Sum of the bytes of the files whose name ends with one of `extensions`, each file once (a chunk shared by a layout and a page loads once). */
export function byteSum(files: readonly string[], sizeOf: (file: string) => number, extensions: readonly string[]): number {
  return [...new Set(files)].filter(file => extensions.some(extension => file.split("?")[0].endsWith(extension))).reduce((sum, file) => sum + sizeOf(file), 0);
}

const ms = (value: number | null) => value === null ? "–" : `${Math.round(value)}`;
/** The runs' `cf-cache-status` values with their counts (`HIT`, `MISS 1, HIT 4`); `–` when no run had the header. */
export function edgeSummary(runs: readonly AuthRun[]): string {
  const counts = new Map<string, number>();
  for (const run of runs) if (run.edge) counts.set(run.edge, (counts.get(run.edge) ?? 0) + 1);
  if (!counts.size) return "–";
  return counts.size === 1 && [...counts.values()][0] === runs.length ? [...counts.keys()][0] : [...counts].map(([status, count]) => `${status} ${count}`).join(", ");
}
const kb = (value: number | null) => value === null ? "–" : (value / 1024).toFixed(1);

/** The result table in Markdown (p75 per column). A route that ended on another URL is marked, since it measured that page. */
export function markdownTable(rows: readonly AuthRow[], heading: string, baseUrl: string): string {
  const lines = [heading, "", "| Route | Profile | Cache | Runs | FCP ms | LCP ms | CLS | TTFB ms | Server total ms | JS gzip KB | CSS gzip KB | Requests | Longest task ms | Google Fonts | Edge cache |", "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|"];
  for (const row of rows) {
    if (row.skipped !== undefined) { lines.push(`| \`${row.route}\` | ${row.profile} | ${row.cache} | 0 | skipped: ${row.skipped.split("\n")[0].replace(/\|/g, "\\|")} | | | | | | | | | | |`); continue; }
    const s = summarize(row.runs);
    const moved = [...new Set(row.runs.map(run => shortUrl(run.finalUrl, baseUrl)).filter(path => path !== AUTH_PATHS[row.route]))];
    const label = `\`${row.route}\`${moved.length ? ` (→ ${moved.map(path => `\`${path}\``).join(", ")})` : ""}`;
    lines.push(`| ${label} | ${row.profile} | ${row.cache} | ${row.runs.length} | ${ms(s.fcp)} | ${ms(s.lcp)} | ${s.cls === null ? "–" : s.cls.toFixed(3)} | ${ms(s.ttfb)} | ${ms(s.total)} | ${kb(s.js)} | ${kb(s.css)} | ${s.requests ?? "–"} | ${ms(s.longTask)} | ${s.googleFonts ? "yes" : "no"} | ${edgeSummary(row.runs)} |`);
  }
  return lines.join("\n");
}

/** A `Server-Timing` header (`total;dur=12.5, gate;desc="x";dur=3`) as entries; an entry without a duration is left out. */
export function parseServerTiming(header: string): { name: string; duration: number }[] {
  return header.split(",").map(part => {
    const [name, ...params] = part.trim().split(";");
    const dur = params.map(param => param.trim()).find(param => param.startsWith("dur="));
    return { name: name.trim(), duration: dur ? Number(dur.slice(4)) : NaN };
  }).filter(entry => entry.name && Number.isFinite(entry.duration));
}

/** The path and query of a URL on the portal; another origin keeps its origin. */
export function shortUrl(url: string, baseUrl: string): string {
  const parsed = new URL(url);
  return parsed.origin === new URL(baseUrl).origin ? `${parsed.pathname}${parsed.search}` : `${parsed.origin}${parsed.pathname}`;
}
