import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LeadSession, correctionParentFill, leadSetup, parentPayerFill, parentPayerTagged, withParentPayer } from "../src/lib/lead-prefill";
import { leadPrefill, prefillPatches } from "../src/lib/registration";
import type { ParentPrefill } from "../src/lib/registration";
import { regionNames } from "../src/lib/player-goals";
import { invalidSlots, prefillLogLines } from "../src/lib/prefill-sources";
import { emptySetup } from "../src/lib/payment-plan";
import type { SetupAnswers } from "../src/lib/payment-plan";
import { emptyAnswers } from "../src/lib/onboarding";
import type { GhlField } from "../src/lib/players";
import { PaymentSetupSection } from "../src/components/payment-setup-section";
import { LetterSetupSection } from "../src/components/letter-setup-section";

Object.assign(globalThis, { React });

/* Issue #455 PR 2: the closer form's parent payer (decision 8), Preferred Region and the legacy correction form's parent fields (decision 13). Made-up data only. */
const FIXTURE = JSON.parse(readFileSync(new URL("./fixtures/ghl-fields.json", import.meta.url), "utf8")) as { key: string; name: string; type: string }[];
const FIELDS: GhlField[] = FIXTURE.map(field => ({ id: field.key, name: field.name, fieldKey: field.key, dataType: field.type }));
const TODAY = "2026-12-06", NOW = Date.parse("2026-12-06T02:00:00Z");
const contactOf = (values: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ id: "lead-1", customFields: Object.entries(values).map(([key, value]) => ({ id: `contact.${key}`, value })), ...extra });
const PLAYER = { firstName: "Milo", lastName: "Minor", email: "Milo.Minor@example.test", phone: "+447700900111" };
const PARENT_FIELDS = { parent_name: "  Pat   Parent ", parent_email: "Pat.Parent@Example.test", parent_phone_number: "+447700900222" };
const pick = (values: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
  const lead = leadPrefill(contactOf(values, { ...PLAYER, ...extra }), FIELDS), session = new LeadSession();
  session.pick();
  const setup = withParentPayer(leadSetup({ ...emptySetup(), payerIsPlayer: "yes" }, lead, session, { nowMs: NOW, today: TODAY }), lead.parent, session.edited);
  return { lead, setup, session };
};
const payer = (setup: SetupAnswers) => [setup.payerName, setup.payerEmail, setup.payerPhoneCountry, setup.payerWhatsappNational];

test("a minor lead with Parent fields: a parent pays and the payer fills from Parent Name, Parent Email (lower case) and Parent Phone Number (E.164 split)", () => {
  const { lead, setup } = pick(PARENT_FIELDS, { dateOfBirth: "2011-04-05" });
  assert.deepEqual(lead.parent, { payerName: "Pat Parent", payerEmail: "pat.parent@example.test", payerPhoneCountry: "gb", payerWhatsappNational: "7700900222" });
  assert.deepEqual([setup.payerIsPlayer, setup.payerKind], ["no", "parent"], "under 18 a parent pays");
  assert.deepEqual(payer(setup), ["Pat Parent", "pat.parent@example.test", "gb", "7700900222"]);
  for (const key of ["payerName", "payerEmail", "payerWhatsappNational"] as const) assert.ok(parentPayerTagged(setup, lead.parent, new Set(), key), `${key} carries "from application"`);
  assert.ok(!parentPayerTagged(setup, lead.parent, new Set(["payerName"]), "payerName"), "the label goes on edit");
});

test("a lead with only the player's own fields: a parent payer stays empty, never the player's name, email or phone", () => {
  const minor = pick({}, { dateOfBirth: "2011-04-05" }).setup;
  assert.deepEqual(payer(minor), ["", "", "us", ""]);
  const adult = pick({});
  const toParent = withParentPayer({ ...adult.setup, payerIsPlayer: "no", payerKind: "parent" }, adult.lead.parent, new Set());
  assert.deepEqual(payer(toParent), ["", "", "us", ""]);
  assert.ok(!JSON.stringify(payer(toParent)).includes("Milo"));
});

test("Who pays: switching to a parent after the pick fills only empty, never edited fields; someone else fills nothing; switching back clears nothing", () => {
  const { lead, setup } = pick(PARENT_FIELDS);
  assert.deepEqual([setup.payerIsPlayer, payer(setup)], ["yes", ["", "", "us", ""]], "an adult: the player pays, nothing filled");
  const typed = new Set(["payerName"]);
  const switched = withParentPayer({ ...setup, payerIsPlayer: "no", payerKind: "parent", payerName: "Typed Name" }, lead.parent, typed);
  assert.deepEqual(payer(switched), ["Typed Name", "pat.parent@example.test", "gb", "7700900222"], "the typed name wins");
  const cleared = withParentPayer({ ...switched, payerEmail: "" }, lead.parent, new Set([...typed, "payerEmail"]));
  assert.equal(cleared.payerEmail, "", "an email the closer cleared is not filled again");
  assert.deepEqual(parentPayerFill({ ...setup, payerIsPlayer: "no", payerKind: "other" }, lead.parent, new Set()), {}, "someone else: nothing");
  const back = withParentPayer({ ...switched, payerIsPlayer: "yes", payerKind: "" }, lead.parent, typed);
  assert.deepEqual(payer(back), payer(switched), "back to the player: the values stay");
});

test("no overwrite on a second lead read: a payer field edited while the lead loads keeps the closer's value; a saved value is never replaced", () => {
  const lead = leadPrefill(contactOf(PARENT_FIELDS, { ...PLAYER, dateOfBirth: "2011-04-05" }), FIELDS), session = new LeadSession();
  session.pick(); session.userEdit(["payerName"]);
  const setup = withParentPayer(leadSetup({ ...emptySetup(), payerIsPlayer: "yes", payerName: "Closer Typed" }, lead, session, { nowMs: NOW, today: TODAY }), lead.parent, session.edited);
  assert.deepEqual(payer(setup), ["Closer Typed", "pat.parent@example.test", "gb", "7700900222"]);
  const other = leadPrefill(contactOf({ ...PARENT_FIELDS, parent_name: "Another Parent", parent_email: "another@example.test" }, PLAYER), FIELDS);
  assert.deepEqual(payer(withParentPayer(setup, other.parent, new Set())), payer(setup), "filled values stay when the lead is read again");
  assert.deepEqual(parentPayerFill(setup, other.parent, new Set()), {});
});

test("an invalid Parent Email or Parent Phone Number is left empty with a hint of the raw value, logged by slot name only, and never saved", () => {
  const { lead, setup } = pick({ ...PARENT_FIELDS, parent_email: "pat at example", parent_phone_number: "07700 900222" }, { dateOfBirth: "2011-04-05" });
  assert.deepEqual(payer(setup), ["Pat Parent", "", "us", ""]);
  assert.deepEqual([lead.unmapped.parentEmail, lead.unmapped.parentPhone], [["pat at example"], ["07700 900222"]]);
  assert.deepEqual(invalidSlots(lead.unmapped), ["parentEmail", "parentPhone"]);
  const lines = prefillLogLines("closer", [], invalidSlots(lead.unmapped));
  assert.deepEqual(JSON.parse(lines[0]) as unknown, { event: "prefill_invalid", form: "closer", slots: ["parentEmail", "parentPhone"] });
  assert.ok(!lines.join("").includes("pat at example") && !lines.join("").includes("900222"));
  assert.ok(!JSON.stringify([prefillPatches(lead), setup]).includes("pat at example"), "never in a patch or the setup");
  const html = renderToStaticMarkup(createElement(PaymentSetupSection, { setup, errors: {}, onChange: () => undefined, minor: true, parentHints: { email: lead.unmapped.parentEmail!, phone: lead.unmapped.parentPhone! } }));
  assert.match(html, /The application said: pat at example\. It is not a valid email address/);
  assert.match(html, /The application said: 07700 900222\. It has no country code/);
  const playerPays = renderToStaticMarkup(createElement(PaymentSetupSection, { setup: { ...setup, payerIsPlayer: "yes", payerKind: "" }, errors: {}, onChange: () => undefined, parentHints: { email: ["x"], phone: [] } }));
  assert.doesNotMatch(playerPays, /The application said/, "no hint while the player pays");
});

test("Preferred Region: region names and countries map to region keys, added before the Countries Preferred regions, each once; an unknown name is a hint", () => {
  assert.deepEqual(regionNames(["Asia", "Scandinavia and the Baltics", "Japan", "Mars"]), { regions: ["target_asia", "target_middle_east", "target_nordics", "target_baltics"], unknown: ["Mars"] });
  assert.deepEqual(regionNames("Open to anywhere").regions.length, 10, "Addendum A's 'Open to anywhere' is all ten");
  assert.deepEqual(regionNames(""), { regions: [], unknown: [] });
  const { lead } = pick({ preferred_region: ["North America", "Atlantis"], countries_preferred: "Norway, Canada" });
  assert.equal(lead.goals.targetRegions, "target_north_america,target_nordics");
  assert.deepEqual(lead.unmapped.regions, ["Atlantis"]);
  assert.deepEqual(invalidSlots(lead.unmapped), ["preferredRegion"]);
  const html = renderToStaticMarkup(createElement(LetterSetupSection, { setup: emptySetup(), errors: {}, onChange: () => undefined, today: TODAY, unrecognisedRegions: ["Atlantis"] }));
  assert.match(html, /Not on the list: Atlantis\./);
});

test("legacy correction form: Parent Name and Parent Email Address fill for a guardian where the sent-back answers are empty; saved values win", () => {
  const parent: Pick<ParentPrefill, "payerName" | "payerEmail"> = { payerName: "Pat Parent", payerEmail: "pat.parent@example.test" };
  const guardian = { ...emptyAnswers(), respondentRole: "guardian" };
  assert.deepEqual(correctionParentFill(guardian, parent), { parentName: "Pat Parent", guardianEmail: "pat.parent@example.test" });
  assert.deepEqual(correctionParentFill({ ...guardian, parentName: "Saved Name" }, parent), { guardianEmail: "pat.parent@example.test" });
  assert.deepEqual(correctionParentFill({ ...guardian, parentName: "Saved Name", guardianEmail: "saved@example.test" }, parent), {});
  assert.deepEqual(correctionParentFill(emptyAnswers(), parent), {}, "a player respondent has no parent fields");
  assert.deepEqual(correctionParentFill(guardian, { payerName: "", payerEmail: "" }), {});
});
