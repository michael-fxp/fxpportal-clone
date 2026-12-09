import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ghlStubAnswer, STUB_FIELDS, stubRoster } from "../scripts/verify/ghl-read-stub-answer";
import { POST as refreshRoute } from "../src/app/api/players/[id]/refresh/route";
import { GET as listRoute } from "../src/app/api/players/route";
import { resetFieldCache } from "../src/server/ghl";
import { COPY_JSON_LIMIT } from "../src/server/ghl-copy";
import { resolveOwnContact } from "../src/server/own-contact";
import { getOwnPlayerDetail, getPlayerDetail } from "../src/server/player-detail";
import { applyImport, previewImport } from "../src/server/player-import";
import { applyEmailImport } from "../src/server/player-import-email";
import { runSync } from "../src/server/player-sync";
import { ACTIVE, configFor, cookieFor, COMPLETED, count, fakeGhl, ghlFetch, importWorld, openPauses, person, portalPause, routeRequest, statuses, withBindings } from "./player-import-fixtures";
import type { FakeContact, FakeGhl } from "./player-import-fixtures";
import { TEST_SECRET } from "./portal-db";

/*
 * Plan 0084: the D1 copy of every GHL contact field. The copy's writes (import, import by email, sync), Player Detail and the player's own-access gate reading it,
 * Refresh from GHL, and the list never carrying it. A local D1 and a fake GHL; every GHL call is recorded to prove only reads reach it. Names are made up.
 */
let ghl: FakeGhl = fakeGhl();
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = ((input: unknown, init?: RequestInit) => ghlFetch(ghl)(input as string, init)) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

const ADMIN = { id: "admin-1" };
const KEYED = [
  { id: "ps", name: "Program Status", fieldKey: "contact.program_status", dataType: "MULTIPLE_OPTIONS" },
  { id: "pp", name: "Primary Position", fieldKey: "contact.primary_position", dataType: "MULTIPLE_OPTIONS" },
  { id: "cv", name: "Approved CV Link", fieldKey: "contact.approved_cv_link", dataType: "TEXT" },
  { id: "notes", name: "Closer Meeting Notes", fieldKey: "contact.closer_meeting_notes", dataType: "LARGE_TEXT" },
];
const writes = (state: FakeGhl) => state.calls.filter(call => !(call.method === "GET" || (call.method === "POST" && call.path === "/contacts/search")));
/** A player-type contact with a custom notes field of `notes` characters (only in the copy, never in the list columns) and any extra standard fields. */
const withNotes = (contact: FakeContact, notes: number, extra: Record<string, unknown> = {}): FakeContact => ({ ...contact, ...extra, customFields: [...contact.customFields, { id: "notes", value: "n".repeat(notes) }] });
const keyedGhl = (contacts: FakeContact[]) => ({ ...fakeGhl(contacts), fields: KEYED });
const seedWith = (database: D1Database, state: FakeGhl, ids: string[], status: "active" | "paused" = "active") =>
  applyImport(configFor(state), database, ADMIN, { seed: true, newRows: ids.map(contactId => ({ contactId, status })), refreshIds: [] });
const row = (database: D1Database, id: string) => database.prepare("SELECT * FROM player_contacts WHERE contact_id = ?").bind(id).first<Record<string, unknown>>();
/** Fails the batch call number `fail` (1-based); the others run. */
const failingBatch = (database: D1Database, fail: number) => {
  let calls = 0;
  return new Proxy(database, { get: (target, key) => key === "batch"
    ? (statements: D1PreparedStatement[]) => (++calls === fail ? Promise.reject(new Error("D1 said no")) : target.batch(statements))
    : (Reflect.get(target, key) as (...args: unknown[]) => unknown).bind(target) });
};

test("the import apply writes every copy in byte-bounded chunks after its one-batch seed: over 1.8 MB completes, every added row has its copy and status", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = keyedGhl(Array.from({ length: 40 }, (_, index) => withNotes(person(`c${index}`, `First${index}`, "Last", { tags: ACTIVE }), 60_000)));
    assert.ok(40 * 60_000 > COPY_JSON_LIMIT, "the copies together pass one chunk");
    const report = await seedWith(database, state, state.contacts.map(contact => contact.id), "paused");
    assert.deepEqual([report.added, report.copied, report.copyTotal], [40, 40, 40]);
    assert.equal(await count(database, "player_contacts WHERE status = 'paused' AND contact_copied_at IS NOT NULL AND contact_json <> '{}'"), 40);
    const copy = JSON.parse(String((await row(database, "c3"))?.contact_json)) as { custom: Record<string, string>; firstName: string };
    assert.deepEqual([copy.firstName, copy.custom["contact.closer_meeting_notes"].length, copy.custom["contact.primary_position"]], ["First3", 60_000, "ST"]);
    assert.deepEqual((await database.prepare("SELECT id, field_key, name, data_type FROM ghl_fields ORDER BY id").all()).results.map(field => Object.values(field)),
      [["cv", "contact.approved_cv_link", "Approved CV Link", "TEXT"], ["notes", "contact.closer_meeting_notes", "Closer Meeting Notes", "LARGE_TEXT"], ["pp", "contact.primary_position", "Primary Position", "MULTIPLE_OPTIONS"], ["ps", "contact.program_status", "Program Status", "MULTIPLE_OPTIONS"]]);
    assert.equal(Object.keys(await openPauses(database)).length, 40, "the seed's pauses as before");
    assert.deepEqual(writes(state), []);
  } finally { await proxy.dispose(); }
});

test("a failed copy chunk keeps the seed, the rows, their statuses and pauses and the earlier chunks, and the report says how many were copied", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = keyedGhl(Array.from({ length: 40 }, (_, index) => withNotes(person(`c${index}`, `First${index}`, "Last", { tags: ACTIVE }), 60_000)));
    // Batch 1 is the seed, 2 is ghl_fields, 3 the first copy chunk, 4 the second.
    const report = await applyImport(configFor(state), failingBatch(database, 4), ADMIN, { seed: true, newRows: state.contacts.map(contact => ({ contactId: contact.id, status: "paused" })), refreshIds: [] });
    assert.equal(report.added, 40);
    assert.equal(report.copyTotal, 40);
    assert.ok(report.copied > 0 && report.copied < 40, `copied ${report.copied}`);
    assert.equal(await count(database, "player_seed"), 1);
    assert.equal(await count(database, "player_contacts WHERE status = 'paused'"), 40);
    assert.equal(await count(database, "player_contacts WHERE contact_copied_at IS NOT NULL"), report.copied);
    assert.equal(Object.keys(await openPauses(database)).length, 40);
    // Sync now fills the rest.
    const run = await runSync(database, "manual", async () => configFor(state));
    assert.deepEqual([run.status, run.refreshed], ["done", 40]);
    assert.equal(await count(database, "player_contacts WHERE contact_copied_at IS NULL"), 0);
  } finally { await proxy.dispose(); }
});

test("a later import's preview: only a custom field changed is refresh; only lastActivity, dateUpdated or followers changed is no change; no copy yet is refresh", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = keyedGhl([person("c1", "Ann", "One", { tags: ACTIVE }), person("c2", "Bo", "Two", { tags: ACTIVE }), person("c3", "Cy", "Three", { tags: ACTIVE })]);
    await seedWith(database, state, ["c1", "c2", "c3"]);
    const before = await previewImport(configFor(state), database);
    assert.deepEqual(before.rows.map(entry => [entry.contactId, entry.action]), [["c1", "no_change"], ["c2", "no_change"], ["c3", "no_change"]]);
    state.contacts[0] = { ...state.contacts[0], customFields: [...state.contacts[0].customFields, { id: "cv", value: "https://example.com/new-cv.pdf" }] };
    state.contacts[1] = { ...state.contacts[1], lastActivity: 1_762_000_000_000, dateUpdated: "2026-11-10T00:00:00Z", followers: ["u9"] } as FakeContact;
    await database.prepare("UPDATE player_contacts SET contact_json = '{}', contact_copied_at = NULL WHERE contact_id = 'c3'").run();
    const after = await previewImport(configFor(state), database), action = (id: string) => after.rows.find(entry => entry.contactId === id)?.action;
    assert.deepEqual([action("c1"), action("c2"), action("c3")], ["refresh", "no_change", "refresh"]);
    // Applying the refresh writes the copy; the status stays.
    const report = await applyImport(configFor(state), database, ADMIN, { seed: false, newRows: [], refreshIds: ["c1", "c3"] });
    assert.deepEqual([report.refreshed, report.copied, report.copyTotal], [2, 2, 2]);
    assert.match(String((await row(database, "c1"))?.contact_json), /new-cv\.pdf/);
    assert.ok((await row(database, "c3"))?.contact_copied_at);
    assert.deepEqual(await statuses(database), { c1: "active", c2: "active", c3: "active" });
  } finally { await proxy.dispose(); }
});

test("import by email writes the copy and ghl_fields in its one batch, for a new and for an existing player", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = keyedGhl([person("c1", "Ann", "One", { tags: ACTIVE })]);
    await seedWith(database, state, []);
    state.contacts.push(withNotes(person("c-new", "New", "Player"), 10));
    await applyEmailImport(configFor(state), database, ADMIN, { contactId: "c-new", status: "onboarding" });
    const added = await row(database, "c-new");
    assert.ok(added?.contact_copied_at);
    assert.equal((JSON.parse(String(added?.contact_json)) as { custom: Record<string, string> }).custom["contact.closer_meeting_notes"], "n".repeat(10));
    assert.equal(await count(database, "ghl_fields"), 4);
    state.contacts[1] = { ...state.contacts[1], lastName: "Renamed" };
    await applyEmailImport(configFor(state), database, ADMIN, { contactId: "c-new" });
    const refreshed = await row(database, "c-new");
    assert.deepEqual([refreshed?.last_name, refreshed?.status, (JSON.parse(String(refreshed?.contact_json)) as { lastName: string }).lastName], ["Renamed", "onboarding", "Renamed"]);
  } finally { await proxy.dispose(); }
});

test("sync: ghl_fields follows GHL (keys and types upserted, a field GHL dropped is deleted); refresh chunks by bytes and counts Refreshed", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = keyedGhl([person("c0", "Zero", "Seed", { tags: ACTIVE })]);
    await seedWith(database, state, ["c0"]);
    state.contacts.push(...Array.from({ length: 40 }, (_, index) => withNotes(person(`n${index}`, `New${index}`, "Player", { tags: ACTIVE }), 60_000)));
    // GHL drops the CV field and renames Primary Position (type changed too).
    state.fields = KEYED.filter(field => field.id !== "cv").map(field => (field.id === "pp" ? { ...field, name: "Main Position", dataType: "SINGLE_OPTIONS" } : field));
    resetFieldCache();
    const run = await runSync(database, "cron", async () => configFor(state));
    assert.deepEqual([run.status, run.added, run.refreshed], ["done", 40, 41]);
    assert.equal(await count(database, "player_contacts WHERE contact_copied_at IS NULL"), 0);
    const fields = (await database.prepare("SELECT id, name, data_type FROM ghl_fields ORDER BY id").all<{ id: string; name: string; data_type: string }>()).results;
    assert.deepEqual(fields.map(field => [field.id, field.name, field.data_type]), [["notes", "Closer Meeting Notes", "LARGE_TEXT"], ["pp", "Main Position", "SINGLE_OPTIONS"], ["ps", "Program Status", "MULTIPLE_OPTIONS"]]);
    assert.deepEqual(writes(state), []);
  } finally { await proxy.dispose(); }
});

test("sync: a failed refresh chunk ends the run failed (write_failed), keeps the earlier chunks and changes no status; the next run repairs and copies GHL's changed status", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = keyedGhl(Array.from({ length: 40 }, (_, index) => withNotes(person(`c${index}`, `First${index}`, "Old", { tags: ACTIVE }), 60_000)));
    await seedWith(database, state, state.contacts.map(contact => contact.id));
    await database.prepare("UPDATE player_contacts SET status = 'paused' WHERE contact_id = 'c0'").run();
    await portalPause(database, "c0", "Injured");
    state.contacts = state.contacts.map(contact => ({ ...contact, lastName: "New", tags: COMPLETED }));
    // Batch 1 is the add batch, 2 is ghl_fields, 3 the first refresh chunk, 4 the second.
    const run = await runSync(failingBatch(database, 4), "cron", async () => configFor(state));
    assert.deepEqual([run.status, run.error, run.added], ["failed", "write_failed", 0]);
    assert.ok(run.refreshed > 0 && run.refreshed < 40, `refreshed ${run.refreshed}`);
    assert.equal(await count(database, "player_contacts WHERE last_name = 'New'"), run.refreshed, "the first chunk stays");
    assert.equal((await row(database, "c0"))?.last_name, "New", "chunks run in order");
    assert.equal((await row(database, "c39"))?.last_name, "Old");
    assert.equal(await count(database, "player_contacts WHERE status = 'active'"), 39, "GHL says completed; no status changed");
    assert.deepEqual(await openPauses(database), { c0: "Injured" }, "the pause stays open");
    const next = await runSync(database, "cron", async () => configFor(state));
    assert.deepEqual([next.status, next.refreshed], ["done", 40]);
    assert.equal(await count(database, "player_contacts WHERE last_name = 'New'"), 40);
    // Issue #502: GHL moved every contact from Active to Completed since the seed, so the run that ends well copies it, the portal's Paused included (the pause closes).
    assert.equal(await count(database, "player_contacts WHERE status = 'completed'"), 40);
    assert.deepEqual(await openPauses(database), {}, "the pause closed with the copied status");
  } finally { await proxy.dispose(); }
});

test("Player Detail: with a copy no GHL call, even with GHL down; no row or no copy reads GHL live and stores nothing; an empty ghl_fields reads only the field list live", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = keyedGhl([{ ...person("c1", "Ann", "One", { tags: ACTIVE }), dateOfBirth: "2006-05-04", customFields: [{ id: "pp", value: ["CB (3/4)"] }, { id: "cv", value: "https://example.com/cv.pdf" }] }, person("c2", "Bo", "Two", { tags: ACTIVE })]);
    await seedWith(database, state, ["c1"]);
    const config = configFor(state);
    // No row: GHL live, nothing written.
    state.calls = [];
    const live = await getPlayerDetail(config, database, "c2");
    assert.equal(live?.copiedAt, null);
    assert.deepEqual([live?.player.name, live?.player.list], ["Bo Two", null]);
    assert.ok(state.calls.some(call => call.path === "/contacts/c2"));
    assert.equal(await count(database, "player_contacts"), 1, "nothing stored (decision 5)");
    // With a copy: the same profile as a live read, no GHL call at all, and still there with GHL failing.
    await database.prepare("UPDATE player_contacts SET contact_json = '{}', contact_copied_at = NULL WHERE contact_id = 'c1'").run();
    const fromGhl = await getPlayerDetail(config, database, "c1");
    assert.equal(fromGhl?.copiedAt, null, "a row with no copy is read live");
    assert.equal((await row(database, "c1"))?.contact_json, "{}", "and nothing is stored");
    await runSync(database, "manual", async () => config);
    state.calls = []; state.fail = 503;
    const stored = await getPlayerDetail(config, database, "c1");
    assert.deepEqual(state.calls, [], "no GHL call with a copy");
    assert.ok(stored?.copiedAt);
    assert.deepEqual(stored?.player, fromGhl?.player, "the same values as the live read (Acceptance 4)");
    assert.deepEqual([stored?.player.dateOfBirth, stored?.player.positions, stored?.player.cvUrl, stored?.player.list], ["2006-05-04", ["CB"], "https://example.com/cv.pdf", "active"]);
    // Empty ghl_fields: the field list is read live, the contact still comes from D1.
    state.fail = undefined; state.calls = [];
    await database.prepare("DELETE FROM ghl_fields").run();
    resetFieldCache();
    assert.deepEqual((await getPlayerDetail(config, database, "c1"))?.player, fromGhl?.player);
    assert.deepEqual(state.calls.map(call => call.path), ["/locations/loc/customFields?model=contact"], "only the field list (decision 9)");
  } finally { await proxy.dispose(); }
});

test("own-access gate: the stored email on the copy decides without a GHL call (mismatch included); with no copy GHL is read live", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = keyedGhl([person("c1", "Ann", "One", { tags: ACTIVE, email: "ann@example.test" })]);
    await seedWith(database, state, ["c1"]);
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES ('player-1','Ann','ann@example.test','player','active',1,NULL,0,0)").run();
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status,ghl_contact_id,player_account_id) VALUES ('s1','ann@example.test','{}','[]','approved','c1','player-1')").run();
    const account = { id: "player-1", email: "Ann@Example.test", name: "Ann" }, config = configFor(state);
    state.calls = [];
    const ready = await resolveOwnContact(config, database, account);
    assert.equal(ready.status, "ready");
    assert.ok(ready.status === "ready" && ready.copiedAt);
    assert.deepEqual(state.calls, [], "the copy, no GHL call");
    // The stored email changes (a sync after a GHL change): mismatch, still without GHL, whatever GHL says now.
    await database.prepare("UPDATE player_contacts SET contact_json = json_set(contact_json, '$.email', 'parent@example.test') WHERE contact_id = 'c1'").run();
    const logged: string[] = [], realWarn = console.warn;
    console.warn = (line: string) => { logged.push(line); };
    try { assert.deepEqual(await resolveOwnContact(config, database, account), { status: "mismatch" }); } finally { console.warn = realWarn; }
    assert.deepEqual(state.calls, []);
    // No copy: GHL live, as before plan 0084.
    await database.prepare("UPDATE player_contacts SET contact_json = '{}', contact_copied_at = NULL WHERE contact_id = 'c1'").run();
    const live = await resolveOwnContact(config, database, account);
    assert.deepEqual([live.status, live.status === "ready" && live.copiedAt], ["ready", null]);
    assert.ok(state.calls.some(call => call.path === "/contacts/c1"));
  } finally { await proxy.dispose(); }
});

test("own-access gate: a login with no submission resolves through player_account_contacts; the email check still refuses; a submission link wins", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = keyedGhl([person("c1", "Ann", "One", { tags: ACTIVE, email: "ann@example.test" }), person("c2", "Bo", "Two", { tags: ACTIVE, email: "ann@example.test" })]);
    await seedWith(database, state, ["c1", "c2"]);
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES ('player-1','Ann','ann@example.test','player','active',1,NULL,0,0)").run();
    const account = { id: "player-1", email: "ann@example.test", name: "Ann" }, config = configFor(state);
    const realWarn = console.warn;
    console.warn = () => {};
    try {
      assert.deepEqual(await resolveOwnContact(config, database, account), { status: "not_linked" });
      await database.prepare("INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES ('player-1','c1','admin-1')").run();
      const ready = await resolveOwnContact(config, database, account);
      assert.deepEqual([ready.status, ready.status === "ready" && ready.contactId], ["ready", "c1"]);
      // Home renders from GHL with no submissions at all.
      const home = await getOwnPlayerDetail(config, database, account);
      assert.equal(home.status, "ready");
      assert.ok(home.status === "ready" && home.detail.player.name.includes("Ann"));
      // The email check still applies to the stored link.
      await database.prepare("UPDATE player_contacts SET contact_json = json_set(contact_json, '$.email', 'parent@example.test') WHERE contact_id = 'c1'").run();
      assert.deepEqual(await resolveOwnContact(config, database, account), { status: "mismatch" });
      // A bad stored id is never sent to GHL.
      await database.prepare("UPDATE player_account_contacts SET contact_id = 'bad id/../x' WHERE account_id = 'player-1'").run();
      assert.deepEqual(await resolveOwnContact(config, database, account), { status: "not_ready" });
      // A linked submission takes precedence over the stored link.
      await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status,ghl_contact_id,player_account_id) VALUES ('s2','ann@example.test','{}','[]','approved','c2','player-1')").run();
      const viaSubmission = await resolveOwnContact(config, database, account);
      assert.deepEqual([viaSubmission.status, viaSubmission.status === "ready" && viaSubmission.contactId], ["ready", "c2"]);
    } finally { console.warn = realWarn; }
  } finally { await proxy.dispose(); }
});

test("Refresh from GHL: 401 signed out, 403 staff, closer, player and cross-origin, 404 without a row or a GHL player, 503 on a GHL failure; an admin's refresh rewrites the copy, never the status", async () => {
  const { proxy, database, files } = await importWorld();
  try {
    ghl = keyedGhl([person("c1", "Ann", "One", { tags: ACTIVE }), person("c-out", "Not", "Player", { tags: ACTIVE }), person("c-lead", "Lead", "Contact", { type: "lead" })]);
    await seedWith(database, ghl, ["c1"], "paused");
    await database.prepare("INSERT INTO player_contacts (contact_id, status, added_by, created_at, updated_at) VALUES ('c-lead', 'active', 'test', 't', 't')").run();
    for (const [id, role] of [["closer-1", "closer"], ["player-1", "player"]]) {
      await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,'active',1,NULL,0,0)").bind(id, id, `${id}@example.test`, role).run();
    }
    const refresh = (id: string, cookie = "", origin?: string) => refreshRoute(routeRequest(`/api/players/${id}/refresh`, {}, cookie, "POST", origin), { params: Promise.resolve({ id }) });
    await withBindings(database, files, async () => {
      const admin = await cookieFor(database, "admin-1");
      assert.equal((await refresh("c1")).status, 401);
      for (const user of ["staff-1", "closer-1", "player-1"]) assert.equal((await refresh("c1", await cookieFor(database, user))).status, 403, user);
      assert.equal((await refresh("c1", admin, "https://evil.test")).status, 403, "cross-origin");
      ghl.calls = [];
      const before = await row(database, "c1"), fieldsBefore = await count(database, "ghl_fields");
      // Not a player in D1 (GHL has it): 404, nothing stored. A D1 row whose contact is not of the player type in GHL: 404, row untouched.
      assert.equal((await refresh("c-out", admin)).status, 404);
      assert.equal(await count(database, "player_contacts WHERE contact_id = 'c-out'"), 0);
      const lead = await row(database, "c-lead");
      assert.equal((await refresh("c-lead", admin)).status, 404);
      assert.deepEqual(await row(database, "c-lead"), lead);
      assert.equal((await refresh("bad id!", admin)).status, 404);
      // GHL failing: 503, row untouched.
      ghl.fail = 500; resetFieldCache();
      const failed = await refresh("c1", admin);
      assert.equal(failed.status, 503);
      assert.match(((await failed.json()) as { error: string }).error, /nothing was changed/);
      assert.deepEqual(await row(database, "c1"), before);
      assert.equal(await count(database, "ghl_fields"), fieldsBefore);
      ghl.fail = undefined;
      // An admin's refresh: the new name and copy, the status and pause kept.
      ghl.contacts[0] = { ...ghl.contacts[0], lastName: "Renamed", tags: COMPLETED };
      const response = await refresh("c1", admin);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      const { copiedAt } = await response.json() as { copiedAt: string };
      const after = await row(database, "c1");
      assert.deepEqual([after?.last_name, after?.status, after?.contact_copied_at, after?.added_by], ["Renamed", "paused", copiedAt, before?.added_by]);
      assert.ok(copiedAt > String(before?.contact_copied_at));
      assert.match(String(after?.contact_json), /"lastName":"Renamed"/);
      assert.deepEqual(await openPauses(database), { c1: "Imported (Lark)" });
      assert.deepEqual(writes(ghl), [], "only reads reach GHL");
    });
    // Staging: GHL is read-only there; Refresh only reads, so it runs.
    await withBindings(database, files, async () => {
      const admin = await cookieFor(database, "admin-1");
      assert.equal((await refresh("c1", admin)).status, 200);
      assert.deepEqual(writes(ghl), []);
    }, { APP_ENV: "staging", BETTER_AUTH_SECRET: TEST_SECRET });
  } finally { await proxy.dispose(); }
});

test("the Players list never carries the copy: its SQL names no contact_json, its answer has no copied value; approvals never write player_contacts", async () => {
  const store = await readFile("src/server/players-store.ts", "utf8");
  assert.doesNotMatch(store, /contact_json|SELECT \*/);
  for (const file of ["src/server/player-approvals.ts", "src/server/player-approvals-runtime.ts"]) assert.doesNotMatch(await readFile(file, "utf8"), /player_contacts|contact_json/, file);
  const { proxy, database, files } = await importWorld();
  try {
    ghl = keyedGhl([withNotes(person("c1", "Ann", "One", { tags: ACTIVE }), 50)]);
    await seedWith(database, ghl, ["c1"]);
    assert.ok((await row(database, "c1"))?.contact_copied_at);
    await withBindings(database, files, async () => {
      const response = await listRoute(routeRequest("/api/players?tab=active", undefined, await cookieFor(database, "admin-1"), "GET"));
      assert.equal(response.status, 200);
      const text = await response.text();
      assert.match(text, /Ann One/);
      assert.doesNotMatch(text, /contact_json|closer_meeting_notes|nnnnnnnnnn/);
    });
  } finally { await proxy.dispose(); }
});

test("the local GHL stub (plan 0084): keyed, typed fields; both date-of-birth forms; closer notes that pass one chunk; a seed and Detail from the copy match a live read", async () => {
  const roster = stubRoster(12, 180_000), options = { contactId: "local-video-player", email: "player@example.test", name: "Local Player", cvUrl: "", videoUrl: "", contacts: roster };
  assert.ok(STUB_FIELDS.every(field => field.fieldKey.startsWith("contact.") && field.dataType));
  assert.deepEqual([...new Set(roster.map(contact => typeof contact.dateOfBirth))].sort(), ["number", "string"]);
  assert.ok(roster.reduce((sum, contact) => sum + (contact.notes?.length ?? 0), 0) > COPY_JSON_LIMIT);
  assert.deepEqual(stubRoster(2).map(contact => contact.notes), [undefined, undefined], "no notes unless asked");
  const stub = (async (input: unknown, init?: RequestInit) => {
    const answer = ghlStubAnswer(init?.method ?? "GET", String(input).slice("http://127.0.0.1:9".length), options, init?.body ? String(init.body) : undefined);
    return Response.json(answer.body, { status: answer.status });
  }) as typeof fetch;
  const config = { token: "t", locationId: "loc", contactType: "customer", baseUrl: "http://127.0.0.1:9", fetchImpl: stub };
  const { proxy, database } = await importWorld();
  try {
    const ids = roster.filter(contact => contact.tags.length).map(contact => contact.id);
    const report = await applyImport(config, database, ADMIN, { seed: true, newRows: ids.map(contactId => ({ contactId, status: "active" })), refreshIds: [] });
    assert.deepEqual([report.copied, report.copyTotal], [ids.length, ids.length]);
    for (const id of ["local-player-001", "local-player-002"]) {
      const stored = await getPlayerDetail(config, database, id);
      await database.prepare("UPDATE player_contacts SET contact_copied_at = NULL WHERE contact_id = ?").bind(id).run();
      const live = await getPlayerDetail(config, database, id);
      assert.ok(stored?.copiedAt && live?.copiedAt === null);
      assert.deepEqual(stored?.player, live?.player, id);
      assert.match(String(stored?.player.dateOfBirth), /^\d{4}-\d{2}-\d{2}$/);
    }
  } finally { await proxy.dispose(); }
});
