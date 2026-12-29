import assert from "node:assert/strict";
import test from "node:test";
import { GET as syncState, POST as syncNowRoute } from "../src/app/api/players/sync/route";
import { POST as cronRoute } from "../src/app/api/players/sync/cron/route";
import type { SyncRun } from "../src/lib/player-sync";
import { lastSyncRun, runSync } from "../src/server/player-sync";
import { ACTIVE, configFor, cookieFor, COMPLETED, count, fakeGhl, ghlFetch, importWorld, ONBOARDING, openPauses, person, routeRequest, statuses, withBindings, seedPlayers } from "./player-import-fixtures";
import type { FakeGhl } from "./player-import-fixtures";
import { TEST_SECRET } from "./portal-db";

/*
 * Plan 0083 PR C; issue #532: the 15-minute sync (src/server/player-sync.ts), its cron route and Sync now, with a local D1 and a fake GHL. Every check reads D1
 * after the run, and the GHL calls are recorded to prove the sync only reads. The sync never adds a player and never rewrites contact_json or list_json.
 */
let ghl: FakeGhl = fakeGhl();
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = ((input: unknown, init?: RequestInit) => ghlFetch(ghl)(input as string, init)) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

const SECRET = "made-up-cron-secret-0123456789";
const writes = (state: FakeGhl) => state.calls.filter(call => !(call.method === "GET" || (call.method === "POST" && call.path === "/contacts/search")));
const sync = (database: D1Database, state: FakeGhl, trigger: "cron" | "manual" = "cron") => runSync(database, trigger, async () => configFor(state));
const runs = async (database: D1Database) => (await database.prepare(`SELECT id, "trigger", status, seen, added, skipped, error FROM ghl_sync_runs ORDER BY finished_at, rowid`).all<Record<string, unknown>>()).results;
/** The seed, as an admin applies it: the marker and the given players. */
const seed = (database: D1Database, state: FakeGhl, newRows: { contactId: string; status: "onboarding" | "active" | "paused" | "completed" }[] = []) =>
  seedPlayers(configFor(state), database, { id: "admin-1" }, newRows);
const cronRequest = (secret?: string) => new Request("https://portal.internal/api/players/sync/cron", { method: "POST", headers: secret === undefined ? {} : { "x-fxp-cron": secret } });

test("before the seed a run is recorded as skipped, writes nothing and does not read GHL", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = fakeGhl([person("c1", "Ann", "One", { tags: ACTIVE })]);
    const run = await sync(database, state);
    assert.deepEqual([run.status, run.error, run.added, run.trigger], ["skipped", "not_seeded", 0, "cron"]);
    assert.equal(await count(database, "player_contacts"), 0);
    assert.deepEqual(await runs(database), [{ id: run.id, trigger: "cron", status: "skipped", seen: 0, added: 0, skipped: 0, error: "not_seeded" }]);
    assert.deepEqual(state.calls, []);
  } finally { await proxy.dispose(); }
});

// Plan 0084 decision 1, issue #502, issue #532 and issue #876 rewrote this test: the sync adds nobody (AC 8) and refreshes only names, email, level and positions; a status changed in GHL
// since the last sync (Active at the seed, Completed now) is still copied, closing the pause ("Changed in GHL" path).
test("after the seed: adds nobody (AC 8); refreshes only names, email, level and positions (#876), no other field of the copies; copies a status changed in GHL (#502)", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = fakeGhl([person("c-old", "Old", "Player", { tags: ACTIVE })]);
    await seed(database, state, [{ contactId: "c-old", status: "paused" }]);
    await database.prepare("UPDATE player_contacts SET last_write_id = 'write-1' WHERE contact_id = 'c-old'").run();
    const before = await database.prepare("SELECT * FROM player_contacts WHERE contact_id = 'c-old'").first<Record<string, unknown>>();
    // GHL changes after the seed: the old player is completed there, renamed, with a new email and position; new contacts arrive that the GHL rule lists.
    state.contacts = [person("c-old", "Old", "Renamed", { tags: COMPLETED, email: "renamed@example.test", position: "GK" }), person("c-act", "Act", "New", { tags: ACTIVE }),
      person("c-onb", "Onb", "New", { tags: ONBOARDING }), person("c-pau", "Pau", "New", { tags: ACTIVE, ps: "Pause" }), person("c-none", "No", "List"), person("c-lead", "Lead", "Other", { tags: ACTIVE, type: "lead" })];
    state.calls = [];
    const run = await sync(database, state);
    assert.deepEqual([run.status, run.seen, run.added, run.refreshed, run.skipped, run.error], ["done", 5, 0, 1, 4, null], "skipped: the four contacts that are not players");
    assert.deepEqual(await statuses(database), { "c-old": "completed" }, "GHL moved Active to Completed since the seed: copied; nobody added");
    const after = await database.prepare("SELECT * FROM player_contacts WHERE contact_id = 'c-old'").first<Record<string, unknown>>();
    for (const column of ["added_by", "created_at", "contact_copied_at"]) assert.equal(after?.[column], before?.[column], `${column} never changes`);
    const json = (row: typeof before, column: string) => JSON.parse(String(row?.[column])) as Record<string, unknown>;
    assert.deepEqual(json(after, "list_json"), { ...json(before, "list_json"), positions: ["GK"], primaryPositions: ["GK"] }, "the list columns: the position alone");
    assert.deepEqual(json(after, "contact_json"), { ...json(before, "contact_json"), custom: { ...json(before, "contact_json").custom as object, pp: "GK" } }, "the copy: the position alone, not the name, email or tags");
    assert.deepEqual([after?.first_name, after?.last_name, after?.email], ["Old", "Renamed", "renamed@example.test"], "names and email refreshed");
    assert.deepEqual([after?.ghl_status, after?.last_write_id === before?.last_write_id], ["completed", false], "the status write is stamped and the GHL status recorded");
    assert.deepEqual(await openPauses(database), {}, "the seed opened the pause and the copied Completed closed it");
    assert.equal(state.calls.filter(call => call.path === "/contacts/search").every(call => JSON.stringify(call.body?.sort) === JSON.stringify([{ field: "dateAdded", direction: "asc" }])), true, "the stable sort");
    assert.deepEqual(writes(state), [], "only reads reach GHL");

    const again = await sync(database, state, "manual");
    assert.deepEqual([again.status, again.added, again.refreshed, again.seen, again.trigger], ["done", 0, 0, 5, "manual"], "nothing changed: nothing refreshed");
    assert.equal(await count(database, "player_contacts"), 1);
    assert.deepEqual((await lastSyncRun(database))?.id, again.id);
  } finally { await proxy.dispose(); }
});

test("a GHL failure, a refused token, an incomplete read or no GHL settings gives a failed run and writes nothing", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = fakeGhl([person("c0", "Zero", "Seed", { tags: ACTIVE })]);
    await seed(database, state, [{ contactId: "c0", status: "active" }]);
    state.contacts = [person("c0", "Zero", "Renamed", { tags: ACTIVE }), ...Array.from({ length: 120 }, (_, index) => person(`n${index}`, `New${index}`, "Player", { tags: ACTIVE }))];
    const cases: [string, () => void, () => Promise<SyncRun>][] = [
      ["ghl_error", () => { state.failSearch = 500; }, () => sync(database, state)],
      ["ghl_denied", () => { state.failSearch = 401; }, () => sync(database, state)],
      // Page 2 repeats a contact of page 1, so the raw count still equals the total, but one contact is missing.
      ["ghl_incomplete", () => { state.pages = (page, rows) => (page === 2 ? [state.contacts[0], ...rows.slice(1)] : rows); }, () => sync(database, state)],
      ["ghl_incomplete", () => { state.total = 500; }, () => sync(database, state)],
      ["ghl_incomplete", () => { state.omitTotal = true; }, () => sync(database, state)],
      ["ghl_unconfigured", () => undefined, () => runSync(database, "cron", async () => { throw new Error("no settings"); })],
    ];
    for (const [error, arrange, act] of cases) {
      Object.assign(state, { failSearch: undefined, pages: undefined, total: undefined, omitTotal: undefined });
      arrange();
      const run = await act();
      assert.deepEqual([run.status, run.error, run.added, run.refreshed], ["failed", error, 0, 0], error);
      assert.equal(await database.prepare("SELECT last_name FROM player_contacts WHERE contact_id = 'c0'").first<string>("last_name"), "Seed", `${error}: nothing written`);
    }
    assert.deepEqual((await runs(database)).map(row => [row.status, row.error, row.added]), cases.map(([error]) => ["failed", error, 0]));
    Object.assign(state, { failSearch: undefined, pages: undefined, total: undefined, omitTotal: undefined });
    const ok = await sync(database, state);
    assert.deepEqual([ok.status, ok.refreshed, ok.added, await count(database, "player_contacts")], ["done", 1, 0, 1], "the next run retries and succeeds, and adds nobody");
    assert.deepEqual(writes(state), []);
  } finally { await proxy.dispose(); }
});

test("a failing refresh write records a write_failed run and changes no status; the next run repairs", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = fakeGhl([person("c0", "Zero", "Seed", { tags: ACTIVE })]);
    await seed(database, state, [{ contactId: "c0", status: "active" }]);
    state.contacts = [person("c0", "Zero", "Renamed", { tags: COMPLETED })];
    const broken = new Proxy(database, { get: (target, key) => key === "batch"
      ? (statements: D1PreparedStatement[]) => target.batch([...statements, target.prepare("INSERT INTO no_such_table VALUES (1)")])
      : (Reflect.get(target, key) as (...args: unknown[]) => unknown).bind(target) });
    const run = await sync(broken, state);
    assert.deepEqual([run.status, run.error, run.added], ["failed", "write_failed", 0]);
    assert.deepEqual(await statuses(database), { c0: "active" }, "no status copied");
    const next = await sync(database, state);
    assert.deepEqual([next.status, next.refreshed], ["done", 1]);
    assert.deepEqual(await statuses(database), { c0: "completed" });
  } finally { await proxy.dispose(); }
});

test("the Settings switch: while the scheduled contact sync is off, the cron route answers skipped, records no run and calls GHL zero times; on again, it syncs", async () => {
  const { proxy, database, files } = await importWorld();
  try {
    ghl = fakeGhl([person("c1", "Ann", "One", { tags: ACTIVE })]);
    await seed(database, ghl, []);
    await withBindings(database, files, async () => {
      const runs = await count(database, "ghl_sync_runs");
      await database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES ('contact_sync_cron', 'off', '2026-12-15T09:05:00Z', NULL)").run();
      const fetches = ghl.calls.length, log = console.log; console.log = () => undefined;
      const off = await cronRoute(cronRequest(SECRET)).finally(() => { console.log = log; });
      assert.equal(off.status, 200);
      assert.deepEqual(await off.json(), { status: "skipped", reason: "switched_off" });
      assert.equal(await count(database, "ghl_sync_runs"), runs, "no run row");
      assert.equal(ghl.calls.length, fetches, "no GHL call");
      await database.prepare("UPDATE portal_settings SET value = 'on' WHERE key = 'contact_sync_cron'").run();
      assert.equal(((await (await cronRoute(cronRequest(SECRET))).json()) as SyncRun).status, "done");
    }, { SYNC_CRON_SECRET: SECRET });
  } finally { await proxy.dispose(); }
});

test("the cron route: refuses a missing or wrong secret, refuses everything when SYNC_CRON_SECRET is unset, needs no Origin, answers the run (502 when failed), runs on staging (owner decision 3)", async () => {
  const { proxy, database, files } = await importWorld();
  try {
    ghl = fakeGhl([person("c1", "Ann", "One", { tags: ACTIVE })]);
    await withBindings(database, files, async () => {
      const logged: string[] = [], realError = console.error;
      console.error = (line: string) => { logged.push(line); };
      try {
        for (const secret of [undefined, ""]) assert.equal((await cronRoute(cronRequest(secret))).status, 401, `unset secret, header ${secret}`);
        assert.deepEqual(logged, [], "a call without the header logs nothing, so anonymous calls cannot flood the logs");
        for (const secret of [SECRET, "anything"]) assert.equal((await cronRoute(cronRequest(secret))).status, 401, `unset secret, header ${secret}`);
      } finally { console.error = realError; }
      assert.deepEqual(logged.map(line => (JSON.parse(line) as { event: string }).event), ["player_sync_cron_unconfigured", "player_sync_cron_unconfigured"]);
    });
    await withBindings(database, files, async () => {
      for (const secret of [undefined, "", "wrong", `${SECRET}x`, SECRET.slice(0, -1)]) {
        const refused = await cronRoute(cronRequest(secret));
        assert.equal(refused.status, 401, `header ${secret}`);
        assert.doesNotMatch(await refused.text(), /secret/i);
      }
      assert.equal(await count(database, "ghl_sync_runs"), 0, "a refused call records nothing");
      const skipped = await cronRoute(cronRequest(SECRET));
      assert.equal(skipped.status, 200);
      assert.deepEqual(((await skipped.json()) as SyncRun).status, "skipped");
      await seed(database, ghl, []);
      const done = await cronRoute(cronRequest(SECRET));
      assert.equal(done.status, 200);
      const body = await done.json() as SyncRun;
      assert.deepEqual([body.status, body.trigger, body.added, body.skipped], ["done", "cron", 0, 1], "issue #532: the listed contact is not added");
      assert.doesNotMatch(JSON.stringify(body), /Ann|example\.test/, "the answer carries no contact data");
      ghl.failSearch = 500;
      assert.equal((await cronRoute(cronRequest(SECRET))).status, 502);
      ghl.failSearch = undefined;
    }, { SYNC_CRON_SECRET: SECRET });
    await withBindings(database, files, async () => {
      assert.equal((await cronRoute(cronRequest("wrong"))).status, 401, "the secret is still checked on staging");
      const staged = await cronRoute(cronRequest(SECRET));
      assert.equal(staged.status, 200, "the cron route runs on staging (owner decision 3)");
      const stagedRun = await staged.json() as SyncRun;
      assert.deepEqual([stagedRun.status, stagedRun.trigger], ["done", "cron"]);
    }, { SYNC_CRON_SECRET: SECRET, APP_ENV: "staging" });
    assert.deepEqual(writes(ghl), []);
  } finally { await proxy.dispose(); }
});

test("Sync now: 401 signed out, 403 for staff and cross-origin; staging allowed (owner decision 3); an admin runs it (trigger manual) and the Last sync state shows it; the cron secret is not accepted", async () => {
  const { proxy, database, files } = await importWorld();
  try {
    ghl = fakeGhl([person("c1", "Ann", "One", { tags: ACTIVE })]);
    await withBindings(database, files, async () => {
      const admin = await cookieFor(database, "admin-1"), staff = await cookieFor(database, "staff-1");
      assert.equal((await syncNowRoute(routeRequest("/api/players/sync", {}))).status, 401);
      assert.equal((await syncNowRoute(new Request("https://portal.test/api/players/sync", { method: "POST", headers: { host: "portal.test", origin: "https://portal.test", "x-fxp-cron": SECRET } }))).status, 401);
      assert.equal((await syncNowRoute(routeRequest("/api/players/sync", {}, staff))).status, 403);
      assert.equal((await syncState(routeRequest("/api/players/sync", undefined, staff, "GET"))).status, 403);
      assert.equal((await syncNowRoute(routeRequest("/api/players/sync", {}, admin, "POST", "https://evil.test"))).status, 403);
      assert.deepEqual(await (await syncState(routeRequest("/api/players/sync", undefined, admin, "GET"))).json(), { lastRun: null, scheduled: false }, "no schedule outside production");
      const skipped = await syncNowRoute(routeRequest("/api/players/sync", {}, admin));
      assert.equal(skipped.status, 200);
      assert.deepEqual(((await skipped.json()) as SyncRun).status, "skipped");
      await seed(database, ghl, []);
      const done = await (await syncNowRoute(routeRequest("/api/players/sync", {}, admin))).json() as SyncRun;
      assert.deepEqual([done.status, done.trigger, done.added], ["done", "manual", 0]);
      ghl.failSearch = 500;
      const failed = await syncNowRoute(routeRequest("/api/players/sync", {}, admin));
      assert.equal(failed.status, 200, "a failed run is shown on the card, not an error");
      assert.deepEqual(((await failed.json()) as SyncRun).error, "ghl_error");
      ghl.failSearch = undefined;
      const state = await (await syncState(routeRequest("/api/players/sync", undefined, admin, "GET"))).json() as { lastRun: SyncRun };
      assert.deepEqual([state.lastRun.status, state.lastRun.trigger], ["failed", "manual"]);
    }, { SYNC_CRON_SECRET: SECRET });
    await withBindings(database, files, async () => {
      const admin = await cookieFor(database, "admin-1"), staff = await cookieFor(database, "staff-1");
      assert.equal((await syncNowRoute(routeRequest("/api/players/sync", {}, staff))).status, 403, "staff are refused on staging too");
      assert.equal((await syncNowRoute(routeRequest("/api/players/sync", {}, admin, "POST", "https://evil.test"))).status, 403, "cross-origin is refused on staging too");
      const response = await syncNowRoute(routeRequest("/api/players/sync", {}, admin));
      assert.equal(response.status, 200, "Sync now runs on staging (owner decision 3)");
      const run = await response.json() as SyncRun;
      assert.deepEqual([run.status, run.trigger], ["done", "manual"]);
      const staged = await (await syncState(routeRequest("/api/players/sync", undefined, admin, "GET"))).json() as { scheduled: boolean };
      assert.deepEqual(staged, { lastRun: run, scheduled: false }, "staging has no schedule (decision 12)");
    }, { APP_ENV: "staging", BETTER_AUTH_SECRET: TEST_SECRET });
    await withBindings(database, files, async () => {
      const admin = await cookieFor(database, "admin-1");
      const live = await (await syncState(routeRequest("/api/players/sync", undefined, admin, "GET"))).json() as { scheduled: boolean };
      assert.equal(live.scheduled, true, "the nightly run is scheduled in production only");
    }, { APP_ENV: "production", BETTER_AUTH_SECRET: TEST_SECRET });
    assert.deepEqual(writes(ghl), []);
  } finally { await proxy.dispose(); }
});
