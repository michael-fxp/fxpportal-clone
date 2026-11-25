// Issue #277: positions and passports picked from fixed lists with sensible rules. The shared list module, its normalisers, the clash warning, the strict server checks
// (free text refused) and matching with clean values.
import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_PASSPORTS, MAX_POSITIONS, PASSPORT_OPTIONS, POSITIONS, POSITION_FAMILIES, POSITION_PICKER_OPTIONS, normalizePassport, normalizePassports, normalizePosition, normalizePositions,
  passportName, passportRegionOf, passportsText, positionClash, positionFamily, strictPassports, strictPositions,
} from "../src/lib/field-lists";
import { POSITIONS as PLAYER_POSITIONS } from "../src/lib/players";
import { countryCode, positionCode } from "../src/lib/player-detail";
import { fitsOpportunity, matchOpportunities } from "../src/lib/opportunities";
import type { LiveOpportunity, Opportunity } from "../src/lib/opportunities";
import { validateSetup } from "../src/lib/payment-plan";
import { leadPrefill, prefillPatches } from "../src/lib/registration";
import { cvSubmitErrors } from "../src/lib/cv-answers";
import type { CvAnswers } from "../src/lib/cv-answers";
import { checkEdit, editSpecs, normalizeEdit, positionsForGhl, applyEdit } from "../src/lib/player-edit";
import { fieldCheckRows, unmappedOf } from "../src/lib/field-check";
import { LETTER_SETUP } from "./onboarding-fixtures";

test("the position list: 10 codes in 4 families (Goalkeeper, Defense, Midfield, Attack), every code in exactly one family, max 3", () => {
  assert.deepEqual([...POSITIONS], ["GK", "RB", "CB", "LB", "CDM", "CM", "CAM", "RW", "LW", "ST"]);
  assert.equal(PLAYER_POSITIONS, POSITIONS, "lib/players re-exports the one list");
  assert.deepEqual(POSITION_FAMILIES.map(family => family.label), ["Goalkeeper", "Defense", "Midfield", "Attack"]);
  assert.deepEqual(POSITION_FAMILIES.flatMap(family => family.codes), [...POSITIONS]);
  assert.equal(MAX_POSITIONS, 3);
  assert.deepEqual(POSITION_PICKER_OPTIONS.map(option => [option.value, option.label, option.group]).slice(0, 3),
    [["GK", "Goalkeeper (GK)", "Goalkeeper"], ["RB", "Right Back (RB)", "Defense"], ["CB", "Centre Back (CB)", "Defense"]]);
  assert.deepEqual([positionFamily("ST"), positionFamily("CDM"), positionFamily("LB"), positionFamily("GK"), positionFamily("Winger")], ["attack", "midfield", "defense", "goalkeeper", null]);
});

test("position normalisation: codes, full names, GHL's \"CB (3/4)\", spelling variants and unambiguous aliases map; ambiguous words do not", () => {
  for (const [text, code] of [["ST", "ST"], ["st", "ST"], ["Striker", "ST"], ["CB (3/4)", "CB"], ["GK (1)", "GK"], ["Centre-back", "CB"], ["center back", "CB"], ["Goalkeeper", "GK"],
    ["Defensive Midfielder", "CDM"], ["Attacking midfielder", "CAM"], ["CF", "ST"], ["Left wing", "LW"]] as const) assert.equal(normalizePosition(text), code, text);
  for (const text of ["Winger", "Full back", "Forward", "Midfielder", "Defender", "", "  "]) assert.equal(normalizePosition(text), null, text);
  assert.equal(positionCode("Central Midfielder"), "CM", "player-detail reads through the same list");
  assert.deepEqual(normalizePositions("Striker, Winger; CB/LB | st"), { codes: ["ST", "CB", "LB"], unknown: ["Winger"] }, "order kept, repeats once, the rest unknown");
  assert.deepEqual(normalizePositions(["CB (3/4)", "ST (9)"]), { codes: ["CB", "ST"], unknown: [] }, "a GHL list, the (3/4) note never splits on its slash");
  assert.deepEqual(normalizePositions(""), { codes: [], unknown: [] });
});

test("the clash warning: GK with any outfield position, or Attack with Defense; similar positions and Midfield with either are fine", () => {
  assert.match(positionClash(["GK", "CB"]), /goalkeeper is rarely also an outfield player/);
  assert.match(positionClash(["GK", "ST"]), /goalkeeper/);
  assert.match(positionClash(["ST", "CB"]), /Attack and defense positions rarely go together/);
  assert.match(positionClash(["RW", "LB", "CM"]), /Attack and defense/);
  for (const fine of [[], ["GK"], ["ST", "RW", "LW"], ["CB", "LB", "RB"], ["CM", "CDM", "CB"], ["CAM", "ST"]]) assert.equal(positionClash(fine), "", fine.join(","));
});

test("the passport list: every country of the phone list by ISO code, \"&\" spelled \"and\" so a stored list never splits a country", () => {
  assert.equal(PASSPORT_OPTIONS.length > 200, true);
  assert.ok(PASSPORT_OPTIONS.every(option => /^[A-Z]{2}$/.test(option.value) && !option.label.includes("&") && !option.label.includes(",")));
  assert.equal(passportName("IT"), "Italy");
  assert.equal(passportName("tt"), "Trinidad and Tobago");
  assert.equal(passportsText(["IT", "US", "TT"]), "Italy, United States, Trinidad and Tobago");
  assert.equal(MAX_PASSPORTS, 5);
});

test("passport normalisation: names, codes, nationalities and \"X passport\" map; mixed answers split; unknown text is kept for a person", () => {
  for (const [text, code] of [["Italy", "IT"], ["it", "IT"], ["Italian", "IT"], ["USA", "US"], ["United States", "US"], ["Spain passport", "ES"], ["Trinidad & Tobago", "TT"],
    ["Trinidad and Tobago", "TT"], ["Côte d'Ivoire", "CI"], ["England", "GB"]] as const) assert.equal(normalizePassport(text), code, text);
  for (const text of ["EU passport", "Narnia", ""]) assert.equal(normalizePassport(text), null, text);
  assert.equal(countryCode("Canadian"), "ca", "countryCode still answers from player-detail");
  assert.deepEqual(normalizePassports("Italy/Spain, USA; Narnia"), { codes: ["IT", "ES", "US"], unknown: ["Narnia"] });
  assert.deepEqual(normalizePassports(["Spain", "Brazil", "spain"]), { codes: ["ES", "BR"], unknown: [] });
  assert.deepEqual([passportRegionOf(["US", "IT"]), passportRegionOf(["US"]), passportRegionOf([])], ["EU", "Non-EU", ""], "EU / Non-EU derived from lib/passport-region");
});

test("the strict server checks: only list codes, at most 3 positions and 5 passports; free text is refused", () => {
  assert.deepEqual(strictPositions("ST, RW, ST"), { ok: true, codes: ["ST", "RW"] });
  assert.deepEqual(strictPositions(""), { ok: true, codes: [] });
  assert.equal(strictPositions("Striker, Winger").ok, false, "names are free text: the picker sends codes");
  assert.equal(strictPositions("st").ok, false);
  assert.deepEqual(strictPositions("ST, RW, LW, CM"), { ok: false, error: "Pick up to 3 positions." });
  assert.deepEqual(strictPassports("it, US"), { ok: true, codes: ["IT", "US"] });
  assert.deepEqual(strictPassports("USA, Italy"), { ok: false, error: "Pick the passports from the country list." });
  assert.equal(strictPassports("IT, US, ES, FR, DE, PT").ok, false);
});

const TODAY = "2026-11-18", NOW_MS = Date.parse("2026-11-18T02:00:00Z");
const setup = (patch: Record<string, string> = {}) => ({
  package: "one_window", windows: "Winter 2027", paymentOption: "full", btPrice: "2500", offerExpiresOn: "2026-11-30", country: "DE",
  payerName: "Pat Payer", payerEmail: "payer@example.test", payerPhoneCountry: "us", payerWhatsappNational: "202 555 0147", ...LETTER_SETUP, ...patch,
});

test("the closer form's server validation matches the pickers: codes are saved (passports as names), free text and a 4th position are refused, a clash is not", () => {
  const saved = validateSetup(setup({ positions: "ST, CB", passports: "US, IT" }), TODAY, NOW_MS);
  assert.ok(saved.ok, JSON.stringify(!saved.ok && saved.errors));
  assert.deepEqual(saved.setup.profile.positions, ["ST", "CB"], "ST with CB only warns in the form: never blocked");
  assert.equal(saved.setup.profile.passports, "United States, Italy", "names, so the letter reads \"Italy, EU\"");
  const free = validateSetup(setup({ positions: "Striker, Winger", passports: "USA, Italy" }), TODAY, NOW_MS);
  assert.equal(free.ok, false);
  assert.deepEqual(!free.ok && { positions: free.errors.positions, passports: free.errors.passports }, { positions: "Pick the positions from the list.", passports: "Pick the passports from the country list." });
  const many = validateSetup(setup({ positions: "ST, RW, LW, CAM" }), TODAY, NOW_MS);
  assert.equal(!many.ok && many.errors.positions, "Pick up to 3 positions.");
  const none = validateSetup(setup(), TODAY, NOW_MS);
  assert.ok(none.ok); assert.deepEqual([none.setup.profile.positions, none.setup.profile.passports], [[], ""], "both stay optional");
});

test("GHL prefill maps known values into the pickers and returns the rest as unmapped; the patches fill only list values", () => {
  const fields = [{ id: "f-pass", name: "Passport Countries", dataType: "TEXT" }, { id: "f-p1", name: "Primary Position", dataType: "MULTIPLE_OPTIONS" }, { id: "f-p2", name: "Secondary Position", dataType: "TEXT" }];
  const lead = leadPrefill({ id: "lead-9", customFields: [{ id: "f-pass", value: "Brazilian, Narnia, Portugal" }, { id: "f-p1", value: ["CB (3/4)"] }, { id: "f-p2", value: "Sweeper, LB, RB, CDM" }] }, fields);
  assert.equal(lead.positions, "CB, LB, RB", "at most 3, in GHL order");
  assert.equal(lead.passports, "BR, PT");
  assert.deepEqual(lead.unmapped, { positions: ["Sweeper"], passports: ["Narnia"] });
  assert.deepEqual([prefillPatches(lead).setup.positions, prefillPatches(lead).setup.passports], ["CB, LB, RB", "BR, PT"]);
  const validated = validateSetup(setup({ positions: lead.positions, passports: lead.passports }), TODAY, NOW_MS);
  assert.ok(validated.ok, "what the prefill fills always passes the server check");
});

const opportunity = (patch: Partial<LiveOpportunity> = {}): LiveOpportunity => ({
  id: "o1", country: "SE", levelTier: "Semi pro", position: "CB", kind: "trial", opportunityOn: "2026-11-01", passport: "any", archived: false,
  status: "open", division: null, positions: ["CB"], ageMin: null, ageMax: null, timing: null, ...patch,
});

test("matching with clean values: list codes, GHL's \"CB (3/4)\" and spelled-out names all match; an unrecognised answer matches nothing", () => {
  const fit = (positions: string[]) => fitsOpportunity(opportunity(), { positions, passport: passportRegionOf(["IT"]) || null, tier: "Semi pro", age: 21 });
  assert.equal(fit(["CB"]), true);
  assert.equal(fit(["CB (3/4)"]), true, "the GHL option text");
  assert.equal(fit(["Centre back"]), true);
  assert.equal(fit(["CB/LB"]), true, "one answer holding two positions");
  assert.equal(fit(["Defender"]), false, "ambiguous: matches nothing until fixed");
  const rows: Opportunity[] = [{ id: "a", country: "SE", levelTier: "Semi pro", position: "ST", kind: "trial", opportunityOn: "2026-11-10", passport: "eu", archived: false }];
  assert.equal(matchOpportunities(rows, { positions: ["Striker"], passport: passportRegionOf(["ES"]) || null, tier: "Semi pro" }, TODAY).length, 1);
  assert.equal(matchOpportunities(rows, { positions: ["Striker"], passport: passportRegionOf(["US"]) || null, tier: "Semi pro" }, TODAY).length, 0, "EU only, Non-EU passport");
});

const EDIT_FIELDS = [
  { id: "pp", name: "Primary Position", fieldKey: "contact.primary_position", dataType: "MULTIPLE_OPTIONS" }, { id: "sp", name: "Secondary Position", fieldKey: "contact.secondary_position", dataType: "TEXT" },
  { id: "pc", name: "Passport Countries", fieldKey: "contact.passport_countries", dataType: "TEXT" },
];
const editContact = { id: "c1", firstName: "Ann", customFields: [{ id: "pp", value: ["CB (3/4)"] }, { id: "sp", value: "Winger" }, { id: "pc", value: "Spanish, Narnia" }] };

test("Edit player: positions and passports are list pickers; an untouched older value is kept, a change must come from the list", () => {
  const specs = editSpecs(editContact, EDIT_FIELDS), kind = (label: string) => specs.find(spec => spec.label === label)!.kind;
  assert.deepEqual([kind("Primary Position"), kind("Secondary Position"), kind("Passport Countries")], ["positions", "positions", "passports"], "whatever the GHL field type");
  assert.equal(normalizeEdit("positions", "CB (3/4)"), "CB");
  assert.equal(normalizeEdit("passports", "spanish, IT"), "Spain, Italy");
  assert.equal(normalizeEdit("passports", "Spanish, Narnia"), "Spanish, Narnia", "an answer that does not map keeps the value as it is");
  const free = checkEdit(specs, { "cf.sp": "Winger, Sweeper" }, TODAY);
  assert.equal(!free.ok && free.errors["cf.sp"], "Pick the positions from the list (not on it: Winger, Sweeper).");
  assert.equal((checkEdit(specs, { "cf.pc": "Narnia" }, TODAY) as { errors: Record<string, string> }).errors["cf.pc"], "Pick the passports from the country list (not on it: Narnia).");
  assert.equal((checkEdit(specs, { "cf.sp": "ST, RW, LW, CM" }, TODAY) as { errors: Record<string, string> }).errors["cf.sp"], "Pick up to 3 positions.");
  assert.equal((checkEdit(specs, { "cf.pc": "Spanish, Narnia" }, TODAY) as { error: string }).error, "Nothing has changed.", "an untouched older value is not refused");
  const good = checkEdit(specs, { "cf.pp": "CB, ST", "cf.sp": "CDM", "cf.pc": "Spain, Italy" }, TODAY);
  assert.ok(good.ok);
  const { update } = applyEdit(editContact, good.changed);
  assert.deepEqual(update.customFields, [{ id: "pp", field_value: ["CB (3/4)", "ST"] }, { id: "sp", field_value: "CDM" }, { id: "pc", field_value: "Spain, Italy" }],
    "a kept code keeps GHL's option text; a new one is written as the code");
  assert.deepEqual(positionsForGhl(["ST"], "CB (3/4)"), ["ST"]);
});

test("the admin field check lists only players with a position or passport not on the lists, with the values as saved", () => {
  assert.equal(unmappedOf({ positions: ["CB", "Centre back"], passportCountry: ["Spain"] }), null);
  assert.equal(unmappedOf({ positions: [], passportCountry: [] }), null, "nothing saved: nothing to fix");
  const rows = fieldCheckRows([
    { id: "c1", name: "Ann", status: "active", positions: ["Winger"], passportCountry: ["Spain"] },
    { id: "c2", name: "Bo", status: "onboarding", positions: ["ST"], passportCountry: ["EU passport", "Italy"] },
    { id: "c3", name: "Cy", status: "paused", positions: ["GK"], passportCountry: ["Brazil"] },
  ]);
  assert.deepEqual(rows, [
    { id: "c1", name: "Ann", list: "Active Players", positions: ["Winger"], passports: [] },
    { id: "c2", name: "Bo", list: "Onboarding", positions: [], passports: ["EU passport"] },
  ]);
});

test("the CV form's Send to team: the position and passports must come from the lists; a draft may still hold older text", () => {
  const answers = (patch: Partial<CvAnswers> = {}, passport = "Philippines"): CvAnswers => ({
    name: "Ann Lee", position: "CB", aboutMe: "", personal: { dob: "2008-03-14", pob: "Manila", passport, currentClub: "", height: "182 cm", weight: "", foot: "Right" },
    contact: { phone: "+63 900 000 0000", email: "ann@example.test" }, clubs: [{ name: "FC One", country: "Philippines", years: "2022 to 2024" }], languages: [{ name: "English", level: 5 }],
    achievementTitle: "", achievements: [], references: [], photoFileId: "0123456789abcdef0123456789abcdef.jpg", ...patch,
  });
  assert.deepEqual(cvSubmitErrors(answers({ position: "CB, LB" }, "Philippines, Spain")), {});
  assert.equal(cvSubmitErrors(answers({ position: "Ball-playing defender" })).position, "Pick up to 3 positions from the list.");
  assert.equal(cvSubmitErrors(answers({ position: "CB, LB, RB, CDM" })).position, "Pick up to 3 positions from the list.");
  assert.equal(cvSubmitErrors(answers({}, "Filipino-American dual"))["personal.passport"], "Pick up to 5 passport countries from the list.");
});
