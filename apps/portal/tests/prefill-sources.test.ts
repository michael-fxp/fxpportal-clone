import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ORIGIN_RANK, PREFILL_SOURCES, REMOVED_READS, fieldsFor, ghlSources, invalidSlots, missingSources, prefillLogLines, slotsOf } from "../src/lib/prefill-sources";
import type { PrefillSlot, PrefillSource } from "../src/lib/prefill-sources";
import { matchLabels } from "../src/lib/players";
import type { GhlField } from "../src/lib/players";
import { leadPrefill, leadWhatsapp, prefillPatches } from "../src/lib/registration";
import { unmatchedPurpose } from "../src/lib/player-goals";
import { emptySetup } from "../src/lib/payment-plan";
import { LetterSetupSection } from "../src/components/letter-setup-section";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buildCvPrefill } from "../src/lib/cv-prefill";
import { countryCode } from "../src/lib/field-lists";

Object.assign(globalThis, { React });

/* Issue #455 (PR 1): the one prefill sources table, checked against the location's refreshed field list (staging `ghl_fields`, 6 Dec 2026, keys, names and types only). */
type FixtureField = { key: string; name: string; type: string };
const FIXTURE = JSON.parse(readFileSync(new URL("./fixtures/ghl-fields.json", import.meta.url), "utf8")) as FixtureField[];
/** The fixture as the code sees the location's fields (the key stands in for the GHL ID, which the fixture leaves out). */
const asFields = (list: readonly FixtureField[]): GhlField[] => list.map(field => ({ id: field.key, name: field.name, fieldKey: field.key, dataType: field.type }));
const FIELDS = asFields(FIXTURE);
const SLOTS = Object.keys(PREFILL_SOURCES) as PrefillSlot[];

/** Each GHL source the field list does not have: the name with that key, and the name matched the way the code matches (`matchLabels`, best match first). */
function unknownSources(list: readonly FixtureField[]): string[] {
  const fields = asFields(list), problems: string[] = [];
  for (const slot of SLOTS) for (const source of ghlSources(slot)) {
    if (!list.some(field => field.key === source.key && field.name === source.name)) problems.push(`${slot}: "${source.name}" (${source.key}) is not in the field list`);
    const best = matchLabels(fields, { wanted: [source.name] }).wanted[0];
    if (best?.fieldKey !== source.key) problems.push(`${slot}: "${source.name}" matches ${best?.fieldKey ?? "nothing"}, not ${source.key}`);
  }
  return problems;
}

test("the fixture holds keys, names and types only (no GHL IDs, no contact values)", () => {
  assert.equal(FIXTURE.length, 229);
  for (const field of FIXTURE) { assert.deepEqual(Object.keys(field).sort(), ["key", "name", "type"]); assert.match(field.key, /^contact\.[a-z0-9_]+$/); }
});

test("every GHL name and key in prefill-sources.ts is in the refreshed field list, and the code's name match finds that field", () => {
  assert.deepEqual(unknownSources(FIXTURE), []);
  assert.deepEqual(missingSources(FIELDS, "closer"), []);
  assert.deepEqual(missingSources(FIELDS, "cv"), []);
  assert.deepEqual(missingSources(FIELDS, "footage"), []);
  assert.deepEqual(missingSources(FIELDS, "legacy"), []);
});

test("the check fails when a mapped field disappears from the list", () => {
  const without = FIXTURE.filter(field => field.key !== "contact.call_day");
  assert.deepEqual(unknownSources(without), ['callDay: "Call Day" (contact.call_day) is not in the field list', 'callDay: "Call Day" matches nothing, not contact.call_day']);
  assert.deepEqual(missingSources(asFields(without), "closer"), ["callDay"]);
  assert.deepEqual(missingSources(asFields(without), "cv"), [], "the CV form does not read it");
});

test("the 6 names still missing are not read, and none of them is in the field list", () => {
  assert.deepEqual(Object.keys(REMOVED_READS).sort(), ["Citizenship", "Goal Move", "Goal Purpose", "Nationality", "Struggles", "Target Regions"]);
  const tableNames = SLOTS.flatMap(slot => ghlSources(slot).map(source => source.name));
  for (const name of Object.keys(REMOVED_READS)) {
    assert.ok(!tableNames.includes(name), `${name} is still read`);
    assert.deepEqual(matchLabels(FIELDS, { wanted: [name] }).wanted, [], `${name} exists now: map it`);
  }
  // The 7 that exist now stay mapped.
  for (const name of ["Next Move Purpose", "Call Day", "Countries Already Tried", "Call Question", "Story Picked", "Intake CV Upload", "Application Video Link"]) assert.ok(tableNames.includes(name), name);
});

test("source order is fixed: Pre-Call, then Application, then the standard field", () => {
  for (const slot of SLOTS) {
    const ranks = (PREFILL_SOURCES[slot].sources as readonly PrefillSource[]).map(source => ORIGIN_RANK[source.origin]);
    const sorted = [...ranks].sort((a, b) => a - b);
    assert.deepEqual(ranks, sorted, slot);
  }
  assert.ok(!(PREFILL_SOURCES.country.sources as readonly PrefillSource[]).some(source => source.origin === "standard" && source.field === "country"), "issue #907: GHL's Country is mostly the location's default");
  assert.ok(slotsOf("closer").includes("whatsapp") && !slotsOf("cv").includes("whatsapp"));
});

/* ---------- Passports: one order in both forms ---------- */

const PASSPORT_VALUES = { "contact.list_of_passports": "Germany", "contact.passport": "France", "contact.passports_held": "Spain", "contact.passport_countries": "Italy" };
const contactWith = (values: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ id: "lead-1", customFields: Object.entries(values).map(([id, value]) => ({ id, value })), ...extra });

test("passports read Passport Countries > Passports Held > Passport > List of Passports, the same in the closer form and the CV form", () => {
  assert.deepEqual(fieldsFor(FIELDS, ["passports"]).passports.map(field => field.fieldKey ?? field.id),
    ["QP5lJfuYXgq35z3dVK4a", "contact.passport_countries", "contact.passports_held", "contact.passport", "contact.list_of_passports"], "the confirmed ID first");
  const closer = leadPrefill(contactWith(PASSPORT_VALUES), FIELDS).passports;
  assert.equal(closer, "IT, ES, FR, DE");
  const cv = buildCvPrefill({ record: null, contact: contactWith(PASSPORT_VALUES), fields: FIELDS }).answers.personal.passport;
  assert.deepEqual(cv.split(/,\s*/).map(name => countryCode(name).toUpperCase()).join(", "), closer, "same order in the CV form");
});

/* ---------- WhatsApp Number before the standard phone ---------- */

test("WhatsApp: WhatsApp Number (PHONE) is read before the standard phone", () => {
  const lead = (values: Record<string, unknown>, phone?: string) => leadPrefill(contactWith(values, phone ? { phone } : {}), FIELDS);
  const both = lead({ "contact.whatsapp_number": "+447700900123" }, "+12025550147");
  assert.deepEqual([both.phoneCountry, both.whatsappNational], ["gb", "7700900123"], "WhatsApp Number wins");
  const standardOnly = lead({}, "+12025550147");
  assert.deepEqual([standardOnly.phoneCountry, standardOnly.whatsappNational], ["us", "2025550147"], "no WhatsApp Number: the standard phone");
  assert.deepEqual(leadWhatsapp("07700 900123", "+12025550147"), { phoneCountry: "us", whatsappNational: "2025550147" }, "a WhatsApp Number without a dialling code gives way");
  assert.deepEqual(leadWhatsapp("07700 900123", ""), { phoneCountry: "", whatsappNational: "07700900123" }, "else it is used as typed");
  // The CV form's phone is unchanged: the registration answers, then the standard phone.
  assert.equal(buildCvPrefill({ record: null, contact: contactWith({ "contact.whatsapp_number": "+447700900123" }, { phone: "+12025550147" }), fields: FIELDS }).answers.contact.phone, "+12025550147");
});

/* ---------- Logs: event names only ---------- */

test("logs carry the event name, the form and slot names only: never values, emails, phones or IDs", () => {
  const contact = contactWith({ "contact.primary_position": "Sweeper-keeper", "contact.passport_countries": "Narnia", "contact.whatsapp_number": "+447700900123" },
    { email: "secret.player@example.test", phone: "+12025550147" });
  const lead = leadPrefill(contact, FIELDS.filter(field => field.fieldKey !== "contact.story_picked"));
  const lines = prefillLogLines("closer", missingSources(FIELDS.filter(field => field.fieldKey !== "contact.story_picked"), "closer"), invalidSlots(lead.unmapped));
  assert.deepEqual(lines.map(line => JSON.parse(line) as unknown), [
    { event: "prefill_source_missing", form: "closer", slots: ["storyPicked"] },
    { event: "prefill_invalid", form: "closer", slots: ["positions", "passports"] },
  ]);
  for (const secret of ["Sweeper", "Narnia", "7700900123", "2025550147", "secret.player", "lead-1", "contact."]) assert.ok(!lines.join("\n").includes(secret), secret);
  assert.deepEqual(prefillLogLines("cv", [], []), [], "nothing to report: no line");
});

/* ---------- An unknown Next Move Purpose: empty field, a hint with the raw value, a prefill_invalid line, nothing saved ---------- */

test("an unknown Next Move Purpose leaves What it's for empty, comes back as an unmapped hint, is logged by slot name only and is never in a patch", () => {
  const raw = "Unknown Secret Purpose XYZ";
  assert.deepEqual(unmatchedPurpose(raw), [raw]);
  assert.deepEqual(unmatchedPurpose("Earn a living from football"), [], "a listed option is no hint");
  assert.deepEqual(unmatchedPurpose(["  "]), [], "blank is no hint");
  assert.deepEqual(unmatchedPurpose(`${raw} ${"x".repeat(300)}`)[0].length, 200, "within 200 characters");
  const lead = leadPrefill(contactWith({ "contact.next_move_purpose": raw }), FIELDS);
  assert.deepEqual([lead.goals.goalPurposes, lead.goals.goalPurposeOther], ["", ""], "the field stays empty");
  assert.deepEqual(lead.unmapped.purposes, [raw]);
  assert.deepEqual(leadPrefill(contactWith({ "contact.next_move_purpose": "Earn a living from football" }), FIELDS).unmapped.purposes, []);
  // Never saved: the patches the form applies (and so the saved setup) hold no trace of it.
  assert.ok(!JSON.stringify(prefillPatches(lead)).includes("Secret"));
  assert.deepEqual(invalidSlots(lead.unmapped), ["nextMovePurpose"]);
  const lines = prefillLogLines("closer", [], invalidSlots(lead.unmapped));
  assert.deepEqual(lines.map(line => JSON.parse(line) as unknown), [{ event: "prefill_invalid", form: "closer", slots: ["nextMovePurpose"] }]);
  assert.ok(!lines.join("\n").includes("Secret"), "the log holds no value");
  // The closer form shows the raw value under What it's for with the list picker's note; without one, no note.
  const html = renderToStaticMarkup(createElement(LetterSetupSection, { setup: emptySetup(), errors: {}, onChange: () => undefined, today: "2026-12-06", unrecognisedPurposes: [raw] }));
  assert.match(html, /Unrecognised: pick from the list/);
  assert.match(html, /Not on the list: Unknown Secret Purpose XYZ\./);
  assert.doesNotMatch(renderToStaticMarkup(createElement(LetterSetupSection, { setup: emptySetup(), errors: {}, onChange: () => undefined, today: "2026-12-06" })), /Unrecognised: pick from the list/);
});
