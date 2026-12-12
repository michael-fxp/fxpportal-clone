import assert from "node:assert/strict";
import test from "node:test";
import { clsFromShifts, markdownTable, nothingMeasured, p75, PAGE_ROLE, plan, serverTimes, targetOf } from "../scripts/lib/perf-baseline";
import type { PerfRun } from "../scripts/lib/perf-baseline";

// Issue #536 (PRD #535, decision 12): the pure parts of the baseline script.

test("p75 is the nearest-rank 75th percentile: the 4th lowest of 5 runs", () => {
  assert.equal(p75([500, 100, 400, 200, 300]), 400);
  assert.equal(p75([7]), 7);
  assert.equal(p75([1, 2, 3, 4]), 3);
  assert.equal(p75([]), null);
});

test("CLS: shifts after input are left out; session windows break after a 1 s gap or at 5 s; the largest window counts", () => {
  assert.equal(clsFromShifts([]), 0);
  assert.equal(clsFromShifts([{ startTime: 100, value: 0.05, hadRecentInput: false }, { startTime: 600, value: 0.03, hadRecentInput: false }]), 0.08);
  assert.equal(clsFromShifts([{ startTime: 100, value: 0.05, hadRecentInput: false }, { startTime: 1200, value: 0.03, hadRecentInput: false }]), 0.05, "gap over 1 s");
  assert.equal(clsFromShifts([{ startTime: 100, value: 0.05, hadRecentInput: true }, { startTime: 200, value: 0.01, hadRecentInput: false }]), 0.01, "input shifts ignored");
  const steady = Array.from({ length: 12 }, (_, index) => ({ startTime: index * 500, value: 0.01, hadRecentInput: false }));
  assert.ok(Math.abs(clsFromShifts(steady) - 0.1) < 1e-9, "a window is cut at 5 s: 10 shifts of 0.01");
});

test("plan: the 10 pages in PRD order, staff and player pages, /players/[id] filled in or left without a path", () => {
  const all = plan("seed-contact-adult");
  assert.equal(all.length, 10);
  assert.deepEqual(all.find(page => page.route === "/players/[id]"), { route: "/players/[id]", role: "staff", path: "/players/seed-contact-adult" });
  assert.equal(plan(undefined).find(page => page.route === "/players/[id]")?.path, null);
  assert.deepEqual(plan("x", ["/players", "/player/home"]).map(page => [page.path, page.role]), [["/player/home", "player"], ["/players", "staff"]]);
  assert.deepEqual(Object.entries(PAGE_ROLE).filter(([, role]) => role === "player").map(([route]) => route), ["/player/home", "/player/profile", "/player/market", "/player/opportunities"]);
});

test("targetOf: loopback is local, a staging host is staging, anything else is production", () => {
  assert.equal(targetOf("http://localhost:3101"), "local");
  assert.equal(targetOf("https://portal-staging.futxperform1.workers.dev"), "staging");
  assert.equal(targetOf("https://portal.futxperform.com"), "production");
});

test("serverTimes reads gate and total from the navigation's Server-Timing entries", () => {
  assert.deepEqual(serverTimes([{ name: "gate", duration: 12.5 }, { name: "total", duration: 80 }]), { gate: 12.5, total: 80 });
  assert.deepEqual(serverTimes([]), { gate: null, total: null });
});

test("markdownTable: p75 per column, skipped pages and redirects are shown", () => {
  const run = (fcp: number, finalPath = "/players"): PerfRun => ({ fcp, lcp: fcp + 100, cls: 0.01, ttfb: fcp / 2, gate: null, total: 40, finalPath });
  const table = markdownTable([
    { route: "/players", path: "/players", role: "staff", runs: [run(900), run(1100), run(1000), run(1300), run(1200)] },
    { route: "/player/home", path: "/player/home", role: "player", runs: [run(500, "/player/home"), run(600, "/player/payment")] },
    { route: "/players/[id]", path: "", role: "staff", runs: [], skipped: "no player id" },
  ], "### local");
  const lines = table.split("\n");
  assert.equal(lines[0], "### local");
  assert.equal(lines[4], "| `/players` | 5 | 1200 ms | 1300 ms | 0.010 | 600 ms | – | 40 ms |");
  assert.match(lines[5], /^\| `\/player\/home` \(redirected to `\/player\/payment`\) \| 2 \|/);
  assert.equal(lines[6], "| `/players/[id]` | 0 | skipped: no player id | | | | | |");
});

test("nothingMeasured: true when every page was skipped (the script then exits 1), false once one page has runs", () => {
  const run: PerfRun = { fcp: 1, lcp: 1, cls: 0, ttfb: 1, gate: null, total: null, finalPath: "/players" };
  const skipped = plan(undefined).map(page => ({ route: page.route, path: page.path ?? "", role: page.role, runs: [], skipped: "no staff test account (PERF_STAFF_EMAIL and PERF_STAFF_PASSWORD)" }));
  assert.equal(nothingMeasured(skipped), true);
  assert.equal(nothingMeasured([]), true);
  assert.equal(nothingMeasured([...skipped, { route: "/players", path: "/players", role: "staff", runs: [run] }]), false);
});
