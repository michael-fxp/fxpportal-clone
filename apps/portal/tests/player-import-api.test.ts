import assert from "node:assert/strict";
import test from "node:test";
import { GET as importState } from "../src/app/api/players/import/route";
import { POST as applyRoute } from "../src/app/api/players/import/apply/route";
import { POST as previewRoute } from "../src/app/api/players/import/preview/route";
import type { ImportPreview, LarkInput } from "../src/lib/player-import";
import { APPLY_JSON_LIMIT, applyImport, ImportError, previewImport, SEED_PAUSE_REASON, SEED_RACE } from "../src/server/player-import";
import { ghlStubAnswer, stubRoster } from "../scripts/verify/ghl-read-stub-answer";
import { audits, cookieFor, configFor, count, fakeGhl, ghlFetch, importWorld, openPauses, portalPause, routeRequest, statuses, withBindings } from "./player-import-fixtures";
import type { FakeGhl } from "./player-import-fixtures";
import { TEST_SECRET } from "./portal-db";

/*
 * Plan 0083; issue #532: the seed from the workbook only, through its routes and its service, with a local D1 and a fake GHL. Every check reads the rows in D1 after
 * the call; the GHL calls are recorded to prove no player data is read from GHL (only the field list, while ghl_fields is empty). Names are made up; emails are @example.test.
 */
let ghl: FakeGhl = fakeGhl();
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = ((input: unknown, init?: RequestInit) => ghlFetch(ghl)(input as string, init)) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

const ADMIN = { id: "admin-1" };
/** The GHL field list the headers map to. */
const SEED_FIELDS = [
  { id: "ps", name: "Program Status", fieldKey: "contact.program_status" }, { id: "pp", name: "Primary Position", fieldKey: "contact.primary_position" },
  { id: "cvl", name: "CV Link", fieldKey: "contact.cv_link" }, { id: "pps", name: "Payment Status", fieldKey: "contact.payment_status" },
  { id: "tm", name: "Transfermarkt Link", fieldKey: "contact.transfermarkt_link" }, { id: "wk", name: "Weight (kg)", fieldKey: "contact.weight_kg" },
];
const HEADERS = ["Contact Id", "First Name", "Last Name", "Email", "Phone", "Date of Birth", "Tags", "Program Status", "Primary Position", "CV Link", "Payment Status", "Transfermarkt Link", "Weight (kg)", "Shoe Size"];
/** A Sheet1 contact as the browser sends it; the ID is a GHL-like ID. */
const contact = (id: string, first: string, last: string, values: Record<string, string> = {}): LarkInput["sheet1"][number] => ({
  contactId: id, firstName: first, lastName: last,
  values: { Email: `${first.toLowerCase()}@example.test`, Phone: "+63 917 000 0000", "Date of Birth": "Mar 04 2007", Tags: "pro_pathway", "Primary Position": "ST", "CV Link": `https://cv.example.test/${id}`, "Payment Status": "FULL", "Transfermarkt Link": "Profile: www.transfermarkt.com/p", "Weight (kg)": "75", "Shoe Size": "42", ...values },
});
const ANN = "aAnnAct0000000000001", BO = "aBoPaus0000000000002", CY = "aCyComp0000000000003", DEE = "aDeeOnb0000000000004", EVE = "aEveVsl0000000000005", FLO = "aFloOff0000000000006";
const SHEET1 = [contact(ANN, "Ann", "Act"), contact(BO, "Bo", "Paus", { "Program Status": "Pause" }), contact(CY, "Cy", "Comp", { Tags: "program_completed" }), contact(DEE, "Dee", "Onb"), contact(EVE, "Eve", "Vsl"), contact(FLO, "Flo", "Off")];
const LARK: LarkInput = { headers: HEADERS, sheet1: SHEET1, rows: [
  { tab: "apc", name: "Ann Act", status: "active", details: "Window: Single" }, { tab: "apc", name: "Bo Paus", status: "paused" }, { tab: "apc", name: "Cy Comp", status: "completed" },
  { tab: "onboarding", name: "Dee Onb", status: "onboarding", details: "Payment Status: FULL · CV Status: Pending" }, { tab: "onboarding", name: "Ann Act", status: "onboarding" },
  { tab: "onboarding", name: "Eve Vsl", status: "onboarding", vslOnly: true }, { tab: "onboarding", name: "Blank Status", status: null }, { tab: "apc", name: "Nobody Known", status: "active" },
] };
const ALL = [ANN, BO, CY, DEE, EVE];
const writes = (state: FakeGhl) => state.calls.filter(call => !(call.method === "GET" || (call.method === "POST" && call.path === "/contacts/search")));
const fail = (promise: Promise<unknown>) => promise.then(() => assert.fail("expected a refusal"), (error: unknown) => { assert.ok(error instanceof ImportError, String(error)); return error as ImportError; });
const world = () => { ghl = { ...fakeGhl(), fields: SEED_FIELDS }; return ghl; };
const seed = (database: D1Database, contactIds = ALL, lark = LARK) => applyImport(configFor(ghl), database, ADMIN, { lark, contactIds });

test("the seed preview: tab rows only, statuses from the tabs, VSL only, not-imported rows with reasons, unmapped headers; no GHL read but the field list (AC 3 to 6)", async () => {
  const { proxy, database } = await importWorld();
  try {
    world();
    const preview = await previewImport(configFor(ghl), database, LARK), row = (id: string) => preview.rows.find(entry => entry.contactId === id)!;
    assert.deepEqual(Object.fromEntries(preview.rows.map(entry => [entry.contactId, entry.status])), { [ANN]: "active", [BO]: "paused", [CY]: "completed", [DEE]: "onboarding", [EVE]: "onboarding" });
    assert.deepEqual([row(ANN).bothTabs, row(EVE).vslOnly, row(ANN).vslOnly], [true, true, false], "Active, Paused & Completed wins for a name on both tabs");
    assert.deepEqual(preview.unapplied.map(entry => [entry.name, entry.reason]), [["Blank Status", "blank_status"], ["Nobody Known", "none"]]);
    assert.deepEqual(preview.notOnTab.map(entry => [entry.contactId, entry.name]), [[FLO, "Flo Off"]], "a Sheet1 contact on no tab is listed as not imported");
    assert.deepEqual(preview.unmapped, [{ header: "Shoe Size", reason: "no_field" }]);
    assert.deepEqual(ghl.calls.map(call => `${call.method} ${call.path.split("?")[0]}`), ["GET /locations/loc/customFields"], "only the field list, never a contact");
    assert.equal(await count(database, "player_contacts") + await count(database, "player_seed") + await count(database, "ghl_fields"), 0, "the preview writes nothing");
  } finally { await proxy.dispose(); }
});

test("the seed apply writes every status exactly, the Paused pause, the VSL only mark and the sheet's profile into D1 (AC 2, 3, 5a, 7)", async () => {
  const { proxy, database } = await importWorld();
  try {
    world();
    const report = await seed(database);
    assert.deepEqual([report.added, report.alreadyAdded, report.skipped], [5, [], 0]);
    assert.deepEqual(await statuses(database), { [ANN]: "active", [BO]: "paused", [CY]: "completed", [DEE]: "onboarding", [EVE]: "onboarding" });
    assert.deepEqual(await openPauses(database), { [BO]: SEED_PAUSE_REASON }, "AC 2: Paused gets a player_pause row 'Imported (sheet)'");
    const rows = (await database.prepare("SELECT contact_id, first_name, email, vsl_only, ghl_status, contact_json, list_json, contact_copied_at, migrated_live_at FROM player_contacts ORDER BY contact_id").all<Record<string, string | number | null>>()).results;
    const of = (id: string) => rows.find(entry => entry.contact_id === id)!;
    assert.deepEqual(rows.map(entry => [entry.contact_id, entry.vsl_only]), [[ANN, 0], [BO, 0], [CY, 0], [DEE, 0], [EVE, 1]], "AC 5a: VSL only is Onboarding with vsl_only = 1");
    const copy = JSON.parse(String(of(ANN).contact_json)) as Record<string, unknown> & { custom: Record<string, unknown> };
    assert.deepEqual([copy.id, copy.firstName, copy.email, copy.phone, copy.dateOfBirth, copy.tags], [ANN, "Ann", "ann@example.test", "+63 917 000 0000", "2007-03-04", ["pro_pathway"]]);
    assert.deepEqual(copy.custom, { "contact.primary_position": "ST", "contact.cv_link": `https://cv.example.test/${ANN}`, "contact.payment_status": "FULL", "contact.transfermarkt_link": "Profile: www.transfermarkt.com/p", "contact.weight_kg": 75 }, "AC 7: every mapped column under its GHL field key; Shoe Size skipped; issue #542: a link saved as typed");
    const list = JSON.parse(String(of(ANN).list_json)) as Record<string, unknown>;
    assert.deepEqual([list.name, list.cvUrl, list.tmUrl, list.positions, list.dateOfBirth, list.details], ["Ann Act", `https://cv.example.test/${ANN}`, "https://www.transfermarkt.com/p", ["ST"], "2007-03-04", "Window: Single"], "the tab's note in list_json.details; issue #542: the list keeps the first link found in the text");
    assert.ok(of(ANN).contact_copied_at && of(ANN).migrated_live_at);
    assert.deepEqual([of(ANN).ghl_status, of(BO).ghl_status, of(CY).ghl_status], ["onboarding", "paused", "completed"], "the GHL rule over the sheet's Tags and Program Status is the sync's baseline");
    assert.equal(await count(database, "ghl_fields"), SEED_FIELDS.length, "the field list read live is stored");
    assert.equal(await count(database, "player_numbers"), 3, "Active, Paused and Completed get a player number");
    const [audit] = await audits(database, "players.seed");
    assert.deepEqual([audit.metadata.added, audit.metadata.vslOnly, audit.metadata.source, (audit.metadata.addedIds as string[]).sort()], [5, 1, "sheet", [...ALL].sort()]);
    assert.deepEqual(writes(ghl), [], "no GHL write");
    assert.equal(ghl.calls.filter(call => call.path.startsWith("/contacts")).length, 0, "no GHL contact read");
  } finally { await proxy.dispose(); }
});

test("the seed gate: once applied, the preview and the apply answer 409; a second seed writes nothing", async () => {
  const { proxy, database } = await importWorld();
  try {
    world();
    await seed(database, [ANN]);
    assert.equal((await fail(previewImport(configFor(ghl), database, LARK))).status, 409);
    assert.equal((await fail(seed(database, [BO]))).status, 409);
    assert.deepEqual(Object.keys(await statuses(database)), [ANN]);
  } finally { await proxy.dispose(); }
});

test("AC 1 on the server: a Sheet1 column whose values fail its type refuses the preview and the apply (422, the column named); nothing is written", async () => {
  const { proxy, database } = await importWorld();
  try {
    world();
    const shifted: LarkInput = { ...LARK, sheet1: LARK.sheet1.map(row => ({ ...row, values: { ...row.values, "Payment Status": row.values.Email } })) };
    const refused = await fail(previewImport(configFor(ghl), database, shifted));
    assert.equal(refused.status, 422);
    assert.match(refused.message, /Column "Payment Status" should hold text, not an email address, but 6 values do not/);
    assert.equal((await fail(seed(database, ALL, shifted))).status, 422);
    const badId = await fail(previewImport(configFor(ghl), database, { ...LARK, sheet1: [{ ...SHEET1[0], contactId: "17" }] }));
    assert.match(badId.message, /Column "Contact Id" should hold a GHL contact ID/);
    assert.equal(await count(database, "player_contacts") + await count(database, "player_seed") + await count(database, "audit_events"), 0);
  } finally { await proxy.dispose(); }
});

test("a ticked contact the preview cannot write refuses with 409; an existing player is kept as it is; a paused add keeps an open portal pause", async () => {
  const { proxy, database } = await importWorld();
  try {
    world();
    await database.prepare("INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at) VALUES (?, 'Old', 'Name', 'old@example.test', 'completed', '{}', 'x', 't', 't')").bind(DEE).run();
    await portalPause(database, BO, "Injured");
    assert.equal((await fail(seed(database, [ANN, FLO]))).status, 409, "Flo is on no tab");
    assert.equal((await fail(seed(database, [DEE]))).status, 409, "Dee is a player already");
    const preview = await previewImport(configFor(ghl), database, LARK);
    assert.deepEqual([preview.rows.find(row => row.contactId === DEE)?.currentStatus, preview.counts.existing], ["completed", 1]);
    const report = await seed(database, [ANN, BO]);
    assert.deepEqual([report.added, report.skipped], [2, 2], "Cy and Eve were left out");
    assert.deepEqual(await statuses(database), { [ANN]: "active", [BO]: "paused", [DEE]: "completed" });
    assert.equal((await database.prepare("SELECT first_name FROM player_contacts WHERE contact_id = ?").bind(DEE).first<string>("first_name")), "Old", "never overwritten");
    assert.deepEqual(await openPauses(database), { [BO]: "Injured" }, "the portal's own pause and reason stand");
  } finally { await proxy.dispose(); }
});

test("a failing statement rolls the whole seed back, the marker included; a retry succeeds", async () => {
  const { proxy, database } = await importWorld();
  try {
    world();
    const broken = new Proxy(database, { get: (target, key) => key === "batch"
      ? (statements: D1PreparedStatement[]) => target.batch([...statements.slice(0, -1), target.prepare("INSERT INTO no_such_table VALUES (1)"), statements.at(-1)!])
      : (Reflect.get(target, key) as (...args: unknown[]) => unknown).bind(target) });
    assert.equal((await fail(applyImport(configFor(ghl), broken, ADMIN, { lark: LARK, contactIds: [ANN, BO] }))).status, 500);
    assert.equal(await count(database, "player_seed") + await count(database, "player_contacts") + await count(database, "player_pause") + await count(database, "audit_events") + await count(database, "ghl_fields"), 0);
    assert.equal((await seed(database, [ANN, BO])).added, 2);
  } finally { await proxy.dispose(); }
});

test("two seed applies at once: both pass the seed check, one batch wins, the other hits the marker's primary key, gets 409 and writes nothing", async () => {
  const { proxy, database } = await importWorld();
  try {
    world();
    let arrived = 0, release!: () => void;
    const bothThere = new Promise<void>(resolve => { release = resolve; });
    const latched = new Proxy(database, { get: (target, key) => key === "batch"
      ? async (statements: D1PreparedStatement[]) => { if (++arrived === 2) release(); await bothThere; return target.batch(statements); }
      : (Reflect.get(target, key) as (...args: unknown[]) => unknown).bind(target) });
    const outcomes = await Promise.allSettled([applyImport(configFor(ghl), latched, ADMIN, { lark: LARK, contactIds: [ANN] }), applyImport(configFor(ghl), latched, ADMIN, { lark: LARK, contactIds: [BO] })]);
    assert.deepEqual(outcomes.map(outcome => outcome.status).sort(), ["fulfilled", "rejected"]);
    const refused = (outcomes.find(outcome => outcome.status === "rejected") as PromiseRejectedResult).reason as ImportError;
    assert.deepEqual([refused.status, refused.message], [409, SEED_RACE]);
    assert.equal(await count(database, "player_seed"), 1);
    assert.equal(await count(database, "player_contacts"), 1, "the loser's row rolled back");
  } finally { await proxy.dispose(); }
});

test("a seed whose rows are too large to bind refuses with 413 before the batch and writes nothing", async () => {
  const { proxy, database } = await importWorld();
  try {
    world();
    const long = "x".repeat(1999), ids = Array.from({ length: 700 }, (_, index) => `aBig${String(index).padStart(16, "0")}`);
    const sheet1 = ids.map((id, index) => contact(id, "Big", `N${index}`, { "Payment Status": long, "Shoe Size": long }));
    const lark: LarkInput = { headers: HEADERS, sheet1, rows: sheet1.map(row => ({ tab: "apc" as const, name: `${row.firstName} ${row.lastName}`, status: "active" as const, details: long.slice(0, 1000) })) };
    const error = await fail(seed(database, ids, lark));
    assert.deepEqual([error.status, /too large/.test(error.message)], [413, true]);
    assert.ok(700 * 3000 > APPLY_JSON_LIMIT, "each row carries a 2,000-character field and a 1,000-character note");
    assert.equal(await count(database, "player_seed") + await count(database, "player_contacts") + await count(database, "audit_events"), 0);
  } finally { await proxy.dispose(); }
});

test("routes: 401 signed out, 403 for staff and cross-origin, 400 for a bad body, staging allowed (owner decision 3); the apply answers the report and the state shows the seed", async () => {
  const { proxy, database, files } = await importWorld();
  try {
    world();
    await withBindings(database, files, async () => {
      const admin = await cookieFor(database, "admin-1"), staff = await cookieFor(database, "staff-1");
      assert.equal((await previewRoute(routeRequest("/api/players/import/preview", { lark: LARK }))).status, 401);
      assert.equal((await previewRoute(routeRequest("/api/players/import/preview", { lark: LARK }, staff))).status, 403);
      assert.equal((await importState(routeRequest("/api/players/import", undefined, staff, "GET"))).status, 403);
      assert.equal((await previewRoute(routeRequest("/api/players/import/preview", { lark: LARK }, admin, "POST", "https://evil.test"))).status, 403);
      assert.equal((await previewRoute(routeRequest("/api/players/import/preview", {}, admin))).status, 400, "Import without Lark is gone: the preview needs the workbook");
      assert.equal((await applyRoute(routeRequest("/api/players/import/apply", { lark: LARK, contactIds: [ANN, ANN] }, admin))).status, 400);
      assert.equal((await applyRoute(routeRequest("/api/players/import/apply", { seed: true, newRows: [], refreshIds: [] }, admin))).status, 400, "the old body is refused");
      const preview = await previewRoute(routeRequest("/api/players/import/preview", { lark: LARK }, admin));
      assert.equal(preview.status, 200);
      assert.equal(((await preview.json()) as ImportPreview).rows.length, 5);
      const applied = await applyRoute(routeRequest("/api/players/import/apply", { lark: LARK, contactIds: [ANN, EVE] }, admin));
      assert.equal(applied.status, 200);
      assert.equal(((await applied.json()) as { added: number }).added, 2);
      const after = await (await importState(routeRequest("/api/players/import", undefined, admin, "GET"))).json() as { seeded: boolean; seed: { appliedBy: string } };
      assert.deepEqual([after.seeded, after.seed.appliedBy], [true, "admin-1 name"]);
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
