import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { playerColumns } from "../src/components/players-page";
import type { PlayerMenuHandlers } from "../src/components/players-page";
import { partnerOptions } from "../src/lib/partners";
import type { Player } from "../src/lib/players";
import { resetFieldCache } from "../src/server/ghl";
import { createPartner, importPartners, IMPORT_DONE, importState, listPartners, partnerImportRoute, partnerRoute, partnersRoute, playerPartners, playerPartnersRoute, setPlayerPartners, updatePartner } from "../src/server/partners";
import { parsePlayerQuery } from "../src/lib/player-query";
import { STAFF_HUB_KEYS } from "../src/lib/hubs";
import { playerFacets, queryPlayers } from "../src/server/players-store";
import { audits, configFor, count, fakeGhl, FIELDS, importWorld, person } from "./player-import-fixtures";
import type { FakeContact, FakeGhl } from "./player-import-fixtures";

/*
 * Issue #140: partners and their players in D1 (migration 0071). Assign and unassign with the audit row, the Players list and filter reading D1, the one-time
 * GHL import (read only, runs once, adds nothing the second time) and admin-only access. GHL is the fake from the import tests; nothing reaches the network.
 */
Object.assign(globalThis, { React });

const ORIGIN = "http://portal.test", ADMIN = "admin-1";
const admin = { id: ADMIN, role: "admin", status: "active", mustChangePassword: false };
let ids = 0;
const deps = (database: D1Database) => ({ database, now: () => Date.parse("2026-11-26T10:00:00Z"), newId: () => `p${++ids}` });
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };
const refused = async (work: Promise<unknown>) => work.then(() => assert.fail("expected a refusal"), (error: unknown) => (error as { status: number }).status);

async function addPlayer(database: D1Database, id: string, status = "active", ghlPartners: string[] = []) {
  const snapshot = { id, name: `Player ${id}`, window: "Single", passportRegion: "", passportCountry: [], positions: ["ST"], partners: ghlPartners, paymentPlan: "", preferredCountries: [], club: "", cvUrl: "", videoUrl: "", tmUrl: "", dateOfBirth: null };
  await database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,list_json,added_by,created_at,updated_at) VALUES (?,?,?,?,?,?,'apply-1','t','t')")
    .bind(id, "Player", id, `${id}@example.test`, status, JSON.stringify(snapshot)).run();
}
const names = async (database: D1Database, contactId: string) => (await playerPartners(database, contactId)).map(partner => partner.name);

test("assign and unassign: the whole list is saved, each change writes who and when and one player.edited audit row listing Partners; no change, no row", async () => {
  const { proxy, database } = await importWorld();
  try {
    await addPlayer(database, "c1");
    const a = await createPartner(deps(database), ADMIN, { name: "Club A, Ltd" }), b = await createPartner(deps(database), ADMIN, { name: "Agency B" }), c = await createPartner(deps(database), ADMIN, { name: "Scout C" });
    await setPlayerPartners(deps(database), ADMIN, "c1", { partnerIds: [a.id, b.id] });
    assert.deepEqual(await names(database, "c1"), ["Agency B", "Club A, Ltd"], "a comma in a name round-trips unchanged");
    const row = await database.prepare("SELECT assigned_by, assigned_at FROM player_partners WHERE contact_id = 'c1' AND partner_id = ?").bind(a.id).first();
    assert.deepEqual(row, { assigned_by: ADMIN, assigned_at: "2026-11-26T10:00:00.000Z" });

    await setPlayerPartners(deps(database), ADMIN, "c1", { partnerIds: [b.id, c.id] });
    assert.deepEqual(await names(database, "c1"), ["Agency B", "Scout C"]);
    const edits = (await audits(database, "player.edited")).map(entry => entry.metadata);
    assert.deepEqual(edits, [
      { contactId: "c1", fields: ["Partners"], added: ["Club A, Ltd", "Agency B"], removed: [] },
      { contactId: "c1", fields: ["Partners"], added: ["Scout C"], removed: ["Club A, Ltd"] },
    ]);
    await setPlayerPartners(deps(database), ADMIN, "c1", { partnerIds: [c.id, b.id] });
    assert.equal((await audits(database, "player.edited")).length, 2, "the same partners in another order change nothing");

    await setPlayerPartners(deps(database), ADMIN, "c1", { partnerIds: [] });
    assert.deepEqual(await names(database, "c1"), [], "clearing every partner");
    assert.equal(await count(database, "player_partners"), 0);
  } finally { await proxy.dispose(); }
});

test("assign refusals: unknown, duplicate, over 30, a new archived partner and an unknown player change nothing; an archived partner the player has may stay", async () => {
  const { proxy, database } = await importWorld();
  try {
    await addPlayer(database, "c1");
    const partners = [];
    for (let index = 0; index < 31; index++) partners.push(await createPartner(deps(database), ADMIN, { name: `Partner ${String(index).padStart(2, "0")}` }));
    const [first, second] = partners;
    await setPlayerPartners(deps(database), ADMIN, "c1", { partnerIds: [first.id] });
    assert.equal(await refused(setPlayerPartners(deps(database), ADMIN, "c1", { partnerIds: partners.map(partner => partner.id) })), 400, "31 partners");
    assert.equal(await refused(setPlayerPartners(deps(database), ADMIN, "c1", { partnerIds: [first.id, first.id] })), 400, "a duplicate");
    assert.equal(await refused(setPlayerPartners(deps(database), ADMIN, "c1", { partnerIds: ["no-such-partner"] })), 400, "an unknown partner");
    assert.equal(await refused(setPlayerPartners(deps(database), ADMIN, "c1", { partnerIds: "x" })), 400, "not a list");
    assert.equal(await refused(setPlayerPartners(deps(database), ADMIN, "nobody", { partnerIds: [first.id] })), 404, "not a player");
    await setPlayerPartners(deps(database), ADMIN, "c1", { partnerIds: partners.slice(0, 30).map(partner => partner.id) });
    assert.equal((await names(database, "c1")).length, 30, "30 is the limit, allowed");
    await setPlayerPartners(deps(database), ADMIN, "c1", { partnerIds: [first.id] });

    await updatePartner(deps(database), ADMIN, first.id, { archived: true });
    await updatePartner(deps(database), ADMIN, second.id, { archived: true });
    assert.equal(await refused(setPlayerPartners(deps(database), ADMIN, "c1", { partnerIds: [first.id, second.id] })), 400, "an archived partner cannot be added");
    await setPlayerPartners(deps(database), ADMIN, "c1", { partnerIds: [first.id] });
    assert.deepEqual(await playerPartners(database, "c1"), [{ id: first.id, name: "Partner 00", archived: true }], "an archived partner stays on its player");
    assert.deepEqual(partnerOptions(await listPartners(database), [first.id]).filter(option => option.label.includes("archived")), [{ value: first.id, label: "Partner 00 (archived)" }],
      "the picker offers the player's archived partner, not the other archived one");
  } finally { await proxy.dispose(); }
});

test("the partner list: add, rename, archive and restore with an audit row each; a name is unique and at most 80 characters; there is no delete", async () => {
  const { proxy, database } = await importWorld();
  try {
    const a = await createPartner(deps(database), ADMIN, { name: "  Club A  " });
    assert.equal(a.name, "Club A", "trimmed");
    assert.equal(await refused(createPartner(deps(database), ADMIN, { name: "Club A" })), 409);
    assert.equal(await refused(createPartner(deps(database), ADMIN, { name: "x".repeat(81) })), 400);
    assert.equal(await refused(createPartner(deps(database), ADMIN, { name: " " })), 400);
    const b = await createPartner(deps(database), ADMIN, { name: "x".repeat(80) });
    assert.equal(await refused(updatePartner(deps(database), ADMIN, b.id, { name: "Club A" })), 409, "a rename onto another partner's name");
    await updatePartner(deps(database), ADMIN, a.id, { name: "Club A Renamed" });
    await updatePartner(deps(database), ADMIN, a.id, { archived: true });
    assert.deepEqual((await listPartners(database)).find(partner => partner.id === a.id)?.archived, true);
    await updatePartner(deps(database), ADMIN, a.id, { archived: false });
    assert.equal(await refused(updatePartner(deps(database), ADMIN, "missing", { archived: true })), 404);
    assert.equal(await refused(updatePartner(deps(database), ADMIN, a.id, {})), 400);
    assert.deepEqual((await audits(database, "partner.updated")).map(entry => entry.metadata), [
      { partnerId: a.id, name: { from: "Club A", to: "Club A Renamed" } }, { partnerId: a.id, archived: true }, { partnerId: a.id, archived: false },
    ]);
    assert.equal((await audits(database, "partner.created")).length, 2);
    assert.ok((await audits(database, "partner.created")).every(entry => entry.actor_user_id === ADMIN));
  } finally { await proxy.dispose(); }
});

test("the Players list, filter and facets read partners from D1, not the GHL copy; 2 chips then +N; the filter matches exactly", async () => {
  const { proxy, database } = await importWorld();
  try {
    await database.prepare("INSERT INTO player_seed(id,apply_id,applied_by,applied_at) VALUES (1,'apply-1','admin','t')").run();
    await addPlayer(database, "c1", "active", ["Old GHL value"]); await addPlayer(database, "c2"); await addPlayer(database, "c3");
    const a = await createPartner(deps(database), ADMIN, { name: "Club A, Ltd" }), a2 = await createPartner(deps(database), ADMIN, { name: "Club A Ltd" });
    const b = await createPartner(deps(database), ADMIN, { name: "B" }), c = await createPartner(deps(database), ADMIN, { name: "C" });
    await setPlayerPartners(deps(database), ADMIN, "c1", { partnerIds: [a.id, b.id, c.id] });
    await setPlayerPartners(deps(database), ADMIN, "c2", { partnerIds: [a2.id] });

    const all = await queryPlayers(database, parsePlayerQuery("tab=active&pageSize=25"));
    assert.deepEqual(Object.fromEntries(all.rows.map(row => [row.id, row.partners])), { c1: ["B", "C", "Club A, Ltd"], c2: ["Club A Ltd"], c3: [] }, "the GHL copy is not shown");
    const filtered = await queryPlayers(database, parsePlayerQuery({ tab: "active", pageSize: "25", partners: "Club A, Ltd" }));
    assert.deepEqual(filtered.rows.map(row => row.id), ["c1"], "\"Club A, Ltd\" does not match \"Club A Ltd\"");
    assert.deepEqual((await queryPlayers(database, parsePlayerQuery({ tab: "active", partners: "Old GHL value" }))).total, 0);

    // An archived partner still on a player stays in the filter; one on no player leaves it.
    await updatePartner(deps(database), ADMIN, b.id, { archived: true });
    const unused = await createPartner(deps(database), ADMIN, { name: "Unused" });
    await updatePartner(deps(database), ADMIN, unused.id, { archived: true });
    assert.deepEqual((await playerFacets(database)).partners, ["B", "C", "Club A Ltd", "Club A, Ltd"]);

    const handlers: PlayerMenuHandlers = { view: () => undefined, open: () => undefined, copy: () => undefined, workflow: () => undefined, editPartners: () => undefined };
    const cell = (player: Player, withEdit = true) => renderToStaticMarkup(playerColumns("active", withEdit ? handlers : { ...handlers, editPartners: undefined }, ["name", "partners", "actions"]).find(column => column.header === "Partners")!.render(player) as never);
    const c1 = all.rows.find(row => row.id === "c1")!;
    const markup = cell(c1);
    assert.match(markup, />B<\/span><span class="ds-hub-chip">C<\/span><span class="ds-hub-chip" title="Club A, Ltd">\+1</);
    assert.match(markup, /aria-label="Edit partners for Player c1"/);
    assert.match(cell({ ...c1, partners: [] }), /—/);
    assert.doesNotMatch(cell(c1, false), /Edit partners/, "no handler, read only");
    assert.doesNotMatch(cell({ ...c1, registration: { status: "awaiting_payment", submittedAt: "t" } } as Player), /Edit partners/, "a saved registration is not a player yet");
  } finally { await proxy.dispose(); }
});

/** A player-type contact with a GHL Partner Access value (field `pa`). */
const withPartners = (contact: FakeContact, value: unknown): FakeContact => ({ ...contact, customFields: [...contact.customFields, { id: "pa", value }] });
const writes = (state: FakeGhl) => state.calls.filter(call => !(call.method === "GET" || (call.method === "POST" && call.path === "/contacts/search")));

test("the GHL import: reads only, adds each partner once and links the players on the list; a second run adds nothing (409)", async () => {
  const { proxy, database } = await importWorld();
  try {
    resetFieldCache();
    await addPlayer(database, "c1"); await addPlayer(database, "c2"); await addPlayer(database, "c3");
    const existing = await createPartner(deps(database), ADMIN, { name: "Agency B" });
    await setPlayerPartners(deps(database), ADMIN, "c2", { partnerIds: [existing.id] });
    const state = fakeGhl([
      withPartners(person("c1", "Ann", "One"), ["Club A, Ltd", "Agency B"]),
      withPartners(person("c2", "Bo", "Two"), "Agency B"),
      withPartners(person("c3", "Cy", "Three"), ["x".repeat(81)]),
      withPartners(person("c9", "Not", "Listed"), ["Ghost FC"]),
      person("c4", "Di", "Four"),
    ]);
    state.fields = [...FIELDS, { id: "pa", name: "Partner Access", fieldKey: "contact.partner_access", dataType: "MULTIPLE_OPTIONS" }];

    const report = await importPartners(configFor(state), deps(database), ADMIN);
    assert.deepEqual(report, { partnersAdded: 1, linksAdded: 2, partnersSeen: 2, unlinked: 1, skipped: 1 });
    assert.deepEqual(await names(database, "c1"), ["Agency B", "Club A, Ltd"]);
    assert.deepEqual(await names(database, "c2"), ["Agency B"], "an assignment already in D1 is kept, not doubled");
    assert.deepEqual(await names(database, "c3"), [], "a name over 80 characters is skipped");
    assert.deepEqual((await listPartners(database)).map(partner => partner.name), ["Agency B", "Club A, Ltd"], "an existing partner is reused by name; Ghost FC has no player");
    assert.deepEqual(writes(state), [], "only reads reach GHL");
    assert.equal((await importState(database))?.linksAdded, 2);
    const refs = (await database.prepare("SELECT ref FROM player_partners").all<{ ref: string | null }>()).results.map(row => row.ref);
    assert.ok(refs.every(ref => ref !== null && /^[0-9a-f]{32}$/.test(ref)) && new Set(refs).size === refs.length, "issue #268: every assignment the import adds gets its own random ref");
    const [entry] = await audits(database, "partners.import");
    assert.deepEqual([entry.actor_user_id, entry.metadata.linksAdded], [ADMIN, 2]);

    // Twice: refused, and nothing is added even after GHL changed.
    const before = [await count(database, "partners"), await count(database, "player_partners"), await count(database, "audit_events")];
    state.contacts.push(withPartners(person("c5", "Ed", "Five"), "New FC"));
    const second = await refused(importPartners(configFor(state), deps(database), ADMIN));
    assert.equal(second, 409);
    assert.deepEqual([await count(database, "partners"), await count(database, "player_partners"), await count(database, "audit_events")], before);
    assert.deepEqual(writes(state), [], "still only reads");

    // Through the route: same answer, with the message.
    const response = await partnerImportRoute(new Request(`${ORIGIN}/api/partners/import`, { method: "POST", headers: { origin: ORIGIN } }), { ...deps(database), config: async () => configFor(state) }, admin);
    assert.deepEqual([response.status, (await response.json() as { error: string }).error], [409, IMPORT_DONE]);
    assert.deepEqual([await count(database, "partners"), await count(database, "player_partners")], before.slice(0, 2));
  } finally { await proxy.dispose(); }
});

test("admin only: no session 401; a closer, staff, or an admin who must change the password 403; a cross-origin write 403; nothing changes", async () => {
  const { proxy, database } = await importWorld();
  try {
    resetFieldCache();
    await addPlayer(database, "c1");
    const a = await createPartner(deps(database), ADMIN, { name: "Club A" });
    const state = fakeGhl([withPartners(person("c1", "Ann", "One"), "Club B")]);
    const routeDeps = { ...deps(database), config: async () => configFor(state) };
    const calls = (user: typeof admin | null, origin = ORIGIN) => [
      partnersRoute(new Request(`${ORIGIN}/api/partners`), routeDeps, user),
      partnersRoute(new Request(`${ORIGIN}/api/partners`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ name: "Club Z" }) }), routeDeps, user),
      partnerRoute(new Request(`${ORIGIN}/api/partners/${a.id}`, { method: "PATCH", headers: { origin }, body: JSON.stringify({ archived: true }) }), routeDeps, user, a.id),
      playerPartnersRoute(new Request(`${ORIGIN}/api/players/c1/partners`), routeDeps, user, "c1"),
      playerPartnersRoute(new Request(`${ORIGIN}/api/players/c1/partners`, { method: "PUT", headers: { origin }, body: JSON.stringify({ partnerIds: [a.id] }) }), routeDeps, user, "c1"),
      partnerImportRoute(new Request(`${ORIGIN}/api/partners/import`, { method: "POST", headers: { origin } }), routeDeps, user),
    ];
    const statuses = async (user: typeof admin | null, origin = ORIGIN) => (await Promise.all(calls(user, origin))).map(response => response.status);
    assert.deepEqual(await statuses(null), [401, 401, 401, 401, 401, 401]);
    for (const role of ["closer", "staff", "player", "parent", "partner"]) assert.deepEqual(await statuses({ ...admin, role }), [403, 403, 403, 403, 403, 403], role);
    // Issue #398: staff with every hub is still not an admin here.
    assert.deepEqual(await statuses({ ...admin, role: "staff", hubs: [...STAFF_HUB_KEYS] }), [403, 403, 403, 403, 403, 403], "staff with every hub");
    assert.deepEqual(await statuses({ ...admin, mustChangePassword: true }), [403, 403, 403, 403, 403, 403]);
    assert.deepEqual(await statuses({ ...admin, status: "disabled" }), [401, 401, 401, 401, 401, 401]);
    assert.deepEqual(await statuses(admin, "https://evil.test"), [200, 403, 403, 200, 403, 403], "reads pass; writes need the same origin");
    assert.deepEqual([await count(database, "partners"), await count(database, "player_partners"), await importState(database), state.calls.length], [1, 0, null, 0], "nothing changed, GHL never called");

    // The admin: each call works.
    const created = await partnersRoute(new Request(`${ORIGIN}/api/partners`, { method: "POST", headers: { origin: ORIGIN }, body: JSON.stringify({ name: "Club Z" }) }), routeDeps, admin);
    assert.equal(created.status, 201);
    const put = await playerPartnersRoute(new Request(`${ORIGIN}/api/players/c1/partners`, { method: "PUT", headers: { origin: ORIGIN }, body: JSON.stringify({ partnerIds: [a.id] }) }), routeDeps, admin, "c1");
    assert.deepEqual(await put.json(), { partners: [{ id: a.id, name: "Club A", archived: false }] });
    const bad = await quietly(() => playerPartnersRoute(new Request(`${ORIGIN}/api/players/c1/partners`, { method: "PUT", headers: { origin: ORIGIN }, body: JSON.stringify({ partnerIds: ["nope"] }) }), routeDeps, admin, "c1"));
    assert.equal(bad.status, 400);
    const read = await playerPartnersRoute(new Request(`${ORIGIN}/api/players/c1/partners`), routeDeps, admin, "c1");
    assert.deepEqual(((await read.json()) as { all: { name: string }[] }).all.map(partner => partner.name), ["Club A", "Club Z"]);
  } finally { await proxy.dispose(); }
});
