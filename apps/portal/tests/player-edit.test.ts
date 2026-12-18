import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChangeLedger } from "@fxp/design-system";
import { PATCH as editRoute } from "../src/app/api/players/[id]/route";
import { POST as refreshRoute } from "../src/app/api/players/[id]/refresh/route";
import { EditFieldsPanel } from "../src/components/player-edit-modal";
import { activityFrom, changeTitle, toPlayerView } from "../src/lib/player-detail";
import type { ActivityInput, PlayerDetail } from "../src/lib/player-detail";
import { EDIT_TABS, applyEdit, checkEdit, editForm, editSpecs } from "../src/lib/player-edit";
import type { GhlContact } from "../src/lib/players";
import { resetFieldCache } from "../src/server/ghl";
import { getPlayerDetail } from "../src/server/player-detail";
import { ACTIVE, configFor, cookieFor, fakeGhl, ghlFetch, importWorld, person, routeRequest, withBindings, seedPlayers } from "./player-import-fixtures";
import type { FakeContact, FakeGhl } from "./player-import-fixtures";

/*
 * The Edit player modal and the change history on Player Detail: which details are editable and where, how a save is checked and written (GHL, then the D1 copy and an
 * audit row), and the "Edited player details" and "Synced with GHL" activity entries. A local D1 and a fake GHL. Names are made up.
 */
Object.assign(globalThis, { React });
let ghl: FakeGhl = fakeGhl();
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = ((input: unknown, init?: RequestInit) => ghlFetch(ghl)(input as string, init)) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

const FIELDS = [
  { id: "ps", name: "Program Status", fieldKey: "contact.program_status", dataType: "MULTIPLE_OPTIONS" },
  { id: "pp", name: "Primary Position", fieldKey: "contact.primary_position", dataType: "MULTIPLE_OPTIONS" },
  { id: "cv", name: "Approved CV Link", fieldKey: "contact.approved_cv_link", dataType: "TEXT" },
  { id: "QP5lJfuYXgq35z3dVK4a", name: "Passport Countries", fieldKey: "contact.passport_countries", dataType: "TEXT" },
  { id: "cp1", name: "Countries Preferred", fieldKey: "contact.countries_preferred", dataType: "TEXT" },
  { id: "cp2", name: "Preferred Countries", fieldKey: "contact.preferred_countries", dataType: "TEXT" },
  { id: "height", name: "Height (cm)", fieldKey: "contact.height_cm", dataType: "TEXT" },
  { id: "style", name: "How would you describe your playing style?", fieldKey: "contact.playing_style", dataType: "LARGE_TEXT" },
  { id: "rLlV5qRoMkRVYgch85zQ", name: "Instagram Handle", fieldKey: "contact.instagram", dataType: "TEXT" },
  { id: "upload", name: "CV Image Upload", fieldKey: "contact.cv_upload", dataType: "FILE_UPLOAD" },
];
const contact: GhlContact = {
  id: "c1", firstName: "Ann", lastName: "One", email: "ann@example.test", phone: "+447700900123", dateOfBirth: "2003-05-01",
  customFields: [{ id: "pp", value: ["ST"] }, { id: "QP5lJfuYXgq35z3dVK4a", value: "Spain" }, { id: "cp1", value: "Poland" }, { id: "cp2", value: "Thailand" }, { id: "height", value: "180" }, { id: "upload", value: { a: { url: "https://x.test/f.pdf" } } }],
};
const TODAY = "2026-11-12";

test("the form: Overview, GHL Details, Assets and Opportunities (issue #659: the page's tabs), each GHL field once, files left out, values as text", () => {
  assert.deepEqual(EDIT_TABS.map(tab => [tab.value, tab.label]), [["overview", "Overview"], ["ghl", "GHL Details"], ["assets", "Assets"], ["opportunities", "Opportunities"]], "the page's names and order");
  const specs = editSpecs(contact, FIELDS), form = editForm(specs);
  const byTab = (tab: string) => form.fields.filter(field => field.tab === tab).map(field => field.label);
  assert.deepEqual(byTab("overview"), ["Date of Birth", "Primary Position", "Passport Countries", "Target Markets"]);
  assert.deepEqual(byTab("ghl"), ["First Name", "Last Name", "Phone", "Email", "Instagram Handle", "Height (cm)", "How would you describe your playing style?"], "the page's shared rows first, then the intake groups");
  assert.deepEqual(byTab("assets"), ["CV Link"]);
  const field = (label: string) => form.fields.find(entry => entry.label === label)!;
  assert.deepEqual([field("Date of Birth").value, field("Primary Position").value, field("Target Markets").value, field("Primary Position").kind, field("How would you describe your playing style?").kind], ["2003-05-01", "ST", "Poland, Thailand", "positions", "textarea"]);
  // Issue #277: the passports are picked from the country list too.
  assert.equal(field("Passport Countries").kind, "passports");
  assert.equal(field("First Name").required, true);
  assert.ok(!JSON.stringify(form).includes("write"), "the browser never gets the write instructions");
  assert.ok(!form.fields.some(entry => entry.label === "CV Image Upload"));
});

test("a save is checked: unknown keys refused, bad values named per field, unchanged values dropped, nothing changed refused", () => {
  const specs = editSpecs(contact, FIELDS);
  assert.equal((checkEdit(specs, { "std.password": "x" }, TODAY) as { error: string }).error, "One of the details cannot be edited here. Reload the page and try again.");
  assert.equal((checkEdit(specs, null, TODAY) as { error: string }).error, "Send the changes to save.");
  const bad = checkEdit(specs, { "std.firstName": " ", "std.email": "nope", "std.dateOfBirth": "2030-01-01", "cf.cv": "javascript:alert(1)", "std.phone": "abc" }, TODAY);
  assert.equal(bad.ok, false);
  assert.deepEqual(!bad.ok && bad.errors, {
    "std.firstName": "First Name is required.", "std.email": "Enter an email address such as name@example.com.", "std.dateOfBirth": "Enter a date of birth in the past.",
    "cf.cv": "Enter a full link starting with https://.", "std.phone": "Enter a phone number with the country code, such as +44 7700 900123.",
  });
  assert.equal((checkEdit(specs, { "std.dateOfBirth": "2003-02-30" }, TODAY) as { errors: Record<string, string> }).errors["std.dateOfBirth"], "Pick a full date.");
  assert.equal((checkEdit(specs, { "std.firstName": " Ann " }, TODAY) as { error: string }).error, "Nothing has changed.");
  const good = checkEdit(specs, { "std.firstName": "Ann", "std.dateOfBirth": "2003-06-01", "cf.pp": "ST, CB, ST" }, TODAY);
  assert.ok(good.ok);
  assert.deepEqual(good.ok && good.changed.map(entry => [entry.spec.label, entry.value]), [["Date of Birth", "2003-06-01"], ["Primary Position", "ST, CB"]]);
});

test("applyEdit: only the changed fields go to GHL, a multiple-choice field as a list, a merged field's other source emptied; the copy reads the same", () => {
  const specs = editSpecs(contact, FIELDS), checked = checkEdit(specs, { "cf.pp": "CB, LB", "cf.cp1": "Japan", "std.lastName": "Two", "std.dateOfBirth": "" }, TODAY);
  assert.ok(checked.ok);
  const { update, contact: next } = applyEdit({ ...contact, contactName: "ann one" }, checked.ok ? checked.changed : []);
  assert.deepEqual(update, { lastName: "Two", dateOfBirth: null, customFields: [{ id: "pp", field_value: ["CB", "LB"] }, { id: "cp1", field_value: "Japan" }, { id: "cp2", field_value: "" }] });
  assert.equal(next.lastName, "Two");
  assert.equal(next.contactName, undefined, "the stale full name is dropped");
  assert.deepEqual(next.customFields?.find(entry => entry.id === "pp")?.value, ["CB", "LB"]);
  assert.equal(contact.customFields?.find(entry => entry.id === "pp")?.value?.toString(), "ST", "the input is not changed");
});

const EMPTY: ActivityInput = { submissions: [], decisions: [], links: [], payments: [], pauses: [] };
test("activity: edits list the changed details and sync names the admin, newest first; the player's own view never shows them", () => {
  assert.equal(changeTitle({ action: "edited", actorName: "Kim Admin", fields: ["Date of Birth", "Primary Position"] }), "Edited player details: Date of Birth, Primary Position by Kim Admin");
  assert.equal(changeTitle({ action: "synced", actorName: null, fields: [] }), "Synced with GHL");
  const changes = [{ id: "a", at: "2026-11-10T10:00:00.000Z", action: "synced" as const, actorName: "Kim Admin", fields: [] }, { id: "b", at: "2026-11-11T10:00:00.000Z", action: "edited" as const, actorName: "Kim Admin", fields: ["Phone"] }];
  const events = activityFrom({ ...EMPTY, changes, pauses: [{ id: "p", startedAt: "2026-11-09T10:00:00.000Z", resumedAt: null, reason: "Injured" }] });
  assert.deepEqual(events.map(event => event.title), ["Edited player details: Phone by Kim Admin", "Synced with GHL by Kim Admin", "Paused: Injured"]);
  const detail = { player: { name: "Ann" }, payment: null, cv: null, submission: null } as unknown as PlayerDetail;
  const own = toPlayerView({ detail: { ...detail, player: { ...detail.player, partners: [], cvUrl: "", videoUrl: "" } as PlayerDetail["player"] }, activityInput: { ...EMPTY, changes }, staffName: null });
  assert.deepEqual(own.activity, []);
  assert.equal(own.edit, undefined);
});

test("markup: the fields panel groups its fields, marks changed ones and shows errors; the ledger strikes the old value; the modal keeps the save error under Save", async () => {
  const form = editForm(editSpecs(contact, FIELDS)), shared = form.fields.filter(field => field.tab === "ghl" && field.group === "Shared contact details"), overview = form.fields.filter(field => field.tab === "overview");
  const values = Object.fromEntries(form.fields.map(field => [field.key, field.value]));
  const markup = renderToStaticMarkup(createElement(EditFieldsPanel, { fields: shared, values: { ...values, "std.firstName": "" }, errorOf: field => (field.key === "std.firstName" ? "First Name is required." : ""), dirtyKeys: new Set(["std.firstName"]), busy: false, onChange: () => undefined, onBlur: () => undefined }));
  assert.deepEqual([...markup.matchAll(/<legend>([^<]+)<\/legend>/g)].map(match => match[1]), ["Shared contact details"]);
  assert.match(markup, /<div class="wizard-field is-dirty"><label[^>]*>First Name \*<\/label><input [^>]*aria-invalid="true"[^>]*name="std.firstName"/);
  assert.match(markup, /<p id="[^"]+" class="field-error" role="alert">First Name is required\.<\/p>/);
  assert.match(markup, /Instagram Handle/, "the page's shared rows: names, phone, email and Instagram");
  const overviewTab = renderToStaticMarkup(createElement(EditFieldsPanel, { fields: overview, values, errorOf: () => "", dirtyKeys: new Set(), busy: false, onChange: () => undefined, onBlur: () => undefined }));
  assert.deepEqual([...overviewTab.matchAll(/<legend>([^<]+)<\/legend>/g)].map(match => match[1]), ["Player Information"]);
  // Issue #365: DD/MM/YYYY in every locale; the hidden input keeps the ISO value.
  assert.doesNotMatch(overviewTab, /type="date"/);
  assert.match(overviewTab, /<span class="ds-date-picker__value">01\/05\/2003<\/span>.*<input type="hidden" name="std.dateOfBirth" value="2003-05-01"\/>/);
  assert.doesNotMatch(overviewTab, /Guardian/, "the guardian shows when the tab is given it");
  const withGuardian = renderToStaticMarkup(createElement(EditFieldsPanel, { fields: overview, values, errorOf: () => "", dirtyKeys: new Set(), busy: false, guardian: null, onChange: () => undefined, onBlur: () => undefined }));
  assert.match(withGuardian, /<legend>Guardian<\/legend><p class="muted player-edit__note">No guardian saved\. The player manages their guardian in their own Settings/);
  const ledger = renderToStaticMarkup(createElement(ChangeLedger, { items: [{ key: "k", label: "Phone", group: "Contact", before: "+44 1", after: "" }], onUndo: () => undefined }));
  assert.match(ledger, /1 change<\/span>/);
  assert.match(ledger, /<del class="ds-ledger__before"><span class="sr-only">Was <\/span>\+44 1<\/del>.*<ins class="ds-ledger__after"><span class="sr-only">Now <\/span>Empty<\/ins>/);
  assert.match(ledger, /aria-label="Undo Phone">Undo<\/button>/);
  assert.match(renderToStaticMarkup(createElement(ChangeLedger, { items: [] })), /No changes yet\./);
  const source = await readFile("src/components/player-edit-modal.tsx", "utf8");
  assert.match(source, /<Modal open onClose=\{close\} size="2xl" title="Edit player"/);
  assert.ok(source.indexOf("Save changes") < source.indexOf("player-edit__error"), "the save error renders below the Save button");
  assert.match(source, /Discard changes/, "closing with changes asks first");
});

const withFields = (contacts: FakeContact[]): FakeGhl => ({ ...fakeGhl(contacts), fields: FIELDS });
const audits = async (database: D1Database) => (await database.prepare("SELECT action, actor_user_id, metadata_json FROM audit_events WHERE action LIKE 'player.%ed' ORDER BY created_at, rowid").all<{ action: string; actor_user_id: string; metadata_json: string }>()).results;

test("PATCH /api/players/[id]: admins only and same origin; a save writes GHL, then the copy and one audit row; bad values 400 per field; GHL failing writes nothing", async () => {
  resetFieldCache();
  const { proxy, database, files } = await importWorld();
  try {
    ghl = withFields([{ ...person("c1", "Ann", "One", { tags: ACTIVE }), dateOfBirth: "2003-05-01", customFields: [{ id: "pp", value: ["ST"] }] }]);
    await seedPlayers(configFor(ghl), database, { id: "admin-1" }, [{ contactId: "c1", status: "active" }]);
    const edit = (body: unknown, cookie = "", origin?: string) => editRoute(routeRequest("/api/players/c1", body, cookie, "PATCH", origin), { params: Promise.resolve({ id: "c1" }) });
    await withBindings(database, files, async () => {
      const admin = await cookieFor(database, "admin-1");
      assert.equal((await edit({ changes: { "std.lastName": "Two" } })).status, 401);
      assert.equal((await edit({ changes: { "std.lastName": "Two" } }, await cookieFor(database, "staff-1"))).status, 403);
      assert.equal((await edit({ changes: { "std.lastName": "Two" } }, admin, "https://evil.test")).status, 403);
      ghl.calls = [];
      const bad = await edit({ changes: { "std.email": "nope" } }, admin);
      assert.equal(bad.status, 400);
      assert.deepEqual(await bad.json(), { error: "Some details need a fix before they can be saved.", errors: { "std.email": "Enter an email address such as name@example.com." } });
      assert.equal((await edit({ changes: { "std.secret": "x" } }, admin)).status, 400);
      assert.ok(!ghl.calls.some(call => call.method === "PUT"), "a refused save never reaches GHL");
      // GHL failing: 503 and nothing in D1.
      ghl.fail = 500;
      const failed = await edit({ changes: { "std.lastName": "Two" } }, admin);
      assert.equal(failed.status, 503);
      assert.match(((await failed.json()) as { error: string }).error, /nothing was saved/);
      assert.deepEqual(await audits(database), []);
      ghl.fail = undefined; ghl.calls = [];
      const saved = await edit({ changes: { "std.lastName": "Two", "std.dateOfBirth": "2003-06-01", "cf.pp": "CB" } }, admin);
      assert.equal(saved.status, 200);
      assert.deepEqual(await saved.json(), { fields: ["Last Name", "Date of Birth", "Primary Position"] });
      assert.deepEqual(ghl.calls.filter(call => call.method === "PUT").map(call => call.body), [{ lastName: "Two", dateOfBirth: "2003-06-01", customFields: [{ id: "pp", field_value: ["CB"] }] }]);
      const row = await database.prepare("SELECT last_name, status, contact_json FROM player_contacts WHERE contact_id = 'c1'").first<{ last_name: string; status: string; contact_json: string }>();
      assert.deepEqual([row?.last_name, row?.status], ["Two", "active"]);
      assert.match(String(row?.contact_json), /"dateOfBirth":"2003-06-01"/);
      assert.deepEqual((await audits(database)).map(entry => [entry.action, entry.actor_user_id, JSON.parse(entry.metadata_json)]), [["player.edited", "admin-1", { contactId: "c1", fields: ["Last Name", "Date of Birth", "Primary Position"] }]]);
      // Sync with GHL records its own entry; both show in the activity, newest first, with the admin's name, and the page carries the edit form.
      assert.equal((await refreshRoute(routeRequest("/api/players/c1/refresh", {}, admin, "POST"), { params: Promise.resolve({ id: "c1" }) })).status, 200);
      const detail = await getPlayerDetail(configFor(ghl), database, "c1");
      assert.deepEqual(detail?.activity.map(event => event.title).slice(0, 2), ["Synced with GHL by admin-1 name", "Edited player details: Last Name, Date of Birth, Primary Position by admin-1 name"]);
      assert.equal(detail?.player.positions.join(), "CB");
      assert.equal(detail?.edit?.fields.find(field => field.key === "std.lastName")?.value, "Two");
    });
    // Staging (GHL read-only): the GHL write is skipped, the copy and the audit row are still written.
    await withBindings(database, files, async () => {
      ghl.calls = [];
      const response = await edit({ changes: { "std.firstName": "Annie" } }, await cookieFor(database, "admin-1"));
      assert.equal(response.status, 200);
      assert.ok(!ghl.calls.some(call => call.method === "PUT"));
      assert.equal((await database.prepare("SELECT first_name FROM player_contacts WHERE contact_id = 'c1'").first<{ first_name: string }>())?.first_name, "Annie");
    }, { GHL_READ_ONLY: "true" });
  } finally { await proxy.dispose(); }
});
