#!/usr/bin/env node
// Controls for lib.mjs: each check must fail on the state it exists to catch. Run after changing a check: node selftest.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { DAY, ROUTES, checks, isReadOnlySql, p75, parseArgs, perfTable, routeStats, usageError, verdict, windowOf } from "./lib.mjs";

const NOW = Date.parse("2026-12-23T00:00:00Z");
const COLUMNS = ["id", "route", "metric", "value", "recorded_at"];
const fast = route => [1, 2, 3, 4, 5].flatMap(index => [{ route, metric: "FCP", value: 600 + index }, { route, metric: "CLS", value: 0.01 }]);
const complete = windowOf({ now: NOW, oldest: "2026-12-15T09:18:03.809Z" });
const base = { target: "production", columns: COLUMNS, recent: 100, window: complete, stats: routeStats(ROUTES.flatMap(fast)), minSamples: 5, anonymousTiming: "total;dur=0", perf: [] };
const run = (overrides = {}) => ({ fcp: 500, lcp: 500, cls: 0, ttfb: 200, gate: 10, total: 50, finalPath: "/players", ...overrides });
const perfFile = rows => ({ target: "production", baseUrl: "https://portal.futxperform.com", at: "2026-12-23T00:00:00Z", runs: 5, rows });
const status = (rows, id) => rows.find(row => row.id === id)?.status;

test("isReadOnlySql allows one SELECT, WITH or PRAGMA and nothing else", () => {
  assert.equal(isReadOnlySql("PRAGMA table_info(web_vitals)"), true);
  assert.equal(isReadOnlySql("SELECT route FROM web_vitals WHERE recorded_at >= '2026-12-15'"), true);
  assert.equal(isReadOnlySql("DELETE FROM web_vitals"), false);
  assert.equal(isReadOnlySql("SELECT 1; DELETE FROM web_vitals"), false);
  assert.equal(isReadOnlySql("WITH x AS (SELECT 1) INSERT INTO web_vitals SELECT * FROM x"), false);
});

test("p75 is the nearest rank, as perf:baseline", () => {
  assert.equal(p75([]), null);
  assert.equal(p75([5, 1, 4, 2, 3]), 4);
  assert.equal(p75([10]), 10);
});

test("every check passes on a complete, fast window with signed-in runs", () => {
  const rows = checks({ ...base, perf: [perfFile([{ route: "/players", path: "/players", role: "staff", runs: [run(), run()] }])] });
  assert.deepEqual(rows.filter(row => row.status !== "PASS"), []);
  assert.equal(verdict(rows).verdict, "PASS");
});

test("a user or account column in web_vitals fails AC 11", () => {
  const rows = checks({ ...base, columns: [...COLUMNS, "user_id"] });
  assert.equal(status(rows, "ac11-columns"), "FAIL");
  assert.equal(status(checks({ ...base, columns: [] }), "ac11-columns"), "FAIL");
  assert.equal(verdict(rows).code, 1);
});

test("no rows in the window fails arrival", () => assert.equal(status(checks({ ...base, recent: 0 }), "ac11-arrive"), "FAIL"));

test("a signed-in run without gate fails; no runs is a SKIP, never a pass", () => {
  assert.equal(status(checks({ ...base, perf: [perfFile([{ route: "/players", path: "/players", role: "staff", runs: [run(), run({ gate: null })] }])] }), "ac11-gate-total"), "FAIL");
  assert.equal(status(checks(base), "ac11-gate-total"), "SKIP");
  assert.equal(verdict(checks(base)).verdict, "INCOMPLETE");
  assert.equal(status(checks({ ...base, anonymousTiming: "" }), "ac11-total-anonymous"), "FAIL");
});

test("script CLS over 0.1 fails AC 5; a skipped page is a SKIP", () => {
  const rows = checks({ ...base, perf: [perfFile([
    { route: "/players", path: "/players", role: "staff", runs: [run({ cls: 0.2 }), run({ cls: 0.2 })] },
    { route: "/player/home", path: "/player/home", role: "player", runs: [], skipped: "no player test account" },
  ])] });
  assert.equal(status(rows, "ac5-script-/players"), "FAIL");
  assert.equal(status(rows, "ac5-script-/player/home"), "SKIP");
});

test("the window is open until 7 days after the first row", () => {
  const open = windowOf({ now: Date.parse("2026-12-17T12:00:00Z"), oldest: "2026-12-15T09:18:03.809Z" });
  assert.equal(open.complete, false);
  assert.equal(open.from, Date.parse("2026-12-15T09:18:03.809Z"));
  assert.equal(status(checks({ ...base, window: open }), "ac12-window"), "SKIP");
  assert.equal(complete.complete, true);
  assert.equal(complete.from, NOW - 7 * DAY);
  assert.equal(windowOf({ now: NOW, since: "2026-12-20T00:00:00Z", oldest: "2026-12-01T00:00:00Z" }).complete, false);
});

test("a page over budget fails AC 12; too few samples is a SKIP", () => {
  const slow = ROUTES.flatMap(route => route === "/players" ? [1, 2, 3, 4, 5].flatMap(() => [{ route, metric: "FCP", value: 5165 }, { route, metric: "CLS", value: 0.01 }]) : fast(route));
  assert.equal(status(checks({ ...base, stats: routeStats(slow) }), "ac12-/players"), "FAIL");
  const shifty = ROUTES.flatMap(route => route === "/approvals" ? [1, 2, 3, 4, 5].flatMap(() => [{ route, metric: "FCP", value: 500 }, { route, metric: "CLS", value: 0.2 }]) : fast(route));
  assert.equal(status(checks({ ...base, stats: routeStats(shifty) }), "ac12-/approvals"), "FAIL");
  const sparse = ROUTES.flatMap(route => route === "/messages" ? fast(route).slice(0, 4) : fast(route));
  assert.equal(status(checks({ ...base, stats: routeStats(sparse) }), "ac12-/messages"), "SKIP");
});

test("arguments: unknown ones, a bad target and a bad date are refused", () => {
  assert.match(usageError(parseArgs(["--nope"])), /unknown/);
  assert.match(usageError(parseArgs(["stray"])), /unknown/);
  assert.match(usageError(parseArgs(["--target", "local"])), /production or staging/);
  assert.match(usageError(parseArgs(["--since", "soon"])), /ISO/);
  assert.equal(usageError(parseArgs(["--target", "staging", "--perf-json", "a.json", "--perf-json", "b.json", "--measure"])), null);
  assert.deepEqual(parseArgs(["--perf-json", "a.json", "--perf-json", "b.json"]).perfJson, ["a.json", "b.json"]);
});

test("perfTable marks skipped and redirected pages", () => {
  const table = perfTable(perfFile([
    { route: "/player/market", path: "/player/market", role: "player", runs: [run({ finalPath: "/player/home" })] },
    { route: "/settings", path: "/settings", role: "staff", runs: [], skipped: "no staff | account" },
  ]));
  assert.match(table, /`\/player\/market` \(redirected to `\/player\/home`\) \| 1 \| 500 ms/);
  assert.match(table, /skipped: no staff \\\| account/);
});
