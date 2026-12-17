import assert from "node:assert/strict";
import test from "node:test";
import {
  LETTER_LIMITS, NO_CASE_STUDY, buildSnapshot, caseStudyChoices, letterPlan, deadlineText, effectiveDeadlineMs, headlineName, resolveCaseStudy, validateLetterSetup, valuesFor,
  weekdayDate, zoneOk, zonedInstant,
} from "../src/lib/letter-fields";
import type { CaseStudy, LetterPlanRow, LetterValues } from "../src/lib/letter-fields";
import { LETTER_SETUP } from "./onboarding-fixtures";
import { GUARANTEE_ONE_WINDOW, GUARANTEE_TWO_WINDOW, INCLUDED_EVERY, INCLUDED_TWO_WINDOW, OPPORTUNITY_NOTE } from "../src/lib/letter-sections";

/* Issue #152, "Acceptance Letter: personalised fields": the pure rules (validation, deadline, case study choice, the snapshot the Worker draws). */
const NOW = Date.parse("2026-11-18T02:00:00Z"), TODAY = "2026-11-18";
const answers = (patch: Record<string, string> = {}) => ({ ...LETTER_SETUP, offerExpiresTime: "23:59", offerZone: "UTC", expiresOn: "2026-11-30", ...patch });

test("row 14: a local date and time in an IANA zone maps to exactly one instant; DST gaps and overlaps are refused", () => {
  assert.deepEqual(zonedInstant("2026-11-17", "18:00", "Europe/London"), { ok: true, ms: Date.parse("2026-11-17T18:00:00Z") });
  assert.deepEqual(zonedInstant("2027-07-01", "18:00", "Europe/London"), { ok: true, ms: Date.parse("2027-07-01T17:00:00Z") });
  assert.deepEqual(zonedInstant("2026-11-17", "09:30", "Asia/Manila"), { ok: true, ms: Date.parse("2026-11-17T01:30:00Z") });
  assert.deepEqual(zonedInstant("2027-03-14", "02:30", "America/New_York"), { ok: false, reason: "gap" });
  assert.deepEqual(zonedInstant("2026-11-01", "01:30", "America/New_York"), { ok: false, reason: "overlap" });
  assert.deepEqual(zonedInstant("2026-11-17", "18:00", "Mars/Olympus"), { ok: false, reason: "invalid" });
  assert.equal(zoneOk("UTC"), true); assert.equal(zoneOk("Europe/London"), true); assert.equal(zoneOk("not a zone"), false);
  assert.equal(deadlineText(Date.parse("2026-11-17T18:00:00Z"), "Europe/London", "player"), "Tuesday, November 17, 2026, 18:00 your time");
  assert.equal(deadlineText(Date.parse("2026-11-17T18:00:00Z"), "Europe/London", "copy", undefined, "Daniel Cruz"), "Tuesday, November 17, 2026, 18:00 Daniel's time (London)");
  assert.equal(deadlineText(Date.parse("2026-11-17T18:00:00Z"), "America/Argentina/Buenos_Aires", "copy"), "Tuesday, November 17, 2026, 15:00 the player's time (Buenos Aires)");
  assert.equal(weekdayDate("2026-11-13"), "Friday, November 13, 2026");
});

test("one effective deadline: the UTC deadline, or the end of the date in the business zone for a date-only plan", () => {
  assert.equal(effectiveDeadlineMs({ offer_expires_on: "2026-11-30", offer_deadline_at: "2026-11-30T18:00:00.000Z" }, "Asia/Manila"), Date.parse("2026-11-30T18:00:00Z"));
  assert.equal(effectiveDeadlineMs({ offer_expires_on: "2026-11-30", offer_deadline_at: null }, "Asia/Manila"), Date.parse("2026-11-30T16:00:00Z"));
  assert.equal(effectiveDeadlineMs({ offer_expires_on: "2026-11-30", offer_deadline_at: null }, "UTC"), Date.parse("2026-12-01T00:00:00Z"));
});

test("validation: call date, goal, level tier, pathway, route, target country and the confirmation required, max lengths, call date not in the future, deadline in the future", () => {
  assert.ok(validateLetterSetup(answers(), TODAY, NOW).setup);
  const empty = validateLetterSetup(answers({ strategyCallOn: "", goalMove: "", goalPurposes: "", targetRegions: "", pathway: "", route: "", targetCountry: "", routeConfirmed: "", caseStudy: "" }), TODAY, NOW).errors;
  for (const key of ["strategyCallOn", "goalMove", "goalPurposes", "targetRegions", "pathway", "route", "targetCountry", "routeConfirmed", "caseStudy"]) assert.ok(empty[key], key);
  // Issue #173: the target and first-move rows are gone; the level is a tier from the list. Issue #198: struggles are optional; the move fills the letter's goal line until #200.
  for (const key of ["struggles", "targetLevel", "firstMove"]) assert.ok(!empty[key], key);
  assert.equal(validateLetterSetup(answers(), TODAY, NOW).setup?.letterGoal, "Move abroad for the first time");
  assert.equal(validateLetterSetup(answers({ goalMove: "other", goalMoveOther: "Play in the Swedish second tier" }), TODAY, NOW).setup?.letterGoal, "Play in the Swedish second tier");
  assert.equal(validateLetterSetup(answers(), TODAY, NOW).setup?.targetLevel, "Sweden");
  assert.ok(validateLetterSetup(answers({ playingLevel: "Semi pro lower" }), TODAY, NOW).errors.playingLevel);
  assert.ok(validateLetterSetup(answers({ pathway: "x".repeat(LETTER_LIMITS.pathway + 1) }), TODAY, NOW).errors.pathway);
  assert.ok(!validateLetterSetup(answers({ pathway: "x".repeat(LETTER_LIMITS.pathway) }), TODAY, NOW).errors.pathway);
  assert.ok(validateLetterSetup(answers({ strategyCallOn: "2026-11-19" }), TODAY, NOW).errors.strategyCallOn, "not in the future");
  assert.ok(validateLetterSetup(answers({ strategyCallOn: "2026-02-30" }), TODAY, NOW).errors.strategyCallOn, "a real date");
  assert.ok(validateLetterSetup(answers({ playingLevel: "" }), TODAY, NOW).errors.playingLevel);
  assert.ok(!validateLetterSetup(answers({ playingLevelDetail: "" }), TODAY, NOW).errors.playingLevelDetail, "the bracketed detail may be blank");
  assert.ok(validateLetterSetup(answers({ route: "moon_to_mars" }), TODAY, NOW).errors.route);
  assert.ok(validateLetterSetup(answers({ offerZone: "Nowhere/City" }), TODAY, NOW).errors.offerZone);
  assert.ok(validateLetterSetup(answers({ offerExpiresTime: "25:00" }), TODAY, NOW).errors.offerExpiresTime);
  assert.match(validateLetterSetup(answers({ expiresOn: "2026-11-18", offerExpiresTime: "01:00" }), TODAY, NOW).errors.offerExpiresTime, /future/);
  assert.match(validateLetterSetup(answers({ expiresOn: "2027-03-14", offerExpiresTime: "02:30", offerZone: "America/New_York" }), TODAY, NOW).errors.offerExpiresTime, /does not exist/);
  assert.match(validateLetterSetup(answers({ expiresOn: "2026-11-01", offerExpiresTime: "01:30", offerZone: "America/New_York" }), "2026-10-01", Date.parse("2026-10-01T00:00:00Z")).errors.offerExpiresTime, /twice/);
  assert.equal(validateLetterSetup(answers(), TODAY, NOW).setup?.deadlineMs, Date.parse("2026-11-30T23:59:00Z"));
});

const story = (id: string, route: string, pkg: string, isDefault = 0, url = `https://stories.example/${id}`): CaseStudy => ({ id, route_key: route, package: pkg, name: id, text: `${id} story.`, url, is_default: isDefault });
test("case study selection: one match preselected, several listed with no pick, else the package default, else only 'no case study'; the server accepts only those", () => {
  const library = [story("a", "north_america_to_oceania", "two_window"), story("b", "north_america_to_europe", "two_window"), story("c", "north_america_to_europe", "two_window"),
    story("d", "uk_to_europe", "two_window", 1), story("e", "uk_to_europe", "one_window"), story("bad", "other", "two_window", 0, "http://insecure.example/x")];
  assert.equal(caseStudyChoices(library, "north_america_to_oceania", "two_window").preselect, "a");
  const several = caseStudyChoices(library, "north_america_to_europe", "two_window");
  assert.deepEqual(several.choices.map(item => item.id), ["b", "c"]); assert.equal(several.preselect, "");
  const fallback = caseStudyChoices(library, "oceania_to_europe", "two_window");
  assert.deepEqual(fallback.choices.map(item => [item.id, item.match]), [["d", false]]); assert.equal(fallback.preselect, "d");
  assert.deepEqual(caseStudyChoices(library, "oceania_to_europe", "one_window"), { choices: [], preselect: NO_CASE_STUDY });
  assert.deepEqual(caseStudyChoices(library, "other", "two_window").choices.map(item => item.id), ["d"], "a story without an https link is never offered");
  assert.equal(resolveCaseStudy(library, "north_america_to_oceania", "two_window", NO_CASE_STUDY), null);
  assert.equal(resolveCaseStudy(library, "north_america_to_oceania", "two_window", "b"), undefined, "not an allowed choice for this route");
  assert.equal(resolveCaseStudy(library, "other", "two_window", "bad"), undefined, "no https link");
  assert.deepEqual(resolveCaseStudy(library, "north_america_to_oceania", "two_window", "a"), { name: "a", text: "a story.", url: "https://stories.example/a", match: true });
  assert.equal(resolveCaseStudy(library, "oceania_to_europe", "two_window", "d")?.match, false, "a default is not a route match");
});

const plan = (patch: Partial<LetterPlanRow> = {}): LetterPlanRow => ({
  reference: "FXP-867JRS", package: "two_window", windows: "Summer 2027", payment_option: "split", bt_price_minor: 250000, split_first_minor: 160000, split_second_minor: 90000, split_due_date: null,
  first_funds_on: null, offer_expires_on: "2026-11-17", offer_deadline_at: "2026-11-17T18:00:00.000Z", offer_zone: "Europe/London", strategy_call_on: "2026-11-13", letter_goal: "Goal.",
  playing_level: "Semi pro lower", playing_level_detail: "US college", target_level: "Target.", first_move: "Move.", pathway_text: "Why.", case_study_choice: "a", case_study_name: "Robert",
  case_study_text: "Canada to New Zealand.", case_study_url: "https://stories.example/robert", case_study_match: 1, ...patch,
});
const snap = (row: LetterPlanRow, firstName: unknown = "Daniel") => buildSnapshot(row, { firstName, issuedOn: "2026-11-13", businessZone: "Asia/Manila", priceLine: "Price line.", baseUrl: "https://portal.example" });
/** Fake bank details per currency (never a real account). */
const BANKS = {
  EUR: { accountName: "Example Payee Ltd", bankName: "Example Bank EU", accountNumber: "XX00 TEST 0000", routing: "TESTXX00", address: "" },
  GBP: { accountName: "Example Payee Ltd", bankName: "Example Bank UK", accountNumber: "00000000", routing: "00-00-00", address: "" },
};
const values = (snapshot: ReturnType<typeof snap>, audience: "player" | "copy" = "player") => valuesFor(snapshot, audience, BANKS) as LetterValues;

test("the snapshot: every row worded once, dates DD/MM/YYYY, amounts with the currency symbol and two decimals, the player's deadline in their time, copies with the player's first name and the city", () => {
  const snapshot = snap(plan()), v = values(snapshot);
  assert.equal(v.issuedOn, "13/11/2026"); assert.equal(v.reference, "FXP-867JRS"); assert.equal(v.headlineName, "Daniel");
  assert.equal(v.strategyCallOn, "13/11/2026"); assert.equal(v.packageLabel, "Two Window Pathway");
  assert.equal(v.heldUntil, "17/11/2026, 18:00 your time");
  assert.equal(values(snapshot, "copy").heldUntil, "17/11/2026, 18:00 Daniel's time (London)");
  assert.equal(snapshot.heldUntil, "Tuesday, November 17, 2026, 18:00 your time", "the email keeps its wording");
  assert.deepEqual(v.caseStudy, { name: "Robert", text: "Canada to New Zealand.", url: "https://stories.example/robert", sameRoute: true });
  assert.deepEqual(v.included, [...INCLUDED_EVERY]); assert.deepEqual(v.includedTwoWindow, [...INCLUDED_TWO_WINDOW]); assert.equal(v.guaranteeIntro, "");
  assert.equal(v.termsUrl, "https://portal.example/terms"); assert.ok(snapshot.termsVersion);
  assert.ok(!("targetLevel" in v) && !("firstMove" in v), "no target or first move on the letter");
  assert.ok(!JSON.stringify(snapshot).includes("Example Bank"), "the snapshot holds no bank details");
});

test("investment: full shows the full price only; split shows the snapshot's amounts and the pay-in-full line, with a saving only when the split costs more", () => {
  const full = values(snap(plan({ payment_option: "full", split_first_minor: null, split_second_minor: null })));
  assert.deepEqual(full.plan, { kind: "full", lines: [{ amount: "€2,500.00", when: "" }] });
  assert.deepEqual([full.pay?.currency, full.pay?.amount], ["EUR", "€2,500.00"]);
  const split = values(snap(plan()));
  assert.deepEqual(split.plan, { kind: "split", lines: [{ amount: "€1,600.00", when: "now" }, { amount: "€900.00", when: "due 28 days after we receive your first payment" }], payInFull: { amount: "€2,500.00" } });
  assert.equal(split.pay?.amount, "€1,600.00");
  const dated = values(snap(plan({ split_due_date: "2026-12-15" })));
  assert.equal(dated.plan.lines[1].when, "by 15/12/2026");
  // A split total above the full price (Declan's prices: €850 + €850 against €1,600) shows the saving.
  const declan = letterPlan({ payment_option: "split", bt_price_minor: 160000, split_first_minor: 85000, split_second_minor: 85000, split_due_date: null, first_funds_on: null });
  assert.deepEqual(declan.payInFull, { amount: "€1,600.00", save: "€100.00" });
});

test("how to pay: the bank block of the offer currency from the settings; none for that currency fails the letter", () => {
  const snapshot = snap(plan());
  assert.equal(values(snapshot).pay?.bank.bankName, "Example Bank EU");
  const gbp = { ...snapshot, personalised: { ...snapshot.personalised!, pay: { currency: "GBP", amount: "£730.00" } } };
  assert.equal((valuesFor(gbp, "player", BANKS) as LetterValues).pay?.bank.bankName, "Example Bank UK");
  assert.equal(valuesFor(snapshot, "player", { GBP: BANKS.GBP }), "missing_bank");
});

test("issue #224: the guarantee is the pack's section 6, word for word; a plan without a pathway shows its own program", () => {
  assert.equal(GUARANTEE_ONE_WINDOW, "you receive an opportunity within 3 months. If you do not, we keep working for you for up to 3 more months, free.");
  assert.equal(GUARANTEE_TWO_WINDOW, "you receive an opportunity in each window. If a window passes without one, we work the next window for you, free.");
  const two = values(snap(plan()));
  assert.deepEqual(two.guarantee, []);
  assert.deepEqual(two.guaranteeSection, { rows: [{ label: "Two Window", text: GUARANTEE_TWO_WINDOW }], note: OPPORTUNITY_NOTE });
  const one = values(snap(plan({ package: "one_window" })));
  assert.deepEqual(one.guaranteeSection?.rows, [{ label: "One Window", text: GUARANTEE_ONE_WINDOW }]);
  assert.deepEqual(one.includedTwoWindow, [], "One Window without a pathway: 5.1 only");
});

test("fallbacks: Player for a blank name, no story for 'no case study', no 'same route' for a default, legacy plans keep the plain letter with a zoned date-only deadline", () => {
  assert.equal(headlineName("  "), "Player"); assert.equal(headlineName(undefined), "Player"); assert.equal(headlineName(" José "), "José");
  assert.equal(values(snap(plan(), "")).headlineName, "Player");
  assert.equal(values(snap(plan({ case_study_choice: NO_CASE_STUDY, case_study_name: null, case_study_text: null, case_study_url: null, case_study_match: null }))).caseStudy, null);
  assert.equal(values(snap(plan({ case_study_match: 0 }))).caseStudy?.sameRoute, false);
  assert.equal(values(snap(plan({ playing_level_detail: null }))).playingLevelDetail, "");
  const legacy = snap(plan({ strategy_call_on: null, offer_deadline_at: null, offer_zone: null }));
  assert.equal(legacy.personalised, null);
  assert.equal(legacy.heldUntil, "the end of Tuesday, November 17, 2026 (Asia/Manila)");
  assert.equal(legacy.copyHeldUntil, legacy.heldUntil, "never 'your time' on a date-only plan");
  assert.equal(legacy.deadlineAt, "2026-11-17T16:00:00.000Z");
});
