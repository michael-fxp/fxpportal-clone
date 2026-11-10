import assert from "node:assert/strict";
import test from "node:test";
import { GET as importState } from "../src/app/api/players/import/route";
import { POST as applyRoute } from "../src/app/api/players/import/apply/route";
import { POST as previewRoute } from "../src/app/api/players/import/preview/route";
import type { ApplyRequest, ImportPreview, LarkInput } from "../src/lib/player-import";
import { APPLY_JSON_LIMIT, applyImport, ImportError, previewImport, SEED_RACE } from "../src/server/player-import";
import { ghlStubAnswer, stubRoster } from "../scripts/verify/ghl-read-stub-answer";
import { ACTIVE, audits, configFor, cookieFor, COMPLETED, count, fakeGhl, ghlFetch, importWorld, ONBOARDING, openPauses, person, portalPause, routeRequest, statuses, withBindings } from "./player-import-fixtures";
import type { FakeGhl } from "./player-import-fixtures";
import { TEST_SECRET } from "./portal-db";

/*
 * Plan 0083 PR A: the manual import through its routes and its service, with a local D1 and a fake GHL. Every check reads the rows in D1 after the call,
 * and the GHL calls are recorded to prove the import only reads.
 */
let ghl: FakeGhl = fakeGhl();
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = ((input: unknown, init?: RequestInit) => ghlFetch(ghl)(input as string, init)) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

const ADMIN = { id: "admin-1" };
const seedLark = (rows: LarkInput["rows"], sheet1: LarkInput["sheet1"]): LarkInput => ({ sheet1, rows });
const writes = (state: FakeGhl) => state.calls.filter(call => !(call.method === "GET" || (call.method === "POST" && call.path === "/contacts/search")));
const fail = (promise: Promise<unknown>) => promise.then(() => assert.fail("expected a refusal"), (error: unknown) => { assert.ok(error instanceof ImportError || (error as { status?: number }).status, String(error)); return error as ImportError; });
const seedNow = async (database: D1Database, state: FakeGhl, newRows: ApplyRequest["newRows"] = []) => applyImport(configFor(state), database, ADMIN, { seed: true, newRows, refreshIds: [] });

test("the seed gate: before the seed only a seed; after it no Lark rows and no seed flag (409, preview and apply)", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = fakeGhl([person("c1", "Ann", "One", { tags: ACTIVE })]), config = configFor(state), lark = seedLark([], [{ contactId: "c1", firstName: "Ann", lastName: "One" }]);
    assert.equal((await fail(previewImport(config, database))).status, 409);
    assert.equal((await fail(applyImport(config, database, ADMIN, { seed: false, newRows: [{ contactId: "c1", status: "active" }], refreshIds: [] }))).status, 409);
    assert.equal(await count(database, "player_contacts"), 0);
    assert.equal((await previewImport(config, database, lark)).seed, true);
    await seedNow(database, state, [{ contactId: "c1", status: "active" }]);
    assert.equal((await fail(previewImport(config, database, lark))).status, 409);
    assert.equal((await fail(seedNow(database, state))).status, 409);
    assert.equal((await previewImport(config, database)).seed, false);
    assert.deepEqual(writes(state), [], "only reads reach GHL");
  } finally { await proxy.dispose(); }
});

test("seed then later imports: statuses never change, only names, email and list columns; re-apply adds nothing; audit counts match", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = fakeGhl([person("c-ann", "Ann", "One", { tags: ACTIVE }), person("c-bo", "Bo", "Two", { tags: ONBOARDING }), person("c-cy", "Cy", "Three", { tags: COMPLETED }), person("c-hal", "Hal", "Nolist")]);
    const config = configFor(state);
    const lark = seedLark([{ tab: "apc", name: "Ann One", status: "paused" }, { tab: "apc", name: "Zed Unknown", status: "active" }], [{ contactId: "c-ann", firstName: "Ann", lastName: "One" }]);
    const preview = await previewImport(config, database, lark);
    assert.deepEqual(preview.unapplied.map(row => row.reason), ["none"], "an unmatched Lark row lands in the panel");
    const report = await seedNow(database, state, [{ contactId: "c-ann", status: "paused" }, { contactId: "c-bo", status: "onboarding" }, { contactId: "c-cy", status: "completed" }]);
    assert.deepEqual([report.added, report.refreshed, report.alreadyAdded, report.skipped], [3, 0, [], 1]);
    assert.deepEqual(await statuses(database), { "c-ann": "paused", "c-bo": "onboarding", "c-cy": "completed" });
    assert.deepEqual(await openPauses(database), { "c-ann": "Imported (Lark)" });
    const [seedAudit] = await audits(database, "players.seed");
    assert.deepEqual([seedAudit.actor_user_id, seedAudit.affected_user_id, seedAudit.metadata.added, (seedAudit.metadata.addedIds as string[]).sort(), seedAudit.metadata.applyId], ["admin-1", "admin-1", 3, ["c-ann", "c-bo", "c-cy"], report.applyId]);
    assert.equal(await count(database, "player_seed"), 1);

    // GHL changes: Ann is now completed there and renamed, Bo leaves every list (no tags). A later import keeps both statuses and refreshes them.
    state.contacts[0] = person("c-ann", "Ann", "Renamed", { tags: COMPLETED });
    state.contacts[1] = person("c-bo", "Bo", "Two", { email: "bo.new@example.test", position: "GK" });
    const later = await previewImport(config, database), row = (id: string) => later.rows.find(entry => entry.contactId === id)!;
    assert.deepEqual([row("c-ann").action, row("c-ann").currentStatus, row("c-bo").action, row("c-bo").warnings, row("c-cy").action, row("c-hal").action], ["refresh", "paused", "refresh", ["not_in_list"], "no_change", "skip"]);
    // A skipped contact is included with the admin's status.
    const second = await applyImport(config, database, ADMIN, { seed: false, newRows: [{ contactId: "c-hal", status: "active" }], refreshIds: ["c-ann", "c-bo"] });
    assert.deepEqual([second.added, second.refreshed], [1, 2]);
    assert.deepEqual(await statuses(database), { "c-ann": "paused", "c-bo": "onboarding", "c-cy": "completed", "c-hal": "active" });
    const ann = await database.prepare("SELECT last_name, list_json FROM player_contacts WHERE contact_id = 'c-ann'").first<{ last_name: string; list_json: string }>();
    assert.equal(ann?.last_name, "Renamed");
    assert.equal((JSON.parse(String(ann?.list_json)) as { name: string }).name, "Ann Renamed");
    const bo = await database.prepare("SELECT email, list_json FROM player_contacts WHERE contact_id = 'c-bo'").first<{ email: string; list_json: string }>();
    assert.deepEqual([bo?.email, (JSON.parse(String(bo?.list_json)) as { positions: string[] }).positions], ["bo.new@example.test", ["GK"]]);
    assert.deepEqual(await openPauses(database), { "c-ann": "Imported (Lark)" }, "an import never opens or closes an existing player's pause");
    const [importAudit] = await audits(database, "players.import");
    assert.deepEqual([importAudit.metadata.added, importAudit.metadata.addedIds, importAudit.metadata.refreshed, importAudit.metadata.requestedNew], [1, ["c-hal"], 2, 1]);

    // The same choices again: nothing added, the new row is reported as already added and keeps its status.
    const again = await applyImport(config, database, ADMIN, { seed: false, newRows: [{ contactId: "c-hal", status: "completed" }], refreshIds: [] });
    assert.deepEqual([again.added, again.alreadyAdded], [0, ["c-hal"]]);
    assert.equal((await statuses(database))["c-hal"], "active");
    assert.equal((await previewImport(config, database)).rows.filter(entry => entry.action === "new").length, 0, "a preview after the apply has nothing new");
    assert.deepEqual(writes(state), []);
  } finally { await proxy.dispose(); }
});

test("pauses: a paused add keeps an open portal pause and its reason; a non-paused add closes one; a row added by someone else gets no pause change", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = fakeGhl([person("c-p", "Pat", "Paused", { tags: ACTIVE }), person("c-q", "Quin", "Open", { tags: ACTIVE }), person("c-r", "Ray", "Race", { tags: ACTIVE }), person("c-s", "Sam", "New", { tags: ACTIVE, ps: "Pause" })]);
    await portalPause(database, "c-p", "Portal reason");
    await portalPause(database, "c-q", "Old pause");
    await portalPause(database, "c-r", "Race pause");
    // Someone else adds Ray between this admin's preview and apply.
    await database.prepare("INSERT INTO player_contacts(contact_id,status,added_by,created_at,updated_at) VALUES ('c-r','paused','other-apply','t','t')").run();
    const report = await seedNow(database, state, [{ contactId: "c-p", status: "paused" }, { contactId: "c-q", status: "active" }, { contactId: "c-r", status: "active" }, { contactId: "c-s", status: "paused" }]);
    assert.deepEqual([report.added, report.alreadyAdded], [3, ["c-r"]]);
    assert.deepEqual(await openPauses(database), { "c-p": "Portal reason", "c-r": "Race pause", "c-s": "Imported (Lark)" });
    assert.equal((await statuses(database))["c-r"], "paused", "already added: its status is kept");
    const closed = await database.prepare("SELECT resumed_by_user_id FROM player_pause WHERE contact_id = 'c-q'").first<{ resumed_by_user_id: string }>();
    assert.equal(closed?.resumed_by_user_id, "admin-1");
  } finally { await proxy.dispose(); }
});

test("a failing statement rolls the whole apply back, the seed marker included, and a retry succeeds", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = fakeGhl([person("c1", "Ann", "One", { tags: ACTIVE }), person("c2", "Bo", "Two", { tags: ACTIVE, ps: "Pause" })]);
    const broken = new Proxy(database, { get: (target, key) => key === "batch"
      ? (statements: D1PreparedStatement[]) => target.batch([...statements.slice(0, -1), target.prepare("INSERT INTO no_such_table VALUES (1)"), statements.at(-1)!])
      : (Reflect.get(target, key) as (...args: unknown[]) => unknown).bind(target) });
    const rows: ApplyRequest["newRows"] = [{ contactId: "c1", status: "active" }, { contactId: "c2", status: "paused" }];
    assert.equal((await fail(applyImport(configFor(state), broken, ADMIN, { seed: true, newRows: rows, refreshIds: [] }))).status, 500);
    assert.equal(await count(database, "player_seed") + await count(database, "player_contacts") + await count(database, "player_pause") + await count(database, "audit_events"), 0);
    const retry = await seedNow(database, state, rows);
    assert.equal(retry.added, 2);
    assert.equal(await count(database, "player_seed"), 1);
  } finally { await proxy.dispose(); }
});

test("two seed applies at once: both pass the seed check, one batch wins, the other hits the marker's primary key, gets 409 and writes nothing", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = fakeGhl([person("c1", "Ann", "One", { tags: ACTIVE }), person("c2", "Bo", "Two", { tags: ONBOARDING })]);
    // A latch: no batch runs until both applies have reached it, so both seed-state checks have passed and only the primary key can stop the second.
    let arrived = 0, release!: () => void;
    const bothThere = new Promise<void>(resolve => { release = resolve; });
    const latched = new Proxy(database, { get: (target, key) => key === "batch"
      ? async (statements: D1PreparedStatement[]) => { if (++arrived === 2) release(); await bothThere; return target.batch(statements); }
      : (Reflect.get(target, key) as (...args: unknown[]) => unknown).bind(target) });
    const seedWith = (newRows: ApplyRequest["newRows"]) => applyImport(configFor(state), latched, ADMIN, { seed: true, newRows, refreshIds: [] });
    const outcomes = await Promise.allSettled([seedWith([{ contactId: "c1", status: "active" }]), seedWith([{ contactId: "c2", status: "onboarding" }])]);
    // At least 2: the winner then writes `ghl_fields` and the copies in batches of their own (plan 0084).
    assert.ok(arrived >= 2, "both reached the batch");
    assert.deepEqual(outcomes.map(outcome => outcome.status).sort(), ["fulfilled", "rejected"]);
    const refused = (outcomes.find(outcome => outcome.status === "rejected") as PromiseRejectedResult).reason as ImportError;
    assert.deepEqual([refused.status, refused.message], [409, SEED_RACE], "the primary-key path, not the seed-state check");
    assert.equal(await count(database, "player_seed"), 1);
    assert.equal(await count(database, "audit_events WHERE action = 'players.seed'"), 1);
    assert.equal(await count(database, "player_contacts"), 1, "the loser's row rolled back");
  } finally { await proxy.dispose(); }
});

test("an apply whose rows are too large to bind refuses with 413 before the batch and writes nothing", async () => {
  const { proxy, database } = await importWorld();
  try {
    const long = "x".repeat(20_000);
    const state = fakeGhl(Array.from({ length: 50 }, (_, index) => person(`c${index}`, long, `N${index}`, { tags: ACTIVE })));
    const error = await fail(seedNow(database, state, state.contacts.map(contact => ({ contactId: contact.id, status: "active" as const }))));
    assert.deepEqual([error.status, /too large/.test(error.message)], [413, true]);
    assert.ok(50 * 2 * long.length > APPLY_JSON_LIMIT, "each row carries the name twice (columns and list), so 50 rows pass the limit");
    assert.equal(await count(database, "player_seed") + await count(database, "player_contacts") + await count(database, "audit_events"), 0);
    assert.equal((await seedNow(database, state, state.contacts.slice(0, 10).map(contact => ({ contactId: contact.id, status: "active" as const })))).added, 10, "fewer rows go through");
  } finally { await proxy.dispose(); }
});

test("an incomplete GHL read refuses the preview and the apply, even when the raw row count equals the total; no seed marker is written", async () => {
  const { proxy, database } = await importWorld();
  try {
    const contacts = Array.from({ length: 150 }, (_, index) => person(`c${index}`, "Player", `N${index}`, { tags: ACTIVE }));
    const state = fakeGhl(contacts), config = configFor(state);
    // Page 2 repeats a contact of page 1 instead of the Lark-matched c149: 150 rows read, 149 distinct.
    state.pages = (page, rows) => page === 2 ? [...rows.slice(0, -1), contacts[0]] : rows;
    const lark = seedLark([{ tab: "apc", name: "Player N149", status: "completed" }], [{ contactId: "c149", firstName: "Player", lastName: "N149" }]);
    assert.equal((await fail(previewImport(config, database, lark))).status, 503);
    assert.equal((await fail(seedNow(database, state, [{ contactId: "c1", status: "active" }]))).status, 503);
    state.pages = undefined; state.total = 151;
    assert.equal((await fail(previewImport(config, database, lark))).status, 503, "fewer distinct ids than the total");
    // GHL leaving the total out would stop the read after page 1 (100 of 150) and pass the distinct-id check: refused instead.
    state.total = undefined; state.omitTotal = true;
    assert.equal((await fail(previewImport(config, database, lark))).status, 503, "no total");
    assert.equal((await fail(seedNow(database, state, [{ contactId: "c1", status: "active" }]))).status, 503, "no total on apply");
    assert.equal(await count(database, "player_seed") + await count(database, "player_contacts"), 0);
  } finally { await proxy.dispose(); }
});

test("a contact of another type that GHL's filter lets through is not read as a player", async () => {
  const { proxy, database } = await importWorld();
  try {
    const player = person("p1", "Real", "Player", { tags: ACTIVE }), parent = person("x1", "A", "Parent", { tags: ACTIVE, type: "lead" });
    const state = fakeGhl([player]);
    state.pages = (_page, rows) => [...rows, parent]; state.total = 2;
    const preview = await previewImport(configFor(state), database, seedLark([], []));
    assert.deepEqual(preview.rows.map(row => row.contactId), ["p1"]);
  } finally { await proxy.dispose(); }
});

test("more than 100 contacts (the D1 parameter limit) preview and apply in one batch; a selected contact missing from the fresh read refuses the apply", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = fakeGhl(Array.from({ length: 260 }, (_, index) => person(`c${String(index).padStart(3, "0")}`, "Player", `N${index}`, { tags: index % 2 ? ACTIVE : ONBOARDING })));
    const config = configFor(state), preview = await previewImport(config, database, seedLark([], []));
    assert.equal(preview.rows.length, 260);
    assert.equal(state.calls.filter(call => call.path === "/contacts/search").length, 3, "three pages of 100");
    assert.deepEqual(state.calls.find(call => call.path === "/contacts/search")?.body?.sort, [{ field: "dateAdded", direction: "asc" }], "a stable sort");
    const newRows = preview.rows.map(row => ({ contactId: row.contactId, status: row.proposedStatus! }));
    const gone = state.contacts.pop()!;
    assert.equal((await fail(seedNow(database, state, newRows))).status, 409);
    assert.equal(await count(database, "player_seed"), 0);
    state.contacts.push(gone);
    assert.equal((await seedNow(database, state, newRows)).added, 260);
    assert.equal(await count(database, "player_contacts WHERE status = 'active'"), 130);
    assert.equal((await audits(database, "players.seed"))[0].metadata.added, 260);
  } finally { await proxy.dispose(); }
});

test("routes: 401 signed out, 403 for staff and cross-origin, staging allowed (owner decision 3), 400 for an id both new and refreshed, 503 when GHL refuses the token", async () => {
  const { proxy, database, files } = await importWorld();
  try {
    ghl = fakeGhl([person("c1", "Ann", "One", { tags: ACTIVE })]);
    await withBindings(database, files, async () => {
      const admin = await cookieFor(database, "admin-1"), staff = await cookieFor(database, "staff-1");
      const lark = seedLark([], [{ contactId: "c1", firstName: "Ann", lastName: "One" }]);
      assert.equal((await previewRoute(routeRequest("/api/players/import/preview", { lark }))).status, 401);
      assert.equal((await previewRoute(routeRequest("/api/players/import/preview", { lark }, staff))).status, 403);
      assert.equal((await importState(routeRequest("/api/players/import", undefined, staff, "GET"))).status, 403);
      assert.equal((await previewRoute(routeRequest("/api/players/import/preview", { lark }, admin, "POST", "https://evil.test"))).status, 403);
      assert.equal((await applyRoute(routeRequest("/api/players/import/apply", { seed: true, newRows: [{ contactId: "c1", status: "active" }], refreshIds: ["c1"] }, admin))).status, 400);
      assert.equal((await applyRoute(routeRequest("/api/players/import/apply", { seed: true, newRows: [], refreshIds: [], extra: 1 }, admin))).status, 400);
      const state = await (await importState(routeRequest("/api/players/import", undefined, admin, "GET"))).json() as { seeded: boolean };
      assert.deepEqual(state, { seeded: false, seed: null });
      ghl.failSearch = 401;
      const denied = await previewRoute(routeRequest("/api/players/import/preview", { lark }, admin));
      assert.equal(denied.status, 503);
      assert.doesNotMatch(await denied.text(), /upstream/);
      ghl.failSearch = undefined;
      const preview = await previewRoute(routeRequest("/api/players/import/preview", { lark }, admin));
      assert.equal(preview.status, 200);
      assert.equal(((await preview.json()) as ImportPreview).rows[0].proposedStatus, "active");
      const applied = await applyRoute(routeRequest("/api/players/import/apply", { seed: true, newRows: [{ contactId: "c1", status: "active" }], refreshIds: [] }, admin));
      assert.equal(applied.status, 200);
      const after = await (await importState(routeRequest("/api/players/import", undefined, admin, "GET"))).json() as { seeded: boolean; seed: { appliedBy: string } };
      assert.deepEqual([after.seeded, after.seed.appliedBy], [true, "admin-1 name"]);
    });
    ghl.contacts.push(person("c2", "Ben", "Two", { tags: ACTIVE }));
    await withBindings(database, files, async () => {
      const admin = await cookieFor(database, "admin-1"), staff = await cookieFor(database, "staff-1");
      assert.equal((await previewRoute(routeRequest("/api/players/import/preview", {}, staff))).status, 403, "staff are refused on staging too");
      assert.equal((await previewRoute(routeRequest("/api/players/import/preview", {}, admin, "POST", "https://evil.test"))).status, 403, "cross-origin is refused on staging too");
      const preview = await previewRoute(routeRequest("/api/players/import/preview", {}, admin));
      assert.equal(preview.status, 200, "imports run on staging (owner decision 3)");
      assert.deepEqual(((await preview.json()) as ImportPreview).rows.filter(row => row.action === "new").map(row => row.contactId), ["c2"]);
      const applied = await applyRoute(routeRequest("/api/players/import/apply", { seed: false, newRows: [{ contactId: "c2", status: "active" }], refreshIds: [] }, admin));
      assert.equal(applied.status, 200);
      assert.equal(await count(database, "player_contacts"), 2);
      assert.deepEqual(Object.keys(await (await importState(routeRequest("/api/players/import", undefined, admin, "GET"))).json() as object), ["seeded", "seed"], "no staging flag in the page state");
    }, { APP_ENV: "staging", BETTER_AUTH_SECRET: TEST_SECRET });
    assert.deepEqual(writes(ghl), []);
  } finally { await proxy.dispose(); }
});

test("the local GHL stub answers the import's reads: the search with its type filter, query and pages, and the duplicate search; writes are refused", () => {
  const options = { contactId: "local-video-player", email: "player@example.test", name: "Local Player", cvUrl: "", videoUrl: "", contacts: stubRoster(120) };
  const search = (body: Record<string, unknown>) => ghlStubAnswer("POST", "/contacts/search", options, JSON.stringify(body)).body as { contacts: { id: string; type: string }[]; total: number };
  const players = search({ page: 2, pageLimit: 100, filters: [{ field: "type", operator: "eq", value: "customer" }] });
  assert.deepEqual([players.total, players.contacts.length], [121, 21], "the main contact and 120 made-up players; the parent is another type");
  const byEmail = search({ page: 1, pageLimit: 100, query: "player@example.test", filters: [{ field: "type", operator: "eq", value: "customer" }] });
  assert.deepEqual(byEmail.contacts.map(contact => contact.id), ["local-video-player"]);
  assert.deepEqual((ghlStubAnswer("GET", "/contacts/search/duplicate?locationId=x&email=PLAYER%40example.test", options).body as { contact: { id: string } }).contact.id, "local-video-player");
  assert.deepEqual(ghlStubAnswer("GET", "/contacts/search/duplicate?email=nobody%40example.test", options), { status: 200, body: { contact: null } });
  assert.equal((ghlStubAnswer("GET", "/contacts/local-parent", options).body as { contact: { type: string } }).contact.type, "lead");
  assert.equal(ghlStubAnswer("POST", "/contacts/", options, "{}").status, 405);
  assert.equal(ghlStubAnswer("POST", "/contacts/upsert", options, "{}").status, 405);
});
