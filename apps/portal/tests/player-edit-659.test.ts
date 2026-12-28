import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act } from "react";
import { PUT as partnersRoute } from "../src/app/api/players/[id]/partners/route";
import { GET as editFormRoute } from "../src/app/api/players/[id]/edit/route";
import { PATCH as editRoute } from "../src/app/api/players/[id]/route";
import { EditSaveError, sendEdit } from "../src/lib/player-edit-save";
import { LEVEL_EDIT_KEY, LEVEL_RANGE_EDIT_KEY, PARTNERS_EDIT_KEY, editForm, editSpecs } from "../src/lib/player-edit";
import type { EditForm } from "../src/lib/player-edit";
import { PLAYING_LEVEL_FIELD_ID } from "../src/lib/players";
import { resetFieldCache } from "../src/server/ghl";
import { createPartner, setPlayerPartners } from "../src/server/partners";
import { ACTIVE, FIELDS, audits, configFor, cookieFor, count, fakeGhl, ghlFetch, importWorld, person, routeRequest, seedPlayers, withBindings } from "./player-import-fixtures";
import type { FakeGhl } from "./player-import-fixtures";

/*
 * Issue #659: the Edit player modal's save and its entry points. `sendEdit` (the order of the two writes and what a failure leaves behind), the real routes behind it
 * (one admin guard on the form, the contact save and the partners save), the level and the partners saved together and read back from D1, and the table's loader opening
 * the modal on the tab it is asked for. A local D1 and a fake GHL; nothing reaches the network.
 */
Object.assign(globalThis, { React });
const LEVEL_FIELD = { id: PLAYING_LEVEL_FIELD_ID, name: "What level are you currently playing?", fieldKey: "contact.application_playing_level", dataType: "SINGLE_OPTIONS" };
let ghl: FakeGhl = fakeGhl();
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = ((input: unknown, init?: RequestInit) => ghlFetch(ghl)(input as string, init)) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

type Sent = { method: string; url: string; body: Record<string, unknown> };
/** A `fetch` that records what it is given and answers with the next response (a status and a JSON body). */
function recorder(...answers: { status?: number; body?: unknown }[]) {
  const sent: Sent[] = [];
  const request = (async (input: unknown, init?: RequestInit) => {
    sent.push({ method: String(init?.method), url: String(input), body: JSON.parse(String(init?.body)) });
    const answer = answers.shift() ?? { body: {} };
    return Response.json(answer.body ?? {}, { status: answer.status ?? 200 });
  }) as typeof fetch;
  return { sent, request };
}
const partners = { key: PARTNERS_EDIT_KEY, label: "Partners", ids: ["p1", "p2"] };

test("sendEdit: the contact first (GHL, then the D1 copy), then the partners; a write with nothing to send is skipped; the labels come back in that order", async () => {
  const both = recorder({ body: { fields: ["Last Name", "Application Playing Level"] } }, { body: { partners: [] } });
  assert.deepEqual(await sendEdit({ contactId: "c 1", contact: { "std.lastName": "Two", [LEVEL_EDIT_KEY]: "Entry Pro" }, partners }, both.request), { labels: ["Last Name", "Application Playing Level", "Partners"], keys: ["std.lastName", LEVEL_EDIT_KEY, PARTNERS_EDIT_KEY] });
  assert.deepEqual(both.sent.map(call => [call.method, call.url, call.body]), [
    ["PATCH", "/api/players/c%201", { changes: { "std.lastName": "Two", [LEVEL_EDIT_KEY]: "Entry Pro" } }],
    ["PUT", "/api/players/c%201/partners", { partnerIds: ["p1", "p2"] }],
  ], "the contact PATCH comes before the partners PUT, and the ID is encoded");

  const partnersOnly = recorder({ body: {} });
  assert.deepEqual(await sendEdit({ contactId: "c1", contact: {}, partners: { ...partners, ids: [] } }, partnersOnly.request), { labels: ["Partners"], keys: [PARTNERS_EDIT_KEY] });
  assert.deepEqual(partnersOnly.sent.map(call => [call.method, call.url, call.body]), [["PUT", "/api/players/c1/partners", { partnerIds: [] }]], "clearing every partner is a save of an empty list, not a skipped one");

  const contactOnly = recorder({ body: { fields: ["Phone"] } });
  assert.deepEqual(await sendEdit({ contactId: "c1", contact: { "std.phone": "+44 1" } }, contactOnly.request), { labels: ["Phone"], keys: ["std.phone"] });
  assert.deepEqual(contactOnly.sent.map(call => call.method), ["PATCH"], "no partners change, no PUT");

  const nothing = recorder();
  assert.deepEqual(await sendEdit({ contactId: "c1", contact: {} }, nothing.request), { labels: [], keys: [] });
  assert.deepEqual(nothing.sent, [], "no change, no request");
});

test("sendEdit: a refused contact save stops before the partners (nothing was written) and carries the per-field errors; a refused partners save keeps what was written and says so", async () => {
  const refused = recorder({ status: 400, body: { error: "Some details need a fix before they can be saved.", errors: { "std.email": "Enter an email address such as name@example.com." } } }, { body: {} });
  const first = await sendEdit({ contactId: "c1", contact: { "std.email": "nope" }, partners }, refused.request).then(() => undefined, (error: unknown) => error as EditSaveError);
  assert.ok(first instanceof EditSaveError);
  assert.equal(first.message, "Some details need a fix before they can be saved.");
  assert.deepEqual([first.savedKeys, first.savedLabels, first.errors], [[], [], { "std.email": "Enter an email address such as name@example.com." }]);
  assert.deepEqual(refused.sent.map(call => call.method), ["PATCH"], "the partners are not sent after a refused contact save");

  const halfway = recorder({ body: { fields: ["Last Name"] } }, { status: 400, body: { error: "A partner is no longer available." } });
  const second = await sendEdit({ contactId: "c1", contact: { "std.lastName": "Two" }, partners }, halfway.request).then(() => undefined, (error: unknown) => error as EditSaveError);
  assert.ok(second instanceof EditSaveError);
  assert.equal(second.message, "Saved: Last Name. A partner is no longer available.", "what was saved is named");
  assert.deepEqual([second.savedKeys, second.savedLabels, second.errors], [["std.lastName"], ["Last Name"], { [PARTNERS_EDIT_KEY]: "A partner is no longer available." }], "the modal keeps Last Name as saved and marks Partners");

  const html = await sendEdit({ contactId: "c1", contact: { "std.lastName": "Two" } }, (async () => new Response("<html>Bad gateway</html>", { status: 502 })) as typeof fetch).then(() => undefined, (error: unknown) => error as EditSaveError);
  assert.equal(html?.message, "The player could not be saved. Try again.", "a platform error page is never shown");

  // The connection drops on the partners write after the contact save landed: what was saved is still named, so the modal keeps it and a retry sends only the partners.
  let call = 0;
  const dropped = (async () => { call += 1; if (call === 1) return Response.json({ fields: ["Last Name"] }); throw new TypeError("Failed to fetch"); }) as typeof fetch;
  const third = await sendEdit({ contactId: "c1", contact: { "std.lastName": "Two" }, partners }, dropped).then(() => undefined, (error: unknown) => error as EditSaveError);
  assert.ok(third instanceof EditSaveError, "a dropped connection is an EditSaveError, not a raw TypeError");
  assert.deepEqual([third.savedKeys, third.savedLabels], [["std.lastName"], ["Last Name"]]);
  assert.match(third.message, /^Saved: Last Name\. The partners could not be saved/);
  const offline = await sendEdit({ contactId: "c1", contact: { "std.lastName": "Two" } }, (async () => { throw new TypeError("Failed to fetch"); }) as typeof fetch).then(() => undefined, (error: unknown) => error as EditSaveError);
  assert.ok(offline instanceof EditSaveError);
  assert.deepEqual(offline.savedKeys, [], "nothing was saved");
});

/** `fetch` for `sendEdit` that goes to the real route handlers as one signed-in user. */
const asUser = (database: D1Database, files: R2Bucket, cookie: string, id: string): typeof fetch => (async (input: unknown, init?: RequestInit) => {
  const path = String(input), params = { params: Promise.resolve({ id }) }, body = JSON.parse(String(init?.body));
  return withBindings(database, files, async () => path.endsWith("/partners") ? partnersRoute(routeRequest(path, body, cookie, "PUT"), params) : editRoute(routeRequest(path, body, cookie, "PATCH"), params));
}) as typeof fetch;
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };

test("the form route: 401 signed out, 403 for staff, 404 for no player, 409 for a portal-only player, and for an admin the form with the partners field, read only", async () => {
  resetFieldCache();
  const { proxy, database, files } = await importWorld();
  try {
    ghl = { ...fakeGhl([{ ...person("c1", "Ann", "One", { tags: ACTIVE }), customFields: [{ id: "pp", value: ["ST"] }, { id: PLAYING_LEVEL_FIELD_ID, value: "Semi Pro" }] }]), fields: [...FIELDS, LEVEL_FIELD] };
    await seedPlayers(configFor(ghl), database, { id: "admin-1" }, [{ contactId: "c1", status: "active" }]);
    await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,answers_json,files_json,status,ghl_contact_id) VALUES ('s1','t','t','t','po@example.test','{}','[]','approved','skipped-1')").run();
    const deps = { database, now: () => Date.parse("2026-12-18T10:00:00Z"), newId: () => "p-club" };
    const club = await createPartner(deps, "admin-1", { name: "Club A" });
    await setPlayerPartners(deps, "admin-1", "c1", { partnerIds: [club.id] });
    const read = (id: string, cookie = "") => withBindings(database, files, () => editFormRoute(routeRequest(`/api/players/${id}/edit`, undefined, cookie, "GET"), { params: Promise.resolve({ id }) }));
    const admin = await cookieFor(database, "admin-1"), staff = await cookieFor(database, "staff-1");
    ghl.calls = [];
    const edited = await count(database, "audit_events WHERE action = 'player.edited'");
    assert.equal((await read("c1")).status, 401);
    assert.equal((await read("c1", staff)).status, 403, "staff: no form");
    assert.equal((await read("nobody", admin)).status, 404);
    const portalOnly = await read("skipped-1", admin);
    assert.deepEqual([portalOnly.status, ((await portalOnly.json()) as { error: string }).error], [409, "The player is not in GHL yet, so it cannot be edited."]);
    const ok = await read("c1", admin);
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("cache-control"), "no-store");
    const state = await ok.json() as { name: string; edit: EditForm; guardian: unknown };
    assert.equal(state.name, "Ann One");
    assert.deepEqual(state.edit.fields.filter(field => field.tab === "opportunities").map(field => [field.key, field.kind, field.value, field.names]), [[PARTNERS_EDIT_KEY, "partners", club.id, { [club.id]: "Club A" }]], "Partners sits in Opportunities, with the player's partners and their names");
    assert.equal(state.edit.fields.find(field => field.key === LEVEL_RANGE_EDIT_KEY)?.value, "Semi Pro", "the same form as the page: the level is on it (issue #844: as a range)");
    assert.ok(!ghl.calls.some(call => call.method !== "GET" && call.method !== "POST"), "reading the form writes nothing to GHL");
    assert.equal(await count(database, "audit_events WHERE action = 'player.edited'"), edited, "and writes no audit row");
  } finally { await proxy.dispose(); }
});

test("the modal's one save: a level change and a partners change go through the real routes, land in D1 and read back; staff are refused on both writes and nothing changes", async () => {
  resetFieldCache();
  const { proxy, database, files } = await importWorld();
  try {
    ghl = { ...fakeGhl([{ ...person("c1", "Ann", "One", { tags: ACTIVE }), customFields: [{ id: "pp", value: ["ST"] }, { id: PLAYING_LEVEL_FIELD_ID, value: "Semi Pro" }] }]), fields: [...FIELDS, LEVEL_FIELD] };
    await seedPlayers(configFor(ghl), database, { id: "admin-1" }, [{ contactId: "c1", status: "active" }]);
    const deps = { database, now: () => Date.parse("2026-12-18T10:00:00Z"), newId: (() => { let next = 0; return () => `p${++next}`; })() };
    const [a, b] = [await createPartner(deps, "admin-1", { name: "Club A" }), await createPartner(deps, "admin-1", { name: "Agency B" })];
    const level = async () => (await database.prepare("SELECT json_extract(list_json, '$.level') AS level FROM player_contacts WHERE contact_id = 'c1'").first<{ level: string }>())?.level;
    const assigned = async () => (await database.prepare("SELECT partner_id FROM player_partners WHERE contact_id = 'c1' ORDER BY partner_id").all<{ partner_id: string }>()).results.map(row => row.partner_id);
    const staff = await cookieFor(database, "staff-1");
    ghl.calls = [];

    const refused = await sendEdit({ contactId: "c1", contact: { [LEVEL_EDIT_KEY]: "Entry Pro" }, partners: { ...partners, ids: [a.id] } }, asUser(database, files, staff, "c1")).then(() => undefined, (error: unknown) => error as EditSaveError);
    assert.equal(refused?.message, "Not allowed.", "staff: the contact write is refused, so the partners are never sent");
    const partnersAlone = await quietly(() => sendEdit({ contactId: "c1", contact: {}, partners: { ...partners, ids: [a.id] } }, asUser(database, files, staff, "c1"))).then(() => undefined, (error: unknown) => error as EditSaveError);
    assert.match(partnersAlone?.message ?? "", /do not have access/, "staff: the partners write is refused on its own");
    assert.deepEqual([await level(), await assigned(), ghl.calls.filter(call => call.method === "PUT").length], ["Semi Pro", [], 0], "nothing changed, GHL never written");

    const saved = await sendEdit({ contactId: "c1", contact: { [LEVEL_EDIT_KEY]: "Entry Pro" }, partners: { ...partners, ids: [a.id, b.id] } }, asUser(database, files, await cookieFor(database, "admin-1"), "c1"));
    assert.deepEqual(saved, { labels: ["Application Playing Level", "Partners"], keys: [LEVEL_EDIT_KEY, PARTNERS_EDIT_KEY] });
    assert.deepEqual(ghl.calls.filter(call => call.method === "PUT").map(call => call.body?.customFields), [[{ id: PLAYING_LEVEL_FIELD_ID, field_value: "Entry Pro" }]], "GHL gets the tier, not the partners (they live in D1)");
    assert.deepEqual([await level(), await assigned()], ["Entry Pro", [b.id, a.id].sort()], "after a reload: the tier in the copy and both partners");
    assert.deepEqual((await audits(database, "player.edited")).map(row => row.metadata.fields), [["Application Playing Level"], ["Partners"]], "one audit row for each write");

    const cleared = await sendEdit({ contactId: "c1", contact: {}, partners: { ...partners, ids: [] } }, asUser(database, files, await cookieFor(database, "admin-1"), "c1"));
    assert.deepEqual([cleared.labels, await assigned()], [["Partners"], []]);
  } finally { await proxy.dispose(); }
});

const window = new Window({ url: "https://portal.test/players" });
Object.assign(globalThis, {
  window, document: window.document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, MutationObserver: window.MutationObserver, DOMRect: window.DOMRect, CustomEvent: window.CustomEvent,
  getComputedStyle: window.getComputedStyle.bind(window), ResizeObserver: window.ResizeObserver, IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0), cancelAnimationFrame: (id: number) => clearTimeout(id),
});
// The modal's controls (Radix select, focus scope) read the DOM classes as globals: lend them every one this window has and Node has not.
for (const name of Object.getOwnPropertyNames(window)) if (/^[A-Z]/.test(name) && !(name in globalThis)) { try { Object.defineProperty(globalThis, name, { value: (window as unknown as Record<string, unknown>)[name], configurable: true, writable: true }); } catch { /* a getter that needs a browser */ } }
const { createRoot } = await import("react-dom/client");
const { PlayerEditLoader } = await import("../src/components/player-edit-loader");

/** Mounts the loader against a `fetch` that answers the form request, lets it settle and answers what the page shows. */
async function openLoader(answer: Response | Promise<Response>, initialTab?: Parameters<typeof PlayerEditLoader>[0]["initialTab"]) {
  const requested: string[] = [];
  globalThis.fetch = (async (input: unknown) => { requested.push(String(input)); return answer; }) as typeof fetch;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(PlayerEditLoader, { contactId: "c 1", playerName: "Ann One", initialTab, onClose: () => undefined, onSaved: () => undefined })));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  const dialog = document.querySelector("[role=dialog]");
  const seen = { requested, text: dialog?.textContent ?? "", tabs: [...document.querySelectorAll("[role=tab]")].map(tab => [tab.textContent, tab.getAttribute("aria-selected")]), buttons: [...(dialog?.querySelectorAll("button") ?? [])].map(button => button.textContent) };
  await act(async () => root.unmount());
  container.remove();
  return seen;
}

test("the Players table's entry point: the loader reads the form for the player, then opens the modal on Overview, or on the tab it is given", async () => {
  const contact = { id: "c1", firstName: "Ann", lastName: "One", email: "ann@example.test", customFields: [{ id: PLAYING_LEVEL_FIELD_ID, value: "Semi Pro" }] };
  const edit = editForm(editSpecs(contact, [...FIELDS, LEVEL_FIELD]), []);
  const state = () => Response.json({ name: "Ann One", edit, guardian: null });
  const overview = await openLoader(state());
  assert.deepEqual(overview.requested, ["/api/players/c%201/edit"], "one read, the ID encoded");
  assert.deepEqual(overview.tabs, [["Overview", "true"], ["GHL Details", "false"], ["Assets", "false"], ["Opportunities", "false"]], "the page's tabs, on Overview");
  const assets = await openLoader(state(), "assets");
  assert.deepEqual(assets.tabs.map(tab => tab[1]), ["false", "false", "true", "false"], "opens on the tab asked for");
  assert.match(assets.text, /CV Link/, "Assets shows CV Link");
  assert.match(overview.text, /Application Playing Level/, "Overview shows the level");
});

test("the Players table's entry point: a player that cannot be edited shows the reason with Close; a read still loading shows Cancel", async () => {
  const refused = await openLoader(Response.json({ error: "The player is not in GHL yet, so it cannot be edited." }, { status: 409 }));
  assert.match(refused.text, /The player is not in GHL yet, so it cannot be edited\./);
  assert.ok(refused.buttons.includes("Close") && !refused.buttons.includes("Save"), "Close, and no Save");
  const denied = await openLoader(Response.json({ error: "Not allowed." }, { status: 403 }));
  assert.match(denied.text, /Not allowed\./);
  const loading = await openLoader(new Promise<Response>(() => undefined));
  assert.ok(loading.buttons.includes("Cancel"), "Cancel while the form comes");
  assert.deepEqual(loading.tabs, [], "no form yet");
});
