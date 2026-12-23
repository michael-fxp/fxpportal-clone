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
 * `colo` is the Cloudflare data center that answered the first hop (the end of its `cf-ray`); null with no header. A far colo explains a slow TTFB.
 */
export type AuthRun = {
  fcp: number | null; lcp: number | null; cls: number | null; ttfb: number; total: number | null;
  js: number; css: number; requests: number; googleFonts: boolean; status: number; finalUrl: string; longTask: number | null; edge?: string | null; colo?: string | null;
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
 * `edge`: the `cf-cache-status` at least 3 in 4 runs must have (slice 6: HIT on the second load of a page Cloudflare's cache keeps), see `edgeHeld`.
 */
export type BudgetLine = { route: AuthRoute; profile: ProfileName; cache: Cache; edge?: string } & Partial<Record<Metric, number | null>>;

/**
 * The budget, per target, so one table serves a local preview of the built Worker (`scripts/preview-no-key.sh`) and staging. Slice 1 sets each line from a measured p75 with `budgetFrom` (+10%, with a floor);
 * each later slice of #660 lowers its own lines. Regenerate a target with `pnpm perf:auth --suggest-budget <run.json>[,<run.json>]` (the upper median of the files' p75 counts).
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
  // #660 slices 1-7 (live since 0.212.0): 5 runs of 5 on 23 Dec 2026 from the Philippines, every load answered by HKG (`Colo of each load`), through
  // `--suggest-budget` (the upper median of the 5 runs' p75, +10%, with a floor). Runs 1-3 (0.222.4) had about a 66 ms round trip; runs 4-5 had 170 ms with packet
  // loss, and staging moved to 0.223.1 between them. The network sets the times, not the portal: `/privacy`, a 308 worker.ts answers with no I/O, takes 247-291 ms
  // cold on a good run (DNS, TCP, TLS and the request, a round trip each) and up to 926 ms on a bad one; warm it is 81-109 ms, the same as the pages Cloudflare's cache
  // answers (85-115 ms). So the 80 ms warm TTFB #660 sets for a nearby colo cannot show from here, and a run on a bad network can still cross a time line (run it
  // again). The lines that catch a portal regression do not depend on the network: js, css, requests, longTask, Server-Timing `total`, CLS and `edge: "HIT"` on the warm
  // lines (slice 6), so on staging `--budget` fails on those only and prints FCP, LCP and TTFB overruns as warnings (NETWORK_METRICS). Mobile warm TTFB is 201 ms on
  // every page but `/change-password` (a 307 to /login, 364 ms) and `/pay` (217 ms): the profile's 150 ms round trip plus the floor. CLS is set to 0.001 by hand on every line (`budgetFrom`
  // would give 0.01): #660's "0.000" to 3 places. The 390px footer shift (0.048-0.059) is fixed in auth.css; until that reaches staging, mobile CLS lines can fail.
  staging: [
    { route: "/login", profile: "desktop", cache: "cold", fcp: 612, lcp: 665, cls: 0.001, ttfb: 352, js: 173716, css: 13491, requests: 15, longTask: 50 },
    { route: "/login", profile: "desktop", cache: "warm", fcp: 442, lcp: 530, cls: 0.001, ttfb: 157, js: 173716, css: 13491, requests: 15, longTask: 50, edge: "HIT" },
    { route: "/reset-password", profile: "desktop", cache: "cold", fcp: 590, lcp: 841, cls: 0.001, ttfb: 346, js: 174343, css: 13491, requests: 16, longTask: 50 },
    { route: "/reset-password", profile: "desktop", cache: "warm", fcp: 318, lcp: 350, cls: 0.001, ttfb: 162, js: 174343, css: 13491, requests: 16, longTask: 50, edge: "HIT" },
    { route: "/accept-invite", profile: "desktop", cache: "cold", fcp: 872, lcp: 872, cls: 0.001, ttfb: 374, total: 20, js: 174343, css: 13491, requests: 16, longTask: 50 },
    { route: "/accept-invite", profile: "desktop", cache: "warm", fcp: 330, lcp: 358, cls: 0.001, ttfb: 182, total: 20, js: 174343, css: 13491, requests: 16, longTask: 50 },
    { route: "/change-password", profile: "desktop", cache: "cold", fcp: 876, lcp: 876, cls: 0.001, ttfb: 452, total: 20, js: 173716, css: 13491, requests: 16, longTask: 50 },
    { route: "/change-password", profile: "desktop", cache: "warm", fcp: 510, lcp: 594, cls: 0.001, ttfb: 253, js: 173716, css: 13491, requests: 16, longTask: 50 },
    { route: "/launch", profile: "desktop", cache: "cold", fcp: 718, lcp: 788, cls: 0.001, ttfb: 448, total: 20, js: 175916, css: 13491, requests: 15, longTask: 50 },
    { route: "/launch", profile: "desktop", cache: "warm", fcp: 482, lcp: 550, cls: 0.001, ttfb: 199, total: 20, js: 175916, css: 13491, requests: 15, longTask: 50 },
    { route: "/pay/[token]", profile: "desktop", cache: "cold", fcp: 678, lcp: 678, cls: 0.001, ttfb: 396, total: 65, js: 181350, css: 13491, requests: 14, longTask: 50 },
    { route: "/pay/[token]", profile: "desktop", cache: "warm", fcp: 478, lcp: 478, cls: 0.001, ttfb: 212, total: 64, js: 181350, css: 13491, requests: 14, longTask: 50 },
    { route: "/terms", profile: "desktop", cache: "cold", fcp: 581, lcp: 581, cls: 0.001, ttfb: 337, js: 168968, css: 13491, requests: 14, longTask: 50 },
    { route: "/terms", profile: "desktop", cache: "warm", fcp: 506, lcp: 506, cls: 0.001, ttfb: 165, js: 168968, css: 13491, requests: 14, longTask: 50, edge: "HIT" },
    { route: "/privacy", profile: "desktop", cache: "cold", ttfb: 341, js: 1024, css: 1024, requests: 3 },
    { route: "/privacy", profile: "desktop", cache: "warm", ttfb: 159, js: 1024, css: 1024, requests: 3 },
    { route: "/login", profile: "mobile", cache: "cold", fcp: 1043, lcp: 1659, cls: 0.001, ttfb: 380, js: 173716, css: 13491, requests: 15, longTask: 126 },
    { route: "/login", profile: "mobile", cache: "warm", fcp: 810, lcp: 1400, cls: 0.001, ttfb: 201, js: 173716, css: 13491, requests: 15, longTask: 50, edge: "HIT" },
    { route: "/reset-password", profile: "mobile", cache: "cold", fcp: 1078, lcp: 1554, cls: 0.001, ttfb: 378, js: 174343, css: 13491, requests: 16, longTask: 124 },
    { route: "/reset-password", profile: "mobile", cache: "warm", fcp: 814, lcp: 1391, cls: 0.001, ttfb: 201, js: 174343, css: 13491, requests: 16, longTask: 50, edge: "HIT" },
    { route: "/accept-invite", profile: "mobile", cache: "cold", fcp: 1034, lcp: 1580, cls: 0.001, ttfb: 373, total: 20, js: 174343, css: 13491, requests: 16, longTask: 121 },
    { route: "/accept-invite", profile: "mobile", cache: "warm", fcp: 819, lcp: 1395, cls: 0.001, ttfb: 201, total: 20, js: 174343, css: 13491, requests: 16, longTask: 50 },
    { route: "/change-password", profile: "mobile", cache: "cold", fcp: 1166, lcp: 1774, cls: 0.001, ttfb: 532, total: 20, js: 173716, css: 13491, requests: 16, longTask: 114 },
    { route: "/change-password", profile: "mobile", cache: "warm", fcp: 986, lcp: 1558, cls: 0.001, ttfb: 364, js: 173716, css: 13491, requests: 16, longTask: 50 },
    { route: "/launch", profile: "mobile", cache: "cold", fcp: 1021, lcp: 1536, cls: 0.001, ttfb: 381, total: 20, js: 175916, css: 13491, requests: 15, longTask: 115 },
    { route: "/launch", profile: "mobile", cache: "warm", fcp: 806, lcp: 1395, cls: 0.001, ttfb: 201, total: 20, js: 175916, css: 13491, requests: 15, longTask: 50 },
    { route: "/pay/[token]", profile: "mobile", cache: "cold", fcp: 854, lcp: 854, cls: 0.001, ttfb: 424, total: 66, js: 181350, css: 13491, requests: 14, longTask: 115 },
    { route: "/pay/[token]", profile: "mobile", cache: "warm", fcp: 638, lcp: 638, cls: 0.001, ttfb: 217, total: 66, js: 181350, css: 13491, requests: 14, longTask: 50 },
    { route: "/terms", profile: "mobile", cache: "cold", fcp: 973, lcp: 973, cls: 0.001, ttfb: 374, js: 168968, css: 13491, requests: 14, longTask: 116 },
    { route: "/terms", profile: "mobile", cache: "warm", fcp: 744, lcp: 744, cls: 0.001, ttfb: 201, js: 168968, css: 13491, requests: 14, longTask: 50, edge: "HIT" },
    { route: "/privacy", profile: "mobile", cache: "cold", ttfb: 388, js: 1024, css: 1024, requests: 3 },
    { route: "/privacy", profile: "mobile", cache: "warm", ttfb: 212, js: 1024, css: 1024, requests: 3 },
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
    if (line.edge !== undefined && !edgeHeld(row.runs, line.edge)) problems.push(`${key(row)}: cf-cache-status ${edgeSummary(row.runs)}, budget ${line.edge} on at least ${edgeNeeded(row.runs.length)} of ${row.runs.length} runs`);
  }
  return problems;
}

/**
 * Whether `status` was the `cf-cache-status` of at least 3 in 4 runs (4 of 5), the p75 the other metrics use. A colo has several caches that fill on their own, so
 * a warm load now and then lands on one that has not seen the page yet (1 MISS in 90 warm loads on staging, 23 Dec 2026); a cache that stopped working misses every run.
 */
export function edgeHeld(runs: readonly AuthRun[], status: string): boolean {
  return runs.filter(run => run.edge === status).length >= edgeNeeded(runs.length);
}
/** The runs `edgeHeld` needs: every run up to 3, then 3 of 4, 4 of 5, 8 of 10. */
export const edgeNeeded = (runs: number) => Math.ceil(runs * 0.75);

/**
 * Budget lines from one or more measured runs of the whole table: per metric the upper median of the files' p75 (the higher of 2, the middle of 3, the 3rd of 5),
 * through `budgetFrom`. One run on a bad network (a 926 ms TTFB for /privacy, which does no I/O, 23 Dec 2026) then sets no line. A metric only half the files or
 * fewer measured (Server-Timing `total`, which a cache HIT has none of) gets a line when at least half of them have it; a warm row keeps `edge: "HIT"` on the same
 * upper-median rule (HIT held in at least half the files). A cold load is a HIT only when an earlier visitor filled the cache, so it gets no `edge`.
 */
export function suggestBudget(measured: readonly (readonly AuthRow[])[]): BudgetLine[] {
  const seen = new Map<string, { line: BudgetLine; files: number; hits: number; values: Partial<Record<Metric, number[]>> }>();
  for (const rows of measured) for (const row of rows) {
    if (row.skipped !== undefined || !row.runs.length) continue;
    const entry = seen.get(key(row)) ?? { line: { route: row.route, profile: row.profile, cache: row.cache }, files: 0, hits: 0, values: {} };
    const summary = summarize(row.runs);
    for (const metric of METRICS) if (summary[metric] !== null) (entry.values[metric] ??= []).push(summary[metric]!);
    entry.files++;
    if (row.cache === "warm" && edgeHeld(row.runs, "HIT")) entry.hits++;
    seen.set(key(row), entry);
  }
  return [...seen.values()].map(({ line, files, hits, values }) => {
    const half = Math.ceil(files / 2);
    for (const [metric, list] of Object.entries(values) as [Metric, number[]][]) {
      if (list.length < half) continue;
      const sorted = [...list].sort((a, b) => a - b);
      line[metric] = budgetFrom(metric, sorted[Math.floor(sorted.length / 2)]);
    }
    if (files && hits >= half) line.edge = "HIT";
    return line;
  });
}

/**
 * The metrics the measuring machine's network sets on staging (see AUTH_BUDGET.staging): from the Philippines a whole run can move them, so an overrun there is a
 * warning. Every other metric (bytes, requests, longest task, Server-Timing, CLS, `edge`) is the gate. The longest task depends on the measuring machine's CPU, not
 * the network: measure on an idle machine.
 */
export const NETWORK_METRICS = ["fcp", "lcp", "ttfb"] as const satisfies readonly Metric[];
/** `budget` in two: `gate`, each line without `metrics`, and `advisory`, each line with only `metrics` (no `edge`). */
export function splitBudget(budget: readonly BudgetLine[], metrics: readonly Metric[] = NETWORK_METRICS): { gate: BudgetLine[]; advisory: BudgetLine[] } {
  const gate = budget.map(line => Object.fromEntries(Object.entries(line).filter(([name]) => !(metrics as readonly string[]).includes(name))) as BudgetLine);
  const advisory = budget.map(({ route, profile, cache, ...rest }) => ({ route, profile, cache, ...Object.fromEntries(metrics.filter(metric => rest[metric] !== undefined).map(metric => [metric, rest[metric]])) }));
  return { gate, advisory };
}

/** The advisory overruns, as warnings: measured rows that have an advisory line only, so a row with no line (or a local run, with no advisory lines) warns nothing. */
export function advisoryOverruns(rows: readonly AuthRow[], advisory: readonly BudgetLine[]): string[] {
  const lines = new Set(advisory.map(key));
  return overBudget(rows.filter(row => row.skipped === undefined && row.runs.length && lines.has(key(row))), advisory);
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
/** The colo in a `cf-ray` header (`a6e39834bfd9f08f-HKG` → `HKG`); null without one. */
export function coloOf(cfRay: string | undefined): string | null {
  const colo = cfRay?.split("-").pop()?.trim();
  return cfRay?.includes("-") && colo ? colo : null;
}

/** Every load's colo with its count over the whole table, most first (`HKG 318, LAX 2`); `–` when no load had one (a local build). */
export function coloSummary(rows: readonly AuthRow[]): string {
  const counts = new Map<string, number>();
  for (const run of rows.flatMap(row => row.runs)) if (run.colo) counts.set(run.colo, (counts.get(run.colo) ?? 0) + 1);
  return counts.size ? [...counts].sort((a, b) => b[1] - a[1]).map(([colo, count]) => `${colo} ${count}`).join(", ") : "–";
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
