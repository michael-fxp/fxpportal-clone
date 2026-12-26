// Issue #277: positions and passports picked from fixed lists with sensible rules. The shared list module, its normalisers, the strict server checks (free text refused)
// and matching with clean values. Issue #360: one position rule set (slots, blocked pairs) through one function, the same on the closer form, the CV form and Edit player.
import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_PASSPORTS, MAX_POSITIONS, PASSPORT_OPTIONS, POSITIONS, POSITION_FAMILIES, POSITION_PICKER_OPTIONS, normalizePassport, normalizePassports, normalizePosition, normalizePositions,
  POSITION_RULE_REASONS, blockedPair, fitPositions, passportName, passportRegionOf, passportsText, positionChoices, positionFamily, positionPlaces, positionProblem, positionSlots, prefillPositions, strictPassports, strictPositions,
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

test("the position list: 12 codes in 4 families (Goalkeeper, Defense, Midfield, Attack), every code in exactly one family, max 3", () => {
  assert.deepEqual([...POSITIONS], ["GK", "RB", "CB", "LB", "RWB", "LWB", "CDM", "CM", "CAM", "RW", "LW", "ST"], "issue #360 adds the wing backs; no LM, RM or CF");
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
    ["Defensive Midfielder", "CDM"], ["Attacking midfielder", "CAM"], ["CF", "ST"], ["Left wing", "LW"],
    // Issue #360: older answers for the wing backs map to them.
    ["LWB", "LWB"], ["left wing back", "LWB"], ["Left wing-back", "LWB"], ["RWB", "RWB"], ["right wing back", "RWB"], ["Right wingback", "RWB"],
    // Issue #453 (R2 §6.3): LF and RF are merged into LW and RW.
    ["LF", "LW"], ["lf", "LW"], ["Left forward", "LW"], ["RF", "RW"], ["rf", "RW"], ["Right Forward", "RW"]] as const) assert.equal(normalizePosition(text), code, text);
  for (const text of ["Winger", "Full back", "Forward", "Midfielder", "Defender", "", "  "]) assert.equal(normalizePosition(text), null, text);
  assert.equal(positionCode("Central Midfielder"), "CM", "player-detail reads through the same list");
  assert.deepEqual(normalizePositions("Striker, Winger; CB/LB | st"), { codes: ["ST", "CB", "LB"], unknown: ["Winger"] }, "order kept, repeats once, the rest unknown");
  assert.deepEqual(normalizePositions(["CB (3/4)", "ST (9)"]), { codes: ["CB", "ST"], unknown: [] }, "a GHL list, the (3/4) note never splits on its slash");
  assert.deepEqual(normalizePositions(""), { codes: [], unknown: [] });
  assert.deepEqual(normalizePositions("CF, LF, RF"), { codes: ["ST", "LW", "RW"], unknown: [] }, "issue #453: an older answer with CF, LF and RF");
});

/** Every pair of the R2 §2.3 table, both orders: the blocked ones with their reason, the allowed ones. */
const BLOCKED: readonly [string, string, string][] = [
  ...["RB", "CB", "LB", "RWB", "LWB", "CDM", "CM", "CAM", "RW", "LW", "ST"].map(other => ["GK", other, POSITION_RULE_REASONS.goalkeeper] as [string, string, string]),
  ...["RB", "LB", "RWB", "LWB"].map(back => ["ST", back, POSITION_RULE_REASONS.strikerFullback] as [string, string, string]),
  ["CDM", "LW", POSITION_RULE_REASONS.cdmWinger], ["CDM", "RW", POSITION_RULE_REASONS.cdmWinger],
  ["LW", "RB", POSITION_RULE_REASONS.oppositeSide], ["LW", "RWB", POSITION_RULE_REASONS.oppositeSide], ["RW", "LB", POSITION_RULE_REASONS.oppositeSide], ["RW", "LWB", POSITION_RULE_REASONS.oppositeSide],
];
const ALLOWED: readonly [string, string][] = [
  ["CM", "LW"], ["CM", "RW"], // CM with a winger
  ["LW", "LB"], ["LW", "LWB"], ["RW", "RB"], ["RW", "RWB"], // a winger with the same-side fullback
  ["LB", "RB"], ["LWB", "RWB"], ["LB", "RWB"], ["LWB", "RB"], // both fullbacks
  ["CB", "LWB"], ["CB", "RWB"], ["CB", "CM"], ["CDM", "CAM"], // CB with a wing back, CB with CM, CDM with CAM
  ["RB", "CDM"], ["LB", "CDM"], ["RWB", "CDM"], ["LWB", "CDM"], // a fullback with CDM
  ["LW", "RW"], ["ST", "LW"], ["ST", "RW"], ["ST", "CAM"], ["ST", "CB"],
];

test("blocked pairs (R2 §2.3), both orders, through the one rule function: GK with anything, ST with any fullback, CDM with a winger, a winger with the opposite fullback", () => {
  for (const [a, b, reason] of BLOCKED) {
    assert.equal(blockedPair(a, b), reason, `${a} + ${b}`);
    assert.equal(blockedPair(b, a), reason, `${b} + ${a}`);
    assert.equal(positionProblem([a, b]), `${a} and ${b} cannot go together. ${reason}`, `${a} + ${b} as a set`);
    assert.equal(positionProblem([b, a]), `${b} and ${a} cannot go together. ${reason}`, `${b} + ${a} as a set`);
  }
  assert.equal(POSITION_RULE_REASONS.strikerFullback, "Clubs won't take a striker and fullback profile seriously. Pick the position you play most.", "the PRD's wording");
});

test("allowed pairs (R2 §2.3), both orders: no reason, no problem", () => {
  for (const [a, b] of ALLOWED) {
    assert.equal(blockedPair(a, b), "", `${a} + ${b}`);
    assert.equal(blockedPair(b, a), "", `${b} + ${a}`);
    assert.equal(positionProblem([a, b]), "", `${a} + ${b} as a set`);
  }
  assert.equal(positionProblem(["GK"]), "", "GK on its own");
});

test("slots: 1 primary and up to 2 secondary; LW and RW together use one slot", () => {
  assert.equal(positionSlots(["CM", "LW", "RW"]), 2);
  assert.equal(positionSlots(["ST", "CAM", "CM"]), 3);
  assert.equal(positionProblem(["CM", "LW", "RW", "CAM"]), "", "4 codes in 3 slots");
  assert.match(positionProblem(["CM", "CAM", "CB", "LW"]), /^Pick up to 3 positions: 1 primary and up to 2 secondary/);
  assert.deepEqual(fitPositions(["CM", "CAM", "LW", "RW", "CB"]), ["CM", "CAM", "LW", "RW"], "an older answer keeps what fits, in order");
  assert.deepEqual(fitPositions(["ST", "LB"]), ["ST", "LB"], "a blocked pair is kept: the form shows the reason and the save asks for a fix");
});

test("the number on each chip is its slot: LW and RW share one, and the highest number is the slot count (issue #705)", () => {
  assert.deepEqual(positionPlaces(["CB", "RW", "LW", "CM"]), { CB: 1, RW: 2, LW: 2, CM: 3 });
  assert.deepEqual(positionPlaces(["CB", "LW", "CM"]), { CB: 1, LW: 2, CM: 3 }, "RW removed: renumbered");
  assert.deepEqual(positionPlaces(["LW", "CB", "RW"]), { LW: 1, CB: 2, RW: 1 }, "the second winger takes the first one's slot, wherever it sits in the order");
  assert.deepEqual(positionPlaces([]), {});
  assert.equal(positionChoices(["CB", "RW", "LW", "CM"]).slots, Math.max(...Object.values(positionChoices(["CB", "RW", "LW", "CM"]).places)));
  // For every order of four picks the numbers run 1..slots with no gap, and the highest is positionSlots.
  const pool = ["CB", "RW", "LW", "CM", "ST"];
  const orders = (items: string[]): string[][] => (items.length < 2 ? [items] : items.flatMap((item, index) => orders([...items.slice(0, index), ...items.slice(index + 1)]).map(rest => [item, ...rest])));
  for (const order of orders(pool)) {
    const numbers = Object.values(positionPlaces(order)), slots = positionSlots(order);
    assert.equal(Math.max(...numbers), slots, order.join(","));
    assert.deepEqual([...new Set(numbers)].sort(), Array.from({ length: slots }, (_, index) => index + 1), `no gap: ${order.join(",")}`);
  }
});

test("the picker's state: the first pick is Primary, the rest Secondary; blocked options carry the reason; no slot left greys out the rest but not the other winger", () => {
  const striker = positionChoices(["ST"]);
  assert.deepEqual(striker.roles, ["Primary"]);
  assert.equal(striker.reasons.RB, `With ST: ${POSITION_RULE_REASONS.strikerFullback}`);
  assert.equal(striker.reasons.GK, `With ST: ${POSITION_RULE_REASONS.goalkeeper}`);
  assert.equal(striker.reasons.CB, undefined, "ST with CB is allowed");
  const keeper = positionChoices(["GK"]);
  assert.deepEqual(Object.keys(keeper.reasons).sort(), POSITIONS.filter(code => code !== "GK").sort(), "GK primary greys out every other position");
  const full = positionChoices(["CM", "CAM", "LW"]);
  assert.deepEqual(full.roles, ["Primary", "Secondary", "Secondary"]);
  assert.equal(full.slots, 3);
  assert.equal(full.reasons.RW, undefined, "the other winger shares LW's slot");
  assert.equal(full.reasons.ST, POSITION_RULE_REASONS.slots);
  assert.equal(full.problem, "");
  assert.match(positionChoices(["ST", "LB"]).problem, /ST and LB cannot go together/, "a saved set that breaks a rule says why");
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
  assert.deepEqual(strictPositions("ST, RW, LW, CM"), { ok: true, codes: ["ST", "RW", "LW", "CM"] }, "issue #360: LW and RW use one slot");
  assert.equal(strictPositions("ST, CB, CM, CAM").ok, false, "4 slots");
  assert.deepEqual(strictPositions("ST, RB"), { ok: false, error: `ST and RB cannot go together. ${POSITION_RULE_REASONS.strikerFullback}` });
  assert.deepEqual(strictPassports("it, US"), { ok: true, codes: ["IT", "US"] });
  assert.deepEqual(strictPassports("USA, Italy"), { ok: false, error: "Pick the passports from the country list." });
  assert.equal(strictPassports("IT, US, ES, FR, DE, PT").ok, false);
});

const TODAY = "2026-11-18", NOW_MS = Date.parse("2026-11-18T02:00:00Z");
const setup = (patch: Record<string, string> = {}) => ({
  dateOfBirth: "2001-04-09", package: "one_window", windows: "Winter 2027", paymentOption: "full", btPrice: "2500", offerExpiresOn: "2026-11-30", country: "DE",
  payerName: "Pat Payer", payerEmail: "payer@example.test", payerPhoneCountry: "us", payerWhatsappNational: "202 555 0147", ...LETTER_SETUP, ...patch,
});

test("the closer form's server validation matches the pickers: codes are saved (passports as names), free text, a 4th slot and a blocked pair are refused", () => {
  const saved = validateSetup(setup({ positions: "ST, CB", passports: "US, IT" }), TODAY, NOW_MS);
  assert.ok(saved.ok, JSON.stringify(!saved.ok && saved.errors));
  assert.deepEqual(saved.setup.profile.positions, ["ST", "CB"], "ST with CB is allowed");
  assert.equal(saved.setup.profile.passports, "United States, Italy", "names, so the letter reads \"Italy, EU\"");
  const free = validateSetup(setup({ positions: "Striker, Winger", passports: "USA, Italy" }), TODAY, NOW_MS);
  assert.equal(free.ok, false);
  assert.deepEqual(!free.ok && { positions: free.errors.positions, passports: free.errors.passports }, { positions: "Pick the positions from the list.", passports: "Pick the passports from the country list." });
  const wingers = validateSetup(setup({ positions: "ST, RW, LW, CAM" }), TODAY, NOW_MS);
  assert.ok(wingers.ok, "LW and RW use one slot");
  const many = validateSetup(setup({ positions: "ST, CB, CM, CAM" }), TODAY, NOW_MS);
  assert.match(!many.ok ? many.errors.positions : "", /^Pick up to 3 positions/);
  for (const [a, b, reason] of BLOCKED) {
    const refused = validateSetup(setup({ positions: `${a}, ${b}` }), TODAY, NOW_MS);
    assert.equal(!refused.ok && refused.errors.positions, `${a} and ${b} cannot go together. ${reason}`, `${a} + ${b}`);
  }
  for (const [a, b] of ALLOWED) assert.ok(validateSetup(setup({ positions: `${a}, ${b}` }), TODAY, NOW_MS).ok, `${a} + ${b}`);
  const none = validateSetup(setup(), TODAY, NOW_MS);
  assert.ok(none.ok); assert.deepEqual([none.setup.profile.positions, none.setup.profile.passports], [[], ""], "both stay optional");
});

test("issue #360: the closer form's date of birth is required; the server refuses a setup without one", () => {
  const missing = validateSetup(setup({ dateOfBirth: "" }), TODAY, NOW_MS);
  assert.equal(!missing.ok && missing.errors.dateOfBirth, "Enter the player's date of birth.");
  const future = validateSetup(setup({ dateOfBirth: "2027-01-01" }), TODAY, NOW_MS);
  assert.equal(!future.ok && future.errors.dateOfBirth, "Enter a real date of birth in the past.");
});

test("GHL prefill maps known values into the pickers and returns the rest as unmapped; the patches fill only list values", () => {
  const fields = [{ id: "f-pass", name: "Passport Countries", dataType: "TEXT" }, { id: "f-p1", name: "Primary Position", dataType: "MULTIPLE_OPTIONS" }, { id: "f-p2", name: "Secondary Position", dataType: "TEXT" }];
  const lead = leadPrefill({ id: "lead-9", customFields: [{ id: "f-pass", value: "Brazilian, Narnia, Portugal" }, { id: "f-p1", value: ["CB (3/4)"] }, { id: "f-p2", value: "Sweeper, LB, RB, CDM" }] }, fields);
  assert.equal(lead.positions, "CB, LB, RB", "at most 3 slots, in GHL order");
  assert.equal(lead.passports, "BR, PT");
  assert.deepEqual(lead.unmapped, { positions: ["Sweeper"], passports: ["Narnia"], purposes: [], regions: [], parentEmail: [], parentPhone: [] });
  assert.deepEqual([prefillPatches(lead).setup.positions, prefillPatches(lead).setup.passports], ["CB, LB, RB", "BR, PT"]);
  const validated = validateSetup(setup({ positions: lead.positions, passports: lead.passports }), TODAY, NOW_MS);
  assert.ok(validated.ok, "what the prefill fills always passes the server check");
});

const opportunity = (patch: Partial<LiveOpportunity> = {}): LiveOpportunity => ({
  id: "o1", country: "SE", levelTier: "Semi Pro", position: "CB", kind: "trial", opportunityOn: "2026-11-01", passport: "any", archived: false,
  status: "open", division: null, positions: ["CB"], ageMin: null, ageMax: null, timing: null, salary: null, ...patch,
});

test("matching with clean values: list codes, GHL's \"CB (3/4)\" and spelled-out names all match; an unrecognised answer matches nothing", () => {
  const fit = (positions: string[]) => fitsOpportunity(opportunity(), { positions, passport: passportRegionOf(["IT"]) || null, tier: "Semi Pro", age: 21 });
  assert.equal(fit(["CB"]), true);
  assert.equal(fit(["CB (3/4)"]), true, "the GHL option text");
  assert.equal(fit(["Centre back"]), true);
  assert.equal(fit(["CB/LB"]), true, "one answer holding two positions");
  assert.equal(fit(["Defender"]), false, "ambiguous: matches nothing until fixed");
  const rows: Opportunity[] = [{ id: "a", country: "SE", levelTier: "Semi Pro", position: "ST", kind: "trial", opportunityOn: "2026-11-10", passport: "eu", archived: false }];
  assert.equal(matchOpportunities(rows, { positions: ["Striker"], passport: passportRegionOf(["ES"]) || null, tier: "Semi Pro" }, TODAY).length, 1);
  assert.equal(matchOpportunities(rows, { positions: ["Striker"], passport: passportRegionOf(["US"]) || null, tier: "Semi Pro" }, TODAY).length, 0, "EU only, Non-EU passport");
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
  assert.match((checkEdit(specs, { "cf.sp": "ST, CAM, CM" }, TODAY) as { errors: Record<string, string> }).errors["cf.pp"], /^Pick up to 3 positions/, "CB with ST, CAM and CM is 4 slots");
  assert.equal((checkEdit(specs, { "cf.pc": "Spanish, Narnia" }, TODAY) as { error: string }).error, "Nothing has changed.", "an untouched older value is not refused");
  const good = checkEdit(specs, { "cf.pp": "CB, ST", "cf.sp": "CDM", "cf.pc": "Spain, Italy" }, TODAY);
  assert.ok(good.ok);
  const { update } = applyEdit(editContact, good.changed);
  assert.deepEqual(update.customFields, [{ id: "pp", field_value: ["CB (3/4)", "ST"] }, { id: "sp", field_value: "CDM" }, { id: "pc", field_value: "Spain, Italy" }],
    "a kept code keeps GHL's option text; a new one is written as the code");
  assert.deepEqual(positionsForGhl(["ST"], "CB (3/4)"), ["ST"]);
});

test("issue #360: Edit player reads Primary and Secondary Position as one set through the same rule; a saved set that breaks a rule blocks every save until fixed", () => {
  const specs = editSpecs({ id: "c2", firstName: "Bo", customFields: [{ id: "pp", value: ["ST (9)"] }, { id: "sp", value: "CAM" }, { id: "pc", value: "Spain" }] }, EDIT_FIELDS);
  for (const [a, b, reason] of BLOCKED.filter(([first]) => first === "ST")) {
    const refused = checkEdit(specs, { "cf.sp": b }, TODAY);
    assert.equal(!refused.ok && refused.errors["cf.pp"], `${a} and ${b} cannot go together. ${reason}`, `${a} + ${b}`);
  }
  assert.ok(checkEdit(specs, { "cf.sp": "LW, RW" }, TODAY).ok, "ST with both wingers: 2 slots");
  const broken = editSpecs({ id: "c3", firstName: "Cy", customFields: [{ id: "pp", value: ["ST"] }, { id: "sp", value: "LB" }, { id: "pc", value: "Spain" }] }, EDIT_FIELDS);
  assert.deepEqual(broken.filter(spec => spec.kind === "positions").map(spec => spec.value), ["ST", "LB"], "loads unchanged");
  const other = checkEdit(broken, { "cf.pc": "Italy" }, TODAY);
  assert.equal(!other.ok && other.errors["cf.pp"], `ST and LB cannot go together. ${POSITION_RULE_REASONS.strikerFullback}`, "any save asks for the fix");
  assert.ok(checkEdit(broken, { "cf.sp": "CAM", "cf.pc": "Italy" }, TODAY).ok, "fixed, it saves");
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
    name: "Ann Lee", position: "CB", aboutMe: "x".repeat(250), personal: { dob: "2008-03-14", pob: "Manila", passport, currentClub: "", height: "182 cm", weight: "76 kg", foot: "Right" },
    contact: { phone: "+63 900 000 0000", email: "ann@example.test" }, clubs: [{ name: "FC One", country: "Philippines", years: "2022 to 2024" }], languages: [{ name: "English", level: "Native" }],
    achievementTitle: "", achievements: [], references: [], photoFileId: "0123456789abcdef0123456789abcdef.jpg", ...patch,
  });
  assert.deepEqual(cvSubmitErrors(answers({ position: "CB, LB" }, "Philippines, Spain")), {});
  assert.equal(cvSubmitErrors(answers({ position: "Ball-playing defender" })).position, "Pick your positions from the list.");
  assert.match(cvSubmitErrors(answers({ position: "CB, LB, RB, CDM" })).position ?? "", /^Pick up to 3 positions/);
  // Issue #360: the same rule function as the closer form and Edit player.
  for (const [a, b, reason] of BLOCKED) assert.equal(cvSubmitErrors(answers({ position: `${a}, ${b}` })).position, `${a} and ${b} cannot go together. ${reason}`, `${a} + ${b}`);
  for (const [a, b] of ALLOWED) assert.equal(cvSubmitErrors(answers({ position: `${a}, ${b}` })).position, undefined, `${a} + ${b}`);
  assert.equal(cvSubmitErrors(answers({}, "Filipino-American dual"))["personal.passport"], "Pick up to 5 passport countries from the list.");
});

test("prefillPositions (owner decision 15 Dec 2026): a GHL answer that names no side fills both sides; typed answers stay strict", () => {
  // The GHL "Position/s" answers as the location has them (sample of 15 Dec 2026).
  assert.deepEqual(prefillPositions("winger"), { codes: ["LW", "RW"], unknown: [] });
  assert.deepEqual(prefillPositions("full back"), { codes: ["LB", "RB"], unknown: [] });
  assert.deepEqual(prefillPositions(["Full-back", "Wing back"]), { codes: ["LB", "RB", "LWB", "RWB"], unknown: [] });
  assert.deepEqual(prefillPositions(["ST (9)", "winger", "striker"]), { codes: ["ST", "LW", "RW"], unknown: [] });
  assert.deepEqual(prefillPositions("πλήρης μπακ"), { codes: [], unknown: ["πλήρης μπακ"] });
  assert.deepEqual(normalizePositions("winger"), { codes: [], unknown: ["winger"] }, "a typed answer is not guessed");
  assert.deepEqual(fitPositions(prefillPositions("winger, defensive midfielder").codes), ["LW", "RW", "CDM"], "slots fit; the CDM and winger rule shows on the form");
});
