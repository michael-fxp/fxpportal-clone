import assert from "node:assert/strict";
import test from "node:test";
import { GET as syncState, POST as syncNowRoute } from "../src/app/api/players/sync/route";
import { POST as cronRoute } from "../src/app/api/players/sync/cron/route";
import type { SyncRun } from "../src/lib/player-sync";
import { applyImport } from "../src/server/player-import";
import { APPLY_JSON_LIMIT } from "../src/server/player-import";
import { lastSyncRun, runSync } from "../src/server/player-sync";
import { ACTIVE, configFor, cookieFor, COMPLETED, count, fakeGhl, ghlFetch, importWorld, ONBOARDING, openPauses, person, portalPause, routeRequest, statuses, withBindings } from "./player-import-fixtures";
import type { FakeGhl } from "./player-import-fixtures";
import { TEST_SECRET } from "./portal-db";

/*
 * Plan 0083 PR C: the nightly sync (src/server/player-sync.ts), its cron route and Sync now, with a local D1 and a fake GHL. Every check reads D1 after the
 * run, and the GHL calls are recorded to prove the sync only reads.
 */
let ghl: FakeGhl = fakeGhl();
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = ((input: unknown, init?: RequestInit) => ghlFetch(ghl)(input as string, init)) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

const SECRET = "made-up-cron-secret-0123456789";
const writes = (state: FakeGhl) => state.calls.filter(call => !(call.method === "GET" || (call.method === "POST" && call.path === "/contacts/search")));
const sync = (database: D1Database, state: FakeGhl, trigger: "cron" | "manual" = "cron") => runSync(database, trigger, async () => configFor(state));
const runs = async (database: D1Database) => (await database.prepare(`SELECT id, "trigger", status, seen, added, skipped, error FROM ghl_sync_runs ORDER BY finished_at, rowid`).all<Record<string, unknown>>()).results;
const addedBy = async (database: D1Database, runId: string) => (await database.prepare("SELECT contact_id FROM player_contacts WHERE added_by = ? ORDER BY contact_id").bind(runId).all<{ contact_id: string }>()).results.map(row => row.contact_id);
/** The seed, as an admin applies it: the marker and the given players. */
const seed = (database: D1Database, state: FakeGhl, newRows: { contactId: string; status: "onboarding" | "active" | "paused" | "completed" }[] = []) =>
  applyImport(configFor(state), database, { id: "admin-1" }, { seed: true, newRows, refreshIds: [] });
const cronRequest = (secret?: string) => new Request("https://portal.internal/api/players/sync/cron", { method: "POST", headers: secret === undefined ? {} : { "x-fxp-cron": secret } });

test("before the seed a run is recorded as skipped, adds nothing and does not read GHL", async () => {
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

// Plan 0084 decision 1 rewrote this test on purpose: an existing player's names, list columns and GHL copy ARE refreshed now; its added_by is not.
// Issue #502 rewrote it again: a status that changed in GHL since the last sync (Active at the seed, Completed now) is copied, closing the pause ("Changed in GHL" path).
test("after the seed: adds only contacts the GHL rule puts in a tab, with that status; refreshes every D1 player GHL returns and copies a status changed in GHL; contacts in no list stay out; a second run adds 0", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = fakeGhl([person("c-old", "Old", "Player", { tags: ACTIVE })]);
    await seed(database, state, [{ contactId: "c-old", status: "paused" }]);
    await database.prepare("UPDATE player_contacts SET last_write_id = 'write-1' WHERE contact_id = 'c-old'").run();
    const before = await database.prepare("SELECT * FROM player_contacts WHERE contact_id = 'c-old'").first<Record<string, unknown>>();
    // GHL changes after the seed: the old player is now completed there and renamed; three new contacts arrive, one in no list.
    state.contacts = [person("c-old", "Old", "Renamed", { tags: COMPLETED }), person("c-act", "Act", "New", { tags: ACTIVE }), person("c-onb", "Onb", "New", { tags: ONBOARDING }),
      person("c-pau", "Pau", "New", { tags: ACTIVE, ps: "Pause" }), person("c-none", "No", "List"), person("c-lead", "Lead", "Other", { tags: ACTIVE, type: "lead" })];
    state.calls = [];
    const run = await sync(database, state);
    assert.deepEqual([run.status, run.seen, run.added, run.refreshed, run.skipped, run.error], ["done", 5, 3, 4, 1, null], "refreshed: the old player and the three added");
    assert.deepEqual(await statuses(database), { "c-act": "active", "c-old": "completed", "c-onb": "onboarding", "c-pau": "paused" }, "GHL moved Active to Completed since the seed: copied");
    const after = await database.prepare("SELECT * FROM player_contacts WHERE contact_id = 'c-old'").first<Record<string, unknown>>();
    for (const column of ["added_by", "created_at"]) assert.equal(after?.[column], before?.[column], `${column} never changes`);
    assert.deepEqual([after?.ghl_status, after?.last_write_id === before?.last_write_id], ["completed", false], "the status write is stamped and the GHL status recorded");
    assert.deepEqual([after?.first_name, after?.last_name, (JSON.parse(String(after?.list_json)) as { name: string }).name], ["Old", "Renamed", "Old Renamed"], "names and list columns refreshed");
    const copy = JSON.parse(String(after?.contact_json)) as { lastName: string; tags: string[] };
    assert.deepEqual([copy.lastName, copy.tags], ["Renamed", COMPLETED], "the copy is GHL's contact now");
    assert.ok(String(after?.contact_copied_at) > String(before?.contact_copied_at), "copied again by this run");
    assert.equal(await count(database, "player_contacts WHERE contact_copied_at IS NULL"), 0, "the rows this run added have a copy at once");
    assert.deepEqual(await addedBy(database, run.id), ["c-act", "c-onb", "c-pau"]);
    const row = await database.prepare("SELECT first_name, last_name, email, list_json FROM player_contacts WHERE contact_id = 'c-act'").first<{ first_name: string; last_name: string; email: string; list_json: string }>();
    assert.deepEqual([row?.first_name, row?.last_name, row?.email, (JSON.parse(String(row?.list_json)) as { name: string }).name], ["Act", "New", "c-act@example.test", "Act New"]);
    assert.deepEqual(await openPauses(database), {}, "the seed opened the old one and the copied Completed closed it; the sync never opens a pause for a paused add");
    assert.equal(state.calls.filter(call => call.path === "/contacts/search").every(call => JSON.stringify(call.body?.sort) === JSON.stringify([{ field: "dateAdded", direction: "asc" }])), true, "the stable sort");
    assert.deepEqual(writes(state), [], "only reads reach GHL");

    const again = await sync(database, state, "manual");
    assert.deepEqual([again.status, again.added, again.refreshed, again.seen, again.trigger], ["done", 0, 4, 5, "manual"], "a run that adds nothing is a normal, done run, and refreshes again");
    assert.equal(await count(database, "player_contacts"), 4);
    assert.deepEqual((await lastSyncRun(database))?.id, again.id);
  } finally { await proxy.dispose(); }
});

test("pauses: an added non-paused player closes an open pause; an existing player's open pause is untouched", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = fakeGhl([person("c-old", "Old", "Player", { tags: ACTIVE })]);
    await seed(database, state, [{ contactId: "c-old", status: "active" }]);
    await portalPause(database, "c-old", "Injured");
    await portalPause(database, "c-new", "Old portal pause");
    state.contacts.push(person("c-new", "New", "Player", { tags: ACTIVE }));
    const run = await sync(database, state);
    assert.equal(run.added, 1);
    assert.deepEqual(await openPauses(database), { "c-old": "Injured" });
    const closed = await database.prepare("SELECT resumed_at, resumed_by_user_id FROM player_pause WHERE contact_id = 'c-new'").first<{ resumed_at: string | null; resumed_by_user_id: string | null }>();
    assert.ok(closed?.resumed_at);
    assert.equal(closed?.resumed_by_user_id, null, "a cron has no user");
  } finally { await proxy.dispose(); }
});

test("two overlapping runs each record the rows they added, and together add each contact once", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = fakeGhl([person("c0", "Zero", "Seed", { tags: ACTIVE })]);
    await seed(database, state, [{ contactId: "c0", status: "active" }]);
    state.contacts.push(...Array.from({ length: 30 }, (_, index) => person(`c${index + 1}`, `First${index}`, "Last", { tags: index % 2 ? ACTIVE : ONBOARDING })));
    const [a, b] = await Promise.all([sync(database, state), sync(database, state, "manual")]);
    assert.equal(a.added + b.added, 30);
    assert.equal(a.added, (await addedBy(database, a.id)).length);
    assert.equal(b.added, (await addedBy(database, b.id)).length);
    assert.equal(await count(database, "player_contacts"), 31);
  } finally { await proxy.dispose(); }
});

test("a GHL failure, a refused token, an incomplete read or no GHL settings gives a failed run and writes no player", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = fakeGhl([person("c0", "Zero", "Seed", { tags: ACTIVE })]);
    await seed(database, state, [{ contactId: "c0", status: "active" }]);
    state.contacts.push(...Array.from({ length: 120 }, (_, index) => person(`n${index}`, `New${index}`, "Player", { tags: ACTIVE })));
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
      assert.deepEqual([run.status, run.error, run.added], ["failed", error, 0], error);
      assert.equal(await count(database, "player_contacts"), 1, `${error}: nothing written`);
    }
    assert.deepEqual((await runs(database)).map(row => [row.status, row.error, row.added]), cases.map(([error]) => ["failed", error, 0]));
    Object.assign(state, { failSearch: undefined, pages: undefined, total: undefined, omitTotal: undefined });
    assert.equal((await sync(database, state)).added, 120, "the next run retries and succeeds");
    assert.deepEqual(writes(state), []);
  } finally { await proxy.dispose(); }
});

test("only new players count toward the write limit: existing ones are not sent; too many new ones fail as too_large and write nothing", async () => {
  const { proxy, database } = await importWorld();
  try {
    const long = "x".repeat(20_000), longPlayer = (id: string) => person(id, long, id, { tags: ACTIVE });
    const state = fakeGhl(Array.from({ length: 50 }, (_, index) => longPlayer(`old${index}`)));
    await seed(database, state, []);
    // Already in D1 (added by hand here: the seed itself could not carry them), so the sync leaves them out of its JSON.
    await database.batch(state.contacts.map(contact => database.prepare("INSERT INTO player_contacts (contact_id, status, added_by, created_at, updated_at) VALUES (?, 'active', 'test', '2026-01-01', '2026-01-01')").bind(contact.id)));
    assert.ok(50 * 2 * long.length > APPLY_JSON_LIMIT, "the 50 rows together pass the limit");
    state.contacts.push(longPlayer("new0"));
    const run = await sync(database, state);
    assert.deepEqual([run.status, run.seen, run.added], ["done", 51, 1]);
    state.contacts.push(...Array.from({ length: 50 }, (_, index) => longPlayer(`new${index + 1}`)));
    const tooLarge = await sync(database, state);
    assert.deepEqual([tooLarge.status, tooLarge.error, tooLarge.added, tooLarge.seen], ["failed", "too_large", 0, 101]);
    assert.equal(await count(database, "player_contacts"), 51, "nothing written");
    assert.deepEqual((await runs(database)).at(-1), { id: tooLarge.id, trigger: "cron", status: "failed", seen: 101, added: 0, skipped: 0, error: "too_large" });
  } finally { await proxy.dispose(); }
});

test("a failing write rolls the batch back and records a write_failed run; the next run adds the players", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = fakeGhl([person("c0", "Zero", "Seed", { tags: ACTIVE })]);
    await seed(database, state, [{ contactId: "c0", status: "active" }]);
    await portalPause(database, "c1", "Old portal pause");
    state.contacts.push(person("c1", "Ann", "One", { tags: ACTIVE }), person("c2", "Bo", "Two", { tags: ONBOARDING }));
    const broken = new Proxy(database, { get: (target, key) => key === "batch"
      ? (statements: D1PreparedStatement[]) => target.batch([...statements.slice(0, -1), target.prepare("INSERT INTO no_such_table VALUES (1)"), statements.at(-1)!])
      : (Reflect.get(target, key) as (...args: unknown[]) => unknown).bind(target) });
    const run = await sync(broken, state);
    assert.deepEqual([run.status, run.error, run.added, run.seen], ["failed", "write_failed", 0, 3]);
    assert.equal(await count(database, "player_contacts"), 1, "the INSERT rolled back");
    assert.deepEqual(await openPauses(database), { "c1": "Old portal pause" }, "the pause close rolled back");
    assert.deepEqual((await runs(database)).map(row => [row.status, row.error]), [["failed", "write_failed"]]);
    assert.equal((await sync(database, state)).added, 2);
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
      assert.deepEqual([body.status, body.trigger, body.added], ["done", "cron", 1]);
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
      assert.deepEqual([done.status, done.trigger, done.added], ["done", "manual", 1]);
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
