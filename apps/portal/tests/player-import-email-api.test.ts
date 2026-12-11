import assert from "node:assert/strict";
import test from "node:test";
import { POST as applyRoute } from "../src/app/api/players/import/email/apply/route";
import { POST as previewRoute } from "../src/app/api/players/import/email/preview/route";
import { ImportError } from "../src/server/player-import";
import { EMAIL_NO_CONTACT as NO_CONTACT, EMAIL_OTHER_TYPE as OTHER_TYPE } from "../src/lib/player-import";
import { applyEmailImport, previewEmailImport } from "../src/server/player-import-email";
import { ACTIVE, audits, configFor, cookieFor, count, fakeGhl, ghlFetch, importWorld, openPauses, person, portalPause, routeRequest, statuses, withBindings } from "./player-import-fixtures";
import type { FakeGhl } from "./player-import-fixtures";
import { TEST_SECRET } from "./portal-db";

/* Plan 0083 decision 14: import by email, through the service and the routes, with a local D1 and a fake GHL. Every email is made up. */
const ADMIN = { id: "admin-1" };
const seeded = (database: D1Database) => database.prepare("INSERT INTO player_seed (id, apply_id, applied_by, applied_at) VALUES (1, 'seed-apply', 'admin-1', 't')").run();
const fail = (promise: Promise<unknown>) => promise.then(() => assert.fail("expected a refusal"), (error: unknown) => error as ImportError);
const ids = (preview: { matches: { contactId: string }[] }) => preview.matches.map(match => match.contactId);
const writes = (state: FakeGhl) => state.calls.filter(call => !(call.method === "GET" || (call.method === "POST" && call.path === "/contacts/search")));

let ghl: FakeGhl = fakeGhl();
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = ((input: unknown, init?: RequestInit) => ghlFetch(ghl)(input as string, init)) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

test("finding: none, another type only, a parent never picked, two players listed, mixed case, past the first page, and the duplicate search's player", async () => {
  const { proxy, database } = await importWorld();
  try {
    await seeded(database);
    const parent = person("p-mum", "Mum", "Parent", { type: "lead", email: "kid@example.test" }), kid = person("c-kid", "Kid", "Player", { email: "Kid@Example.TEST" });
    const state = fakeGhl([parent, kid, person("c-twin1", "Tw", "One", { email: "twins@example.test" }), person("c-twin2", "Tw", "Two", { email: "twins@example.test" }), person("p-only", "Only", "Lead", { type: "lead", email: "lead@example.test" })]);
    const config = configFor(state);
    assert.deepEqual(await previewEmailImport(config, database, "nobody@example.test"), { matches: [], outcome: "none" });
    assert.deepEqual(await previewEmailImport(config, database, "lead@example.test"), { matches: [], outcome: "other_type" });
    assert.match(OTHER_TYPE, /change its type in GHL/); assert.match(NO_CONTACT, /No GHL contact/);
    const kidPreview = await previewEmailImport(config, database, "KID@example.test ");
    assert.deepEqual(ids(kidPreview), ["c-kid"], "the player, never the parent, and the mixed-case GHL email matches");
    // Issue #532 decision 3: no status is proposed from GHL, so a match has no ghlStatus at all.
    assert.deepEqual(["ghlStatus" in kidPreview.matches[0], kidPreview.matches[0].currentStatus, kidPreview.matches[0].tags], [false, null, []]);
    assert.deepEqual(ids(await previewEmailImport(config, database, "twins@example.test")), ["c-twin1", "c-twin2"]);

    // The search misses a player the duplicate search finds: it is used as the match.
    state.pages = () => []; state.total = 0;
    assert.deepEqual(ids(await previewEmailImport(config, database, "twins@example.test")), ["c-twin1"]);
    state.pages = undefined; state.total = undefined;

    // An exact match past the first 100 fuzzy results is found, even though the duplicate search would return a parent.
    state.contacts = [person("p-far", "Far", "Parent", { type: "lead", email: "far@example.test" }), ...Array.from({ length: 140 }, (_, index) => person(`c-fuzzy${index}`, "Fuzzy", `N${index}`, { email: `far${index}@example.test` })), person("c-far", "Far", "Player", { email: "far@example.test" })];
    assert.deepEqual(ids(await previewEmailImport(config, database, "far@example.test")), ["c-far"]);
    assert.equal(state.calls.filter(call => call.path.startsWith("/contacts/search/duplicate")).length, 3, "only none, other type and the missed player asked the duplicate search");
    assert.equal(await count(database, "player_contacts"), 0, "finding writes nothing");
    assert.deepEqual(writes(state), []);
  } finally { await proxy.dispose(); }
});

test("adding: a contact with no player tags gets the admin's status; the picked twin is added; a paused add opens 'Imported (email)' or keeps a portal pause; a non-paused add closes one", async () => {
  const { proxy, database } = await importWorld();
  try {
    await seeded(database);
    const state = fakeGhl([person("c-kid", "Kid", "Player"), person("c-twin1", "Tw", "One", { email: "twins@example.test" }), person("c-twin2", "Tw", "Two", { email: "twins@example.test" }), person("c-kept", "Kept", "Pause"), person("c-open", "Open", "Pause")]);
    const config = configFor(state);
    assert.deepEqual(await applyEmailImport(config, database, ADMIN, { contactId: "c-kid", status: "paused" }), { contactId: "c-kid", name: "Kid Player", outcome: "added", status: "paused", message: "Kid Player was added to Paused." });
    assert.equal((await applyEmailImport(config, database, ADMIN, { contactId: "c-twin2", status: "active" })).outcome, "added");
    await portalPause(database, "c-kept", "Portal reason");
    await portalPause(database, "c-open", "Old");
    await applyEmailImport(config, database, ADMIN, { contactId: "c-kept", status: "paused" });
    await applyEmailImport(config, database, ADMIN, { contactId: "c-open", status: "completed" });
    assert.deepEqual(await statuses(database), { "c-kept": "paused", "c-kid": "paused", "c-open": "completed", "c-twin2": "active" });
    assert.deepEqual(await openPauses(database), { "c-kept": "Portal reason", "c-kid": "Imported (email)" });
    const [first] = await audits(database, "players.import_email");
    assert.deepEqual([first.actor_user_id, first.affected_user_id, first.metadata], ["admin-1", "admin-1", { contactId: "c-kid", status: "paused", outcome: "added" }]);
    assert.equal(await count(database, "audit_events WHERE action = 'players.import_email'"), 4);
    assert.deepEqual(writes(state), []);
  } finally { await proxy.dispose(); }
});

test("an existing player is only refreshed; added before the D1 read: refreshed with the chosen status ignored; added between the read and the batch: already added, no refresh", async () => {
  const { proxy, database } = await importWorld();
  try {
    await seeded(database);
    const state = fakeGhl([person("c-old", "Old", "Renamed", { tags: ACTIVE }), person("c-race", "Race", "Player")]), config = configFor(state);
    await database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,status,added_by,created_at,updated_at) VALUES ('c-old','Old','Name','completed','sync-1','t','t')").run();
    await portalPause(database, "c-old", "Portal reason");
    const refreshed = await applyEmailImport(config, database, ADMIN, { contactId: "c-old" });
    assert.deepEqual([refreshed.outcome, refreshed.status, refreshed.message], ["refreshed", "completed", "Old Renamed was refreshed. Status kept as Completed."]);
    const raced = await applyEmailImport(config, database, ADMIN, { contactId: "c-old", status: "active" });
    assert.deepEqual([raced.outcome, raced.status, raced.message], ["refreshed", "completed", "Already a player: refreshed, status kept as Completed."]);
    assert.equal((await database.prepare("SELECT last_name FROM player_contacts WHERE contact_id = 'c-old'").first<{ last_name: string }>())?.last_name, "Renamed");
    assert.deepEqual(await openPauses(database), { "c-old": "Portal reason" }, "no pause change for an existing player");

    // Someone adds the contact after this apply's D1 read and before its batch: the INSERT changes nothing.
    const sneaky = new Proxy(database, { get: (target, key) => key === "batch"
      ? async (statements: D1PreparedStatement[]) => { await target.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,status,added_by,created_at,updated_at) VALUES ('c-race','Before','Us','onboarding','other','t','t')").run(); return target.batch(statements); }
      : (Reflect.get(target, key) as (...args: unknown[]) => unknown).bind(target) });
    await portalPause(database, "c-race", "Race reason");
    const already = await applyEmailImport(config, sneaky, ADMIN, { contactId: "c-race", status: "active" });
    assert.deepEqual([already.outcome, already.status], ["already_added", "onboarding"]);
    assert.equal((await database.prepare("SELECT first_name FROM player_contacts WHERE contact_id = 'c-race'").first<{ first_name: string }>())?.first_name, "Before", "no refresh");
    assert.equal((await openPauses(database))["c-race"], "Race reason", "no pause change");
    assert.equal((await audits(database, "players.import_email")).at(-1)?.metadata.outcome, "already_added");
  } finally { await proxy.dispose(); }
});

test("refusals: 409 before the seed, 400 for a new contact without a status, 409 when the type changed since the preview; nothing written", async () => {
  const { proxy, database } = await importWorld();
  try {
    const state = fakeGhl([person("c-kid", "Kid", "Player")]), config = configFor(state);
    assert.equal((await fail(previewEmailImport(config, database, "c-kid@example.test"))).status, 409);
    assert.equal((await fail(applyEmailImport(config, database, ADMIN, { contactId: "c-kid", status: "active" }))).status, 409);
    await seeded(database);
    assert.equal((await fail(applyEmailImport(config, database, ADMIN, { contactId: "c-kid" }))).status, 400);
    assert.deepEqual(ids(await previewEmailImport(config, database, "c-kid@example.test")), ["c-kid"]);
    state.contacts[0] = { ...state.contacts[0], type: "lead" };
    assert.equal((await fail(applyEmailImport(config, database, ADMIN, { contactId: "c-kid", status: "active" }))).status, 409);
    assert.equal(await count(database, "player_contacts") + await count(database, "audit_events"), 0);
  } finally { await proxy.dispose(); }
});

test("routes: 401 signed out, 403 for staff, staging allowed (owner decision 3), 400 for a bad email, 503 when GHL refuses the token on preview and apply", async () => {
  const { proxy, database, files } = await importWorld();
  try {
    await seeded(database);
    ghl = fakeGhl([person("c-kid", "Kid", "Player"), person("c-two", "Two", "Player")]);
    await withBindings(database, files, async () => {
      const admin = await cookieFor(database, "admin-1"), staff = await cookieFor(database, "staff-1");
      assert.equal((await previewRoute(routeRequest("/api/players/import/email/preview", { email: "c-kid@example.test" }))).status, 401);
      assert.equal((await applyRoute(routeRequest("/api/players/import/email/apply", { contactId: "c-kid", status: "active" }, staff))).status, 403);
      assert.equal((await previewRoute(routeRequest("/api/players/import/email/preview", { email: "not-an-email" }, admin))).status, 400);
      const found = await previewRoute(routeRequest("/api/players/import/email/preview", { email: " C-KID@example.test " }, admin));
      assert.deepEqual(((await found.json()) as { matches: { contactId: string }[] }).matches.map(match => match.contactId), ["c-kid"]);
      ghl.fail = 403;
      for (const response of [await previewRoute(routeRequest("/api/players/import/email/preview", { email: "c-kid@example.test" }, admin)), await applyRoute(routeRequest("/api/players/import/email/apply", { contactId: "c-kid", status: "active" }, admin))]) {
        assert.equal(response.status, 503);
        assert.match(await response.text(), /token/);
      }
      ghl.fail = undefined;
      const added = await applyRoute(routeRequest("/api/players/import/email/apply", { contactId: "c-kid", status: "active" }, admin));
      assert.equal(added.status, 200);
    });
    await withBindings(database, files, async () => {
      const admin = await cookieFor(database, "admin-1"), staff = await cookieFor(database, "staff-1");
      assert.equal((await applyRoute(routeRequest("/api/players/import/email/apply", { contactId: "c-two", status: "active" }, staff))).status, 403, "staff are refused on staging too");
      const found = await previewRoute(routeRequest("/api/players/import/email/preview", { email: "c-two@example.test" }, admin));
      assert.equal(found.status, 200, "import by email runs on staging (owner decision 3)");
      assert.deepEqual(((await found.json()) as { matches: { contactId: string }[] }).matches.map(match => match.contactId), ["c-two"]);
      assert.equal((await applyRoute(routeRequest("/api/players/import/email/apply", { contactId: "c-two", status: "active" }, admin))).status, 200);
      assert.equal(await count(database, "player_contacts"), 2);
    }, { APP_ENV: "staging", BETTER_AUTH_SECRET: TEST_SECRET });
    assert.deepEqual(writes(ghl), []);
  } finally { await proxy.dispose(); }
});
