import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LEVEL_TIERS, playerTier } from "../src/lib/levels";
import { LEVEL_EDIT_KEY, LEVEL_RANGE_EDIT_KEY, applyEdit, checkEdit, editForm, editSpecs } from "../src/lib/player-edit";
import { PLAYING_LEVEL_FIELD_ID, mapPlayer, matchFieldDefs } from "../src/lib/players";
import type { Player } from "../src/lib/players";
import { playerMenuItems } from "../src/components/players-page";
import type { PlayerMenuHandlers } from "../src/components/players-page";
import { EditFieldsPanel } from "../src/components/player-edit-modal";
import { fitContext } from "../src/server/opportunity-requests";
import { paidHome } from "../src/server/paid-home";
import { unpaidHome } from "../src/server/unpaid-home";
import { wizardSteps } from "../src/lib/player-wizard";
import { PATCH as editRoute } from "../src/app/api/players/[id]/route";
import { ACTIVE, FIELDS, audits, configFor, cookieFor, count, fakeGhl, ghlFetch, importWorld, person, routeRequest, seedPlayers, withBindings } from "./player-import-fixtures";
import type { FakeGhl } from "./player-import-fixtures";
import { openPortalDb } from "./portal-db";

Object.assign(globalThis, { React });

/*
 * Issue #635: admins set a player's level (tier). The GHL tier (Application Playing Level) comes before the plan's everywhere the portal reads a level; the save is the
 * Edit player save (GHL, then the D1 copy and a `player.edited` audit row), from Set level… on the Players list and from Edit player.
 */
const LEVEL_FIELD = { id: PLAYING_LEVEL_FIELD_ID, name: "What level are you currently playing?", fieldKey: "contact.application_playing_level", dataType: "SINGLE_OPTIONS" };

test("playerTier: the GHL tier beats the plan's (AC 4); the plan's fills in when GHL names no tier (AC 5); free text that is not a tier is none", () => {
  assert.equal(playerTier("Mid-Level Pro", "Semi Pro"), "Mid-Level Pro", "AC 4");
  assert.equal(playerTier("", "Amateur"), "Amateur", "AC 5");
  assert.equal(playerTier(null, "amateur"), "Amateur", "case is ignored");
  assert.equal(playerTier("Galactic", "Amateur"), "Amateur", "a GHL value that is not a tier falls through");
  assert.equal(playerTier(undefined, "Semi Pro lower"), null, "plan free text that is not a tier matches nothing (#179)");
  assert.equal(playerTier(null, null), null);
});

test("Edit player: Application Playing Level is on the Overview tab (where the page shows Level), no longer under GHL Details; issue #844: as a From/To range field", () => {
  const contact = { id: "c-1", customFields: [{ id: PLAYING_LEVEL_FIELD_ID, value: "Semi Pro" }] };
  const field = editForm(editSpecs(contact, [...FIELDS, LEVEL_FIELD])).fields.find(entry => entry.key === LEVEL_RANGE_EDIT_KEY);
  assert.deepEqual(field && { tab: field.tab, group: field.group, kind: field.kind, value: field.value, label: field.label },
    { tab: "overview", group: "Player Information", kind: "levelRange", value: "Semi Pro", label: "Application Playing Level" });
  assert.equal(editSpecs(contact, [...FIELDS, LEVEL_FIELD]).filter(spec => spec.key === LEVEL_EDIT_KEY).length, 1, "the field once");
});

test("every tier round-trips: the save writes the tier name to GHL exactly and mapPlayer reads the same tier back from the copy", () => {
  const specs = editSpecs({ id: "c-1", customFields: [] }, [...FIELDS, LEVEL_FIELD]), defs = matchFieldDefs([...FIELDS, LEVEL_FIELD]);
  for (const tier of LEVEL_TIERS) {
    const checked = checkEdit(specs, { [LEVEL_EDIT_KEY]: tier.toUpperCase() });
    assert.ok(checked.ok, tier);
    const { update, contact } = applyEdit({ id: "c-1", customFields: [] }, checked.changed);
    assert.deepEqual(update.customFields, [{ id: PLAYING_LEVEL_FIELD_ID, field_value: tier }], `${tier}: the tier name, as written`);
    assert.equal(mapPlayer(contact, defs).level, tier, `${tier}: read back as the same tier`);
  }
});

test("a level is changed, never cleared (AC 9): empty or free text is refused; an untouched value that is not a tier is kept", () => {
  const specs = editSpecs({ id: "c-1", customFields: [{ id: PLAYING_LEVEL_FIELD_ID, value: "Amateur or youth" }] }, [...FIELDS, LEVEL_FIELD]);
  for (const value of ["", "Galactic"]) {
    const checked = checkEdit(specs, { [LEVEL_EDIT_KEY]: value });
    assert.ok(!checked.ok && checked.errors[LEVEL_EDIT_KEY] === "Pick a level from the list.", JSON.stringify(value));
  }
  const kept = checkEdit(specs, { [LEVEL_EDIT_KEY]: "Amateur or youth" });
  assert.ok(!kept.ok && kept.error === "Nothing has changed.", "the untouched option text is no change and no error");
});

test("the Edit player From and To dropdowns each have exactly the 7 tiers; a value that is not a tier shows nothing picked (issue #844: From and To)", () => {
  const field = { key: LEVEL_RANGE_EDIT_KEY, label: "Application Playing Level", tab: "overview" as const, group: "Player Information", kind: "levelRange" as const, value: "Amateur or youth" };
  const render = (value: string) => renderToStaticMarkup(React.createElement(EditFieldsPanel, { fields: [field], values: { [LEVEL_RANGE_EDIT_KEY]: value }, errorOf: () => "", dirtyKeys: new Set(), busy: false, onChange: () => undefined, onBlur: () => undefined }));
  const options = (html: string) => [...html.matchAll(/<option[^>]*value="([^"]*)"/g)].map(match => match[1]).filter(Boolean);
  // The hidden native mirror's empty value is the design system's placeholder; each list has the 7 tiers only.
  assert.deepEqual(options(render("Entry Pro")), [...LEVEL_TIERS, ...LEVEL_TIERS], "the 7 tiers in each, no empty or No level option");
  const shown = (html: string) => [...html.matchAll(/fxp-dropdown__summary[^>]*>([^<]*)</g)].map(match => match[1]);
  assert.deepEqual(shown(render("Amateur or youth")), ["Choose a level", "Choose a level"], "not a tier: nothing picked");
  assert.deepEqual(shown(render("low  pro")), ["Entry Pro", "Entry Pro"], "a tier: picked in both");
  assert.deepEqual(shown(render("Entry Semi Pro to Semi Pro")), ["Entry Semi Pro", "Semi Pro"], "a range: its two ends");
});

test("the Players row menu: Set level… only when the page offers it (admins); never on a registration", () => {
  const handlers: PlayerMenuHandlers = { view: () => undefined, open: () => undefined, copy: () => undefined, workflow: () => undefined };
  const row = { id: "c-1", name: "Ada", status: "active", cvUrl: "", videoUrl: "", tmUrl: "" } as unknown as Player;
  const labels = (entries: ReturnType<typeof playerMenuItems>) => entries.flatMap(entry => ("label" in entry ? [entry.label] : []));
  assert.ok(labels(playerMenuItems(row, { ...handlers, setLevel: () => undefined })).includes("Set level…"));
  assert.ok(!labels(playerMenuItems(row, handlers)).includes("Set level…"));
  assert.deepEqual(labels(playerMenuItems({ ...row, registration: { status: "awaiting_payment", submittedAt: "t" } } as Player, { ...handlers, setLevel: () => undefined })), ["View registration"]);
});

// ---------- Matching and the Homes (AC 4, 5) ----------

const NOW = Date.parse("2026-12-09T10:00:00Z"), ZONE = "Europe/London";
/** A flow 2 player (account p-1, contact c-1) whose newest plan's level is `plan` and whose contact copy's GHL tier is `ghl`, and one open ST opportunity at Mid-Level Pro and one at Amateur. */
async function world(ghl: string, plan: string) {
  const opened = await openPortalDb(), { database } = opened;
  const run = (sql: string, ...binds: unknown[]) => database.prepare(sql).bind(...binds).run();
  await run("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('p-1','Pia Player','pia@example.test','player','active',1)");
  await run("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,list_json,added_by,created_at,updated_at) VALUES ('c-1','Pia','Player','pia@example.test','active',?,'a','t','t')", JSON.stringify({ level: ghl }));
  await run(`INSERT INTO onboarding_submissions(id,player_email,ghl_contact_id,answers_json,files_json,status,submitted_at,flow_version,player_account_id)
    VALUES ('s-1','pia@example.test','c-1','{}','[]','funds_received','2026-12-01T00:00:00Z',2,'p-1')`);
  await run(`INSERT INTO payment_plans (submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, offer_expires_on, country, settlement_currency, payer_name, payer_email, payer_whatsapp, playing_level, created_at, updated_at)
    VALUES ('s-1', 'PIA001', 'REF-s-1', 'one_window', '[]', 'full', 250000, 263000, 13000, '2026-12-31', 'PH', 'EUR', 'Payer', 'p@example.test', '+63900', ?, 't', 't')`, plan);
  for (const [id, tier] of [["mid", "Mid-Level Pro"], ["am", "Amateur"]])
    await run(`INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, created_at, updated_at, division, positions_json, status)
      VALUES (?,'SE',?,'ST','trial','2026-12-05','any','t','t','Division 2','["ST"]','open')`, id, tier);
  return opened;
}

// Issue #764: the level is a minimum, so a Mid-Level Pro player also fits the Amateur row.
for (const [label, ghl, plan, tier, fits] of [["AC 4: GHL Mid-Level Pro, plan Semi Pro", "Mid-Level Pro", "Semi Pro", "Mid-Level Pro", ["am", "mid"]], ["AC 5: no GHL tier, plan Amateur", "", "Amateur", "Amateur", ["am"]]] as const) {
  test(`${label}: matching, the unpaid Home and the paid Home all use ${tier}`, async () => {
    const { proxy, database } = await world(ghl, plan);
    try {
      const profile = { positions: ["ST"], passports: ["Brazil"] }, deps = { database, zone: ZONE, now: () => NOW };
      assert.equal((await fitContext(database, "p-1", profile, ZONE, NOW)).player.tier, tier, "fitContext");
      const unpaid = await unpaidHome(deps, { id: "p-1", name: "Pia Player" }, { ...profile, passportRegion: "Non-EU" });
      assert.equal(unpaid.cv.level, plan, "the unpaid Home's card: the closer's level only (#777 AC6)");
      if (tier !== plan) assert.doesNotMatch(JSON.stringify({ ...unpaid, opportunities: [], market: null }), new RegExp(tier), "the admin's level is not in the page data");
      assert.deepEqual(unpaid.opportunities.map(card => card.id), fits, "the unpaid Home's matches");
      assert.equal((await paidHome(deps, { id: "p-1", name: "Pia Player" }, profile, wizardSteps({ onboarding: null, cv: null, video: null }))).opportunities, fits.length, "the paid Home counts those that fit");
    } finally { await proxy.dispose(); }
  });
}

test("#777 AC7: an admin's level and none on the plan: the unpaid Home's card shows no level", async () => {
  const { proxy, database } = await world("Mid-Level Pro", "");
  try {
    const unpaid = await unpaidHome({ database, zone: ZONE, now: () => NOW }, { id: "p-1", name: "Pia Player" }, { positions: ["ST"], passports: ["Brazil"], passportRegion: "Non-EU" });
    assert.equal(unpaid.cv.level, null);
  } finally { await proxy.dispose(); }
});

// ---------- The save (AC 2, 7, 8) ----------

let ghl: FakeGhl = fakeGhl();
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = ((input: unknown, init?: RequestInit) => ghlFetch(ghl)(input as string, init)) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

test("Set level saves Entry Pro through the Edit player save: GHL gets the tier, list_json.level is Entry Pro, a player.edited row lists the field, and no alert is sent (AC 2, 7); staff get 403 (AC 8)", async () => {
  const { proxy, database, files } = await importWorld();
  try {
    ghl = { ...fakeGhl([{ ...person("c-l", "Lee", "Level", { tags: ACTIVE }), customFields: [{ id: "pp", value: ["ST"] }, { id: PLAYING_LEVEL_FIELD_ID, value: "Semi Pro" }] }]), fields: [...FIELDS, LEVEL_FIELD] };
    await seedPlayers(configFor(ghl), database, { id: "admin-1" }, [{ contactId: "c-l", status: "active" }]);
    const level = async () => (await database.prepare("SELECT json_extract(list_json, '$.level') AS level FROM player_contacts WHERE contact_id = 'c-l'").first<{ level: string }>())?.level;
    assert.equal(await level(), "Semi Pro");
    const notifications = await count(database, "notifications");
    const save = async (user: string, value: string) => withBindings(database, files, async () => editRoute(routeRequest("/api/players/c-l", { changes: { [LEVEL_EDIT_KEY]: value } }, await cookieFor(database, user), "PATCH"), { params: Promise.resolve({ id: "c-l" }) }));

    const denied = await save("staff-1", "Mid-Level Pro");
    assert.equal(denied.status, 403, "a staff user is refused");
    assert.ok(!ghl.calls.some(call => call.method === "PUT"), "nothing written for staff");

    const saved = await save("admin-1", "Entry Pro");
    assert.equal(saved.status, 200);
    assert.deepEqual(await saved.json(), { fields: ["Application Playing Level"] });
    assert.deepEqual(ghl.calls.filter(call => call.method === "PUT").map(call => call.body?.customFields), [[{ id: PLAYING_LEVEL_FIELD_ID, field_value: "Entry Pro" }]], "GHL first, the tier name exactly");
    assert.equal(await level(), "Entry Pro", "the D1 copy");
    assert.deepEqual((await audits(database, "player.edited")).map(row => row.metadata), [{ contactId: "c-l", fields: ["Application Playing Level"] }]);
    assert.equal(await count(database, "notifications"), notifications, "no alert");
    assert.equal((await save("admin-1", "")).status, 400, "no way to clear the level");
  } finally { await proxy.dispose(); }
});
