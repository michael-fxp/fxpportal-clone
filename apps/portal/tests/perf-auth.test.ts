import assert from "node:assert/strict";
import test from "node:test";
import { advisoryOverruns, AUTH_BUDGET, AUTH_PATHS, AUTH_ROUTES, budgetFrom, budgetSource, byteSum, coloOf, coloSummary, edgeSummary, markdownTable, overBudget, parseServerTiming, PROFILES, splitBudget, suggestBudget, summarize } from "../scripts/lib/perf-auth";
import type { AuthRow, AuthRun, BudgetLine } from "../scripts/lib/perf-auth";

// Issue #660, slice 1: the pure parts of `pnpm perf:auth`.

const run = (over: Partial<AuthRun> = {}): AuthRun => ({
  fcp: 400, lcp: 600, cls: 0, ttfb: 100, total: 30, js: 150_000, css: 40_000, requests: 20, googleFonts: false, status: 200, finalUrl: "http://localhost:8787/login", longTask: 0, ...over,
});
const row = (runs: AuthRun[], over: Partial<AuthRow> = {}): AuthRow => ({ route: "/login", profile: "desktop", cache: "cold", runs, ...over });
const line = (over: Partial<BudgetLine> = {}): BudgetLine => ({ route: "/login", profile: "desktop", cache: "cold", fcp: 500, lcp: 700, cls: 0.01, ttfb: 150, total: 50, js: 160_000, css: 45_000, requests: 22, ...over });

test("the 8 signed-out routes, with an invalid token on /pay and /accept-invite, and the 2 profiles of the issue", () => {
  assert.deepEqual(AUTH_ROUTES.map(route => AUTH_PATHS[route]), ["/login", "/reset-password", "/accept-invite?token=x", "/change-password", "/launch", "/pay/perf-auth-invalid-token", "/terms", "/privacy"]);
  assert.deepEqual(PROFILES.desktop, { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, network: null, cpu: 1 });
  assert.deepEqual(PROFILES.mobile.viewport, { width: 390, height: 844 });
  assert.deepEqual(PROFILES.mobile.network, { latency: 150, downloadThroughput: 200_000, uploadThroughput: 93_750 }, "1.6 Mbps down, 150 ms RTT");
  assert.equal(PROFILES.mobile.cpu, 4);
});

test("summarize: p75 per metric (the 4th lowest of 5), nulls left out, Google Fonts when any run asked for them", () => {
  const summary = summarize([run({ fcp: 500 }), run({ fcp: 100, googleFonts: true }), run({ fcp: 400 }), run({ fcp: 200 }), run({ fcp: 300, lcp: null })]);
  assert.equal(summary.fcp, 400);
  assert.equal(summary.lcp, 600);
  assert.equal(summary.googleFonts, true);
  assert.equal(summarize([run({ lcp: null, cls: null })]).lcp, null);
});

test("overBudget: under and at budget pass, over fails with the metric and both values", () => {
  assert.deepEqual(overBudget([row([run()])], [line()]), []);
  assert.deepEqual(overBudget([row([run({ fcp: 500, cls: 0.01, js: 160_000 })])], [line()]), [], "a value equal to its budget passes");
  assert.deepEqual(overBudget([row([run({ fcp: 501, cls: 0.011, js: 160_001, requests: 23 })])], [line()]), [
    "/login desktop cold: FCP 501 ms > budget 500 ms",
    "/login desktop cold: CLS 0.011 > budget 0.010",
    "/login desktop cold: JS gzip 156.3 KB > budget 156.3 KB",
    "/login desktop cold: requests 23 > budget 22",
  ]);
});

test("overBudget: a metric with no limit or no value is not checked; a row with no line, or not measured, fails", () => {
  assert.deepEqual(overBudget([row([run({ lcp: 9_999, fcp: null })])], [line({ lcp: null, fcp: undefined })]), []);
  assert.deepEqual(overBudget([row([run()], { cache: "warm" })], [line()]), ["/login desktop warm: no budget line"]);
  assert.deepEqual(overBudget([row([], { skipped: "net::ERR_CONNECTION_REFUSED" })], [line()]), ["/login desktop cold: not measured (net::ERR_CONNECTION_REFUSED)"]);
});

test("overBudget per target: the same run passes the slower staging table and fails the local one", () => {
  const measured = [row([run({ ttfb: 300 })])];
  assert.deepEqual(overBudget(measured, [line({ ttfb: 400 })]), []);
  assert.deepEqual(overBudget(measured, [line({ ttfb: 150 })]), ["/login desktop cold: TTFB 300 ms > budget 150 ms"]);
});

test("budgetFrom: +10%, at least the floor; CLS 0 gets 0.01", () => {
  assert.equal(budgetFrom("fcp", 1000), 1100);
  assert.equal(budgetFrom("ttfb", 8), 58, "a few ms of TTFB get the 50 ms floor");
  assert.equal(budgetFrom("cls", 0), 0.01);
  assert.equal(budgetFrom("cls", 0.2), 0.22);
  assert.equal(budgetFrom("js", 150_000), 165_000);
  assert.equal(budgetFrom("requests", 10), 12);
});

test("suggestBudget: the higher p75 of 2 runs, through budgetFrom; skipped rows give no line", () => {
  const first = [row([run({ fcp: 1000 })]), row([], { route: "/terms", skipped: "x" })], second = [row([run({ fcp: 1200, lcp: null })])];
  const [suggested, ...rest] = suggestBudget([first, second]);
  assert.equal(rest.length, 0);
  assert.equal(suggested.fcp, 1320);
  assert.equal(suggested.lcp, 660, "the run with no LCP does not lower it");
  assert.equal(budgetSource(suggested), `{ route: "/login", profile: "desktop", cache: "cold", fcp: 1320, lcp: 660, cls: 0.01, ttfb: 150, total: 50, js: 165000, css: 44000, requests: 22, longTask: 50 },`);
  assert.deepEqual(overBudget(first.slice(0, 1), suggestBudget([first])), [], "a run passes the budget suggested from it");
});

test("suggestBudget: the upper median of the files' p75, so one run on a bad network sets no line", () => {
  const files = [400, 3000, 420, 410, 2500].map(ttfb => [row([run({ ttfb })])]);
  assert.equal(suggestBudget(files)[0].ttfb, budgetFrom("ttfb", 420), "the 3rd of 5");
  assert.equal(suggestBudget(files.slice(0, 3))[0].ttfb, budgetFrom("ttfb", 420), "the middle of 3");
  assert.equal(suggestBudget(files.slice(0, 2))[0].ttfb, budgetFrom("ttfb", 3000), "the higher of 2");
  const total = (value: number | null) => [row([run({ total: value })])];
  assert.equal(suggestBudget([total(30), total(null), total(null)])[0].total, undefined, "a metric 1 file of 3 measured gets no line");
  assert.equal(suggestBudget([total(30), total(40), total(null)])[0].total, budgetFrom("total", 40), "2 of 3 do");
});

test("splitBudget: the gate keeps every metric but FCP, LCP and TTFB (and edge); the advisory lines keep only those 3", () => {
  const { gate, advisory } = splitBudget([line({ cache: "warm", edge: "HIT" })]);
  assert.deepEqual(gate, [{ route: "/login", profile: "desktop", cache: "warm", cls: 0.01, total: 50, js: 160_000, css: 45_000, requests: 22, edge: "HIT" }]);
  assert.deepEqual(advisory, [{ route: "/login", profile: "desktop", cache: "warm", fcp: 500, lcp: 700, ttfb: 150 }]);
  const slow = [row([run({ fcp: 900, ttfb: 400, edge: "HIT" })], { cache: "warm" })];
  assert.deepEqual(overBudget(slow, gate), [], "a slow network does not fail the gate");
  assert.deepEqual(overBudget(slow, advisory), ["/login desktop warm: FCP 900 ms > budget 500 ms", "/login desktop warm: TTFB 400 ms > budget 150 ms"]);
  assert.deepEqual(overBudget([row([run({ js: 200_000, edge: "MISS" })], { cache: "warm" })], gate), ["/login desktop warm: JS gzip 195.3 KB > budget 156.3 KB", "/login desktop warm: cf-cache-status MISS, budget HIT on at least 1 of 1 runs"]);
});

test("advisoryOverruns: warns only for measured rows with an advisory line, so a local run (no advisory lines) or a row with no line warns nothing", () => {
  const { advisory } = splitBudget([line({ cache: "warm" })]);
  const slow = row([run({ fcp: 900 })], { cache: "warm" });
  assert.deepEqual(advisoryOverruns([slow], advisory), ["/login desktop warm: FCP 900 ms > budget 500 ms"]);
  assert.deepEqual(advisoryOverruns([slow], []), [], "local: no false 'no budget line' warnings");
  assert.deepEqual(advisoryOverruns([slow, row([run({ fcp: 900 })], { route: "/terms", cache: "warm" })], advisory), ["/login desktop warm: FCP 900 ms > budget 500 ms"]);
  assert.deepEqual(advisoryOverruns([row([], { cache: "warm" }), row([run()], { cache: "warm", skipped: "x" })], advisory), [], "unmeasured rows are the gate's to report");
});

/* Issue #660 (slice 6): the first hop's cf-cache-status, and staging's warm lines for the 3 pages Cloudflare's cache keeps. */
test("coloOf: the Cloudflare data center at the end of cf-ray; null without the header or a colo", () => {
  assert.equal(coloOf("a6e39834bfd9f08f-HKG"), "HKG");
  assert.equal(coloOf(undefined), null);
  assert.equal(coloOf("a6e39834bfd9f08f"), null);
  assert.equal(coloOf("a6e39834bfd9f08f-"), null);
});

test("coloSummary: every load's colo over the whole table with its count, most first; – on a local build", () => {
  assert.equal(coloSummary([row([run({ colo: "HKG" }), run({ colo: "LAX" })]), row([run({ colo: "HKG" })], { cache: "warm" })]), "HKG 2, LAX 1");
  assert.equal(coloSummary([row([run(), run({ colo: null })])]), "–");
  assert.equal(coloSummary([row([], { skipped: "timeout" })]), "–");
});

test("edgeSummary: one status on every run, else each status with its count; none without the header", () => {
  assert.equal(edgeSummary([run({ edge: "HIT" }), run({ edge: "HIT" })]), "HIT");
  assert.equal(edgeSummary([run({ edge: "MISS" }), run({ edge: "HIT" }), run({ edge: "HIT" })]), "MISS 1, HIT 2");
  assert.equal(edgeSummary([run({ edge: "HIT" }), run()]), "HIT 1", "a run without the header is not a HIT");
  assert.equal(edgeSummary([run(), run({ edge: null })]), "–");
});

test("overBudget: a line with `edge` fails unless 3 in 4 runs had that cf-cache-status", () => {
  const warm = (runs: AuthRun[]) => [row(runs, { cache: "warm" })];
  assert.deepEqual(overBudget(warm([run({ edge: "HIT" }), run({ edge: "HIT" })]), [line({ cache: "warm", edge: "HIT" })]), []);
  assert.deepEqual(overBudget(warm([run({ edge: "HIT" }), run({ edge: "MISS" })]), [line({ cache: "warm", edge: "HIT" })]), ["/login desktop warm: cf-cache-status HIT 1, MISS 1, budget HIT on at least 2 of 2 runs"]);
  assert.deepEqual(overBudget(warm([run()]), [line({ cache: "warm", edge: "HIT" })]), ["/login desktop warm: cf-cache-status –, budget HIT on at least 1 of 1 runs"]);
  assert.deepEqual(overBudget(warm([run({ edge: "MISS" })]), [line({ cache: "warm" })]), [], "no `edge`, not checked");
  const runs = (length: number, misses: number) => warm(Array.from({ length }, (_, at) => run({ edge: at < misses ? "MISS" : "HIT" })));
  const hit = [line({ cache: "warm", edge: "HIT" })];
  assert.deepEqual(overBudget(runs(5, 1), hit), [], "1 miss in 5 is a cache of the colo that has not seen the page yet");
  assert.deepEqual(overBudget(runs(5, 2), hit), ["/login desktop warm: cf-cache-status MISS 2, HIT 3, budget HIT on at least 4 of 5 runs"]);
  assert.deepEqual(overBudget(runs(4, 1), hit), [], "3 of 4");
  assert.deepEqual(overBudget(runs(3, 1), hit), ["/login desktop warm: cf-cache-status MISS 1, HIT 2, budget HIT on at least 3 of 3 runs"], "up to 3 runs, every run");
});

test("suggestBudget keeps `edge: \"HIT\"` on a warm row when at least half the files held it (3 in 4 runs), and budgetSource prints it", () => {
  const warm = (edges: string[]) => [row(edges.map(edge => run({ edge })), { cache: "warm" })];
  const hit = warm(["HIT", "HIT"]), miss = warm(["HIT", "MISS"]);
  assert.equal(suggestBudget([hit])[0].edge, "HIT");
  assert.match(budgetSource(suggestBudget([hit])[0]), /longTask: 50, edge: "HIT" \},$/);
  assert.equal(suggestBudget([hit, miss])[0].edge, "HIT", "the higher of 2, as for the metrics");
  assert.equal(suggestBudget([miss, hit, miss])[0].edge, undefined, "1 file of 3");
  assert.equal(suggestBudget([miss, hit, hit])[0].edge, "HIT", "one file on a bad network does not drop it");
  assert.equal(suggestBudget([miss])[0].edge, undefined);
  assert.equal(suggestBudget([[row([run()], { cache: "warm" })]])[0].edge, undefined);
  assert.equal(suggestBudget([warm(["MISS", "HIT", "HIT", "HIT", "HIT"])])[0].edge, "HIT");
  assert.equal(suggestBudget([[row([run({ edge: "HIT" }), run({ edge: "HIT" })])]])[0].edge, undefined, "a cold load is a HIT only after an earlier visitor");
});

// The 80 ms warm TTFB of #660 is for a nearby colo; from the measuring machine one round trip to HKG is about 66 ms, so the HIT is what the staging lines hold (perf-auth.ts).
test("staging: the warm load of /login, /reset-password and /terms must be a HIT; every staging line holds CLS to 0.001 (0.000 to 3 places)", () => {
  for (const route of ["/login", "/reset-password", "/terms"] as const) for (const profile of ["desktop", "mobile"] as const) {
    const warm = AUTH_BUDGET.staging.find(entry => entry.route === route && entry.profile === profile && entry.cache === "warm");
    assert.equal(warm?.edge, "HIT", `${route} ${profile}`);
  }
  for (const entry of AUTH_BUDGET.staging) if (entry.route !== "/privacy") assert.ok((entry.cls ?? Infinity) <= 0.001, `${entry.route} ${entry.profile} ${entry.cache}: ${entry.cls}`);
  for (const entry of [...AUTH_BUDGET.staging, ...AUTH_BUDGET.local]) if (entry.edge) assert.ok(entry.cache === "warm" && ["/login", "/reset-password", "/terms"].includes(entry.route), `${entry.route} ${entry.profile} ${entry.cache}`);
  assert.ok(AUTH_BUDGET.local.every(entry => entry.edge === undefined), "a local build has no Cloudflare cache in front of it");
});

test("byteSum: the files with the extension, each counted once", () => {
  const sizes: Record<string, number> = { "static/chunks/a.js": 100, "static/chunks/b.js": 50, "static/css/c.css": 30, "static/chunks/a.js.map": 999 };
  assert.equal(byteSum(["static/chunks/a.js", "static/chunks/b.js", "static/chunks/a.js", "static/css/c.css", "static/chunks/a.js.map"], file => sizes[file], [".js"]), 150);
  assert.equal(byteSum(["static/css/c.css"], file => sizes[file], [".css"]), 30);
});

test("markdownTable: p75 per column, the route's final URL when it moved, skipped rows", () => {
  const table = markdownTable([
    row([run(), run({ finalUrl: "http://localhost:8787/login" })]),
    row([run({ fcp: null, lcp: null, cls: null, finalUrl: "https://futxperform.com/privacy-policy" })], { route: "/privacy" }),
    row([], { route: "/terms", profile: "mobile", skipped: "timeout" }),
  ], "### local", "http://localhost:8787").split("\n");
  assert.equal(table[4], "| `/login` | desktop | cold | 2 | 400 | 600 | 0.000 | 100 | 30 | 146.5 | 39.1 | 20 | 0 | no | – |");
  assert.match(table[5], /^\| `\/privacy` \(→ `https:\/\/futxperform\.com\/privacy-policy`\) \| desktop \| cold \| 1 \| – \| – \| – \|/);
  assert.equal(table[6], "| `/terms` | mobile | cold | 0 | skipped: timeout | | | | | | | | | | |");
  assert.match(markdownTable([row([run({ edge: "HIT" }), run({ edge: "HIT" })])], "### staging", "http://localhost:8787").split("\n")[4], /\| no \| HIT \|$/);
});

test("AUTH_BUDGET: one line per route, profile and cache for local and staging, each with every metric the route measures", () => {
  for (const target of ["local", "staging"] as const) {
    const keys = AUTH_BUDGET[target].map(entry => `${entry.route} ${entry.profile} ${entry.cache}`);
    assert.equal(new Set(keys).size, keys.length, `${target}: no duplicate lines`);
    assert.equal(keys.length, AUTH_ROUTES.length * 2 * 2, `${target}: 8 routes × 2 profiles × cold and warm`);
    for (const entry of AUTH_BUDGET[target]) for (const metric of ["ttfb", "js", "css", "requests"] as const) assert.ok(typeof entry[metric] === "number", `${target} ${entry.route} ${metric}`);
  }
});

test("parseServerTiming: names and durations; entries without a duration are left out", () => {
  assert.deepEqual(parseServerTiming("total;dur=0"), [{ name: "total", duration: 0 }]);
  assert.deepEqual(parseServerTiming('gate;desc="session";dur=3.5, total;dur=26, cfCacheStatus;desc="HIT"'), [{ name: "gate", duration: 3.5 }, { name: "total", duration: 26 }]);
  assert.deepEqual(parseServerTiming(""), []);
});

test("longest task (#660 slice 5): a page with no task over 50 ms gets a budget of 50, and a long task over it fails", () => {
  assert.equal(budgetFrom("longTask", 0), 50);
  assert.equal(summarize([run({ longTask: 0 }), run({ longTask: 120 }), run({ longTask: 0 }), run({ longTask: 0 })]).longTask, 0, "p75 of 4 runs is the 3rd lowest");
  assert.deepEqual(overBudget([row([run({ longTask: 50 })])], [line({ longTask: 50 })]), []);
  assert.deepEqual(overBudget([row([run({ longTask: 74 })])], [line({ longTask: 50 })]), ["/login desktop cold: longest task 74 ms > budget 50 ms"]);
});
