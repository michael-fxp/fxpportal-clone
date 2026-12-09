import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GET as syncRunsRoute } from "../src/app/api/players/import/sync-runs/route";
import { SyncHistoryTable } from "../src/components/sync-history-card";
import type { SyncRun, SyncRunPage } from "../src/lib/player-sync";
import { cookieFor, importWorld, routeRequest, withBindings } from "./player-import-fixtures";
import { TEST_SECRET } from "./portal-db";

/*
 * Plan 0083: the import page's "Sync history". The read-only route over `ghl_sync_runs` (admins only, newest first, paged in SQL, open on staging) and the
 * table as markup (no browser here; the empty state in a browser is in e2e/85). Every run is made up.
 */
// The design-system sources compile with the classic JSX runtime under tsx and look up a global React (as in payments-card-ui.test.ts).
Object.assign(globalThis, { React });

type Run = { id: string; trigger: "cron" | "manual"; started: string; status: "done" | "failed" | "skipped"; seen?: number; added?: number; skipped?: number; error?: string | null };
const insertRuns = (database: D1Database, runs: Run[]) => database.batch(runs.map(run => database.prepare(`INSERT INTO ghl_sync_runs (id, "trigger", started_at, finished_at, status, seen, added, skipped, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
  .bind(run.id, run.trigger, run.started, run.started, run.status, run.seen ?? 0, run.added ?? 0, run.skipped ?? 0, run.error ?? null)));
const get = (query: string, cookie = "") => syncRunsRoute(routeRequest(`/api/players/import/sync-runs${query}`, undefined, cookie, "GET"));

test("sync runs route: 401 signed out, 403 for staff, 400 for bad paging, empty before any run", async () => {
  const { proxy, database, files } = await importWorld();
  try {
    await withBindings(database, files, async () => {
      const admin = await cookieFor(database, "admin-1"), staff = await cookieFor(database, "staff-1");
      assert.equal((await get("")).status, 401);
      assert.equal((await get("", staff)).status, 403);
      for (const bad of ["?page=0", "?pageSize=101", "?page=x", "?pageSize=2.5", "?other=1"]) assert.equal((await get(bad, admin)).status, 400, bad);
      const empty = await get("", admin);
      assert.equal(empty.status, 200);
      assert.equal(empty.headers.get("cache-control"), "no-store");
      assert.deepEqual(await empty.json(), { rows: [], total: 0, page: 1, pageSize: 20 });
    });
  } finally { await proxy.dispose(); }
});

test("sync runs route: newest first (started_at, then id), LIMIT/OFFSET paging with the total, error codes kept; it answers on staging too", async () => {
  const { proxy, database, files } = await importWorld();
  try {
    // 12 runs a day apart, inserted out of order, plus two that started at the same moment (the id breaks the tie).
    const runs: Run[] = Array.from({ length: 12 }, (_, index) => ({ id: `run-${String(index).padStart(2, "0")}`, trigger: index % 3 ? "cron" : "manual", started: new Date(Date.UTC(2026, 10, 1 + index, 18, 30)).toISOString(), status: "done", seen: 200 + index, added: index, skipped: 3 }));
    runs.push({ id: "tie-a", trigger: "cron", started: "2026-11-20T18:30:00.000Z", status: "failed", error: "ghl_denied" }, { id: "tie-b", trigger: "manual", started: "2026-11-20T18:30:00.000Z", status: "skipped", error: "not_seeded" });
    await insertRuns(database, [...runs].reverse());
    await withBindings(database, files, async () => {
      const admin = await cookieFor(database, "admin-1");
      const first = await (await get("?page=1&pageSize=5", admin)).json() as SyncRunPage;
      assert.deepEqual([first.total, first.page, first.pageSize], [14, 1, 5]);
      assert.deepEqual(first.rows.map(run => run.id), ["tie-b", "tie-a", "run-11", "run-10", "run-09"]);
      assert.deepEqual(first.rows[1], { id: "tie-a", trigger: "cron", startedAt: "2026-11-20T18:30:00.000Z", finishedAt: "2026-11-20T18:30:00.000Z", status: "failed", seen: 0, added: 0, refreshed: 0, skipped: 0, error: "ghl_denied" });
      assert.deepEqual((await (await get("?page=3&pageSize=5", admin)).json() as SyncRunPage).rows.map(run => run.id), ["run-03", "run-02", "run-01", "run-00"]);
      const beyond = await (await get("?page=9&pageSize=5", admin)).json() as SyncRunPage;
      assert.deepEqual([beyond.rows, beyond.total], [[], 14]);
      const byDefault = (await (await get("", admin)).json()) as SyncRunPage;
      assert.deepEqual([byDefault.rows.length, byDefault.pageSize], [14, 20], "20 a page by default, as on Players");
    });
    await withBindings(database, files, async () => {
      const response = await get("?pageSize=2", await cookieFor(database, "admin-1"));
      assert.equal(response.status, 200, "no personal data in the rows, so staging may read them");
      assert.equal(((await response.json()) as SyncRunPage).total, 14);
    }, { APP_ENV: "staging", BETTER_AUTH_SECRET: TEST_SECRET });
  } finally { await proxy.dispose(); }
});

const html = (data: SyncRunPage, extra: { loading?: boolean; error?: string } = {}) =>
  renderToStaticMarkup(createElement(SyncHistoryTable, { data, loading: false, error: "", onRetry: () => undefined, onPageChange: () => undefined, onPageSizeChange: () => undefined, ...extra }));
const run = (over: Partial<SyncRun>): SyncRun => ({ id: "r1", trigger: "cron", startedAt: "2026-11-09T18:30:00.000Z", finishedAt: "2026-11-09T18:31:00.000Z", status: "done", seen: 214, added: 3, refreshed: 211, skipped: 9, error: null, ...over });

test("sync history table: Manila start time, Scheduled or Manual, a status badge, the counts, the error in words or a dash, paging", () => {
  const markup = html({ rows: [run({}), run({ id: "r2", trigger: "manual", status: "failed", seen: 0, added: 0, refreshed: 0, skipped: 0, error: "ghl_error" })], total: 25, page: 1, pageSize: 20 });
  for (const header of ["Started", "Trigger", "Status", "Seen", "Added", "Refreshed", "Not in a list", "Error"]) assert.match(markup, new RegExp(`<th[^>]*>${header.replace(/[()]/g, "\\$&")}</th>`));
  // 18:30 UTC is 02:30 the next day in Manila.
  assert.match(markup, /<time dateTime="2026-11-09T18:30:00.000Z">10 Nov 2026, 2:30 AM PHT<\/time>/);
  assert.match(markup, /<td>Scheduled<\/td>/);
  assert.match(markup, /<td>Manual<\/td>/);
  assert.match(markup, /class="[^"]*success[^"]*"[^>]*>.*?Done/);
  assert.match(markup, /class="[^"]*danger[^"]*"[^>]*>.*?Failed/);
  assert.match(markup, /<td>214<\/td><td>3<\/td><td>211<\/td><td>9<\/td><td><span class="muted">—<\/span><\/td>/);
  assert.match(markup, />GHL did not answer</);
  assert.doesNotMatch(markup, />ghl_error</, "the code is shown in words");
  assert.match(markup, /aria-label="Page 2"/);
  assert.match(markup, /Showing 1–2 of 25 runs/);
});

test("sync history table: the empty, loading and error states", () => {
  const empty = { rows: [], total: 0, page: 1, pageSize: 20 };
  assert.match(html(empty), /No sync has run yet\./);
  assert.match(html(empty, { loading: true }), /Loading records…/);
  const failed = html(empty, { error: "The sync history could not be loaded." });
  assert.match(failed, /role="alert">The sync history could not be loaded\./);
  assert.match(failed, /Try again/);
});
