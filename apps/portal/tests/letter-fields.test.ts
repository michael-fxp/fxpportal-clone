import assert from "node:assert/strict";
import test from "node:test";
import {
  GUARANTEE_INTRO, INCLUDED, LETTER_LIMITS, NO_CASE_STUDY, buildSnapshot, caseStudyChoices, deadlineText, effectiveDeadlineMs, headlineName, resolveCaseStudy, validateLetterSetup, valuesFor,
  weekdayDate, zoneOk, zonedInstant,
} from "../src/lib/letter-fields";
import type { CaseStudy, LetterPlanRow } from "../src/lib/letter-fields";
import { LETTER_SETUP } from "./onboarding-fixtures";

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
  assert.equal(deadlineText(Date.parse("2026-11-17T18:00:00Z"), "Europe/London", "copy"), "Tuesday, November 17, 2026, 18:00 Europe/London");
  assert.equal(weekdayDate("2026-11-13"), "Friday, November 13, 2026");
});

test("one effective deadline: the UTC deadline, or the end of the date in the business zone for a date-only plan", () => {
  assert.equal(effectiveDeadlineMs({ offer_expires_on: "2026-11-30", offer_deadline_at: "2026-11-30T18:00:00.000Z" }, "Asia/Manila"), Date.parse("2026-11-30T18:00:00Z"));
  assert.equal(effectiveDeadlineMs({ offer_expires_on: "2026-11-30", offer_deadline_at: null }, "Asia/Manila"), Date.parse("2026-11-30T16:00:00Z"));
  assert.equal(effectiveDeadlineMs({ offer_expires_on: "2026-11-30", offer_deadline_at: null }, "UTC"), Date.parse("2026-12-01T00:00:00Z"));
});

test("validation: call date, goal, level tier, pathway, route, target country and the confirmation required, max lengths, call date not in the future, deadline in the future", () => {
  assert.ok(validateLetterSetup(answers(), TODAY, NOW).setup);
  const empty = validateLetterSetup(answers({ strategyCallOn: "", goal: "", pathway: "", route: "", targetCountry: "", routeConfirmed: "", caseStudy: "" }), TODAY, NOW).errors;
  for (const key of ["strategyCallOn", "goal", "pathway", "route", "targetCountry", "routeConfirmed", "caseStudy"]) assert.ok(empty[key], key);
  // Issue #173: "In their words" is optional (the goal option stands in); the target and first-move rows are gone; the level is a tier from the list.
  for (const key of ["letterGoal", "targetLevel", "firstMove"]) assert.ok(!empty[key], key);
  assert.equal(validateLetterSetup(answers({ letterGoal: "" }), TODAY, NOW).setup?.letterGoal, "Play abroad on a paid contract");
  assert.equal(validateLetterSetup(answers(), TODAY, NOW).setup?.targetLevel, "Sweden");
  assert.ok(validateLetterSetup(answers({ playingLevel: "Semi pro lower" }), TODAY, NOW).errors.playingLevel);
  assert.ok(validateLetterSetup(answers({ letterGoal: "x".repeat(LETTER_LIMITS.letterGoal + 1) }), TODAY, NOW).errors.letterGoal);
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
const snap = (row: LetterPlanRow, firstName: unknown = "Daniel") => buildSnapshot(row, { firstName, issuedOn: "2026-11-13", businessZone: "Asia/Manila", priceLine: "Price line." });

test("the snapshot: every row worded once, amounts with the currency symbol and two decimals, the player's deadline in their time, copies with the zone name", () => {
  const snapshot = snap(plan()), values = valuesFor(snapshot, "player")!;
  assert.equal(values.issuedOn, "November 13, 2026"); assert.equal(values.reference, "FXP-867JRS"); assert.equal(values.headlineName, "DANIEL");
  assert.equal(values.strategyCallOn, "Friday, November 13, 2026"); assert.equal(values.packageLabel, "Two Window Pathway");
  assert.equal(values.fullPrice, "€2,500.00"); assert.equal(values.splitPrice, "€1,600.00 + €900.00"); assert.equal(values.selected, "split"); assert.equal(values.splitIsQuote, false);
  assert.equal(values.amountNow, "€1,600.00"); assert.equal(values.amountNowNote, "(first of two payments)"); assert.equal(values.splitCaption, "€900.00 due 28 days after we receive your first payment");
  assert.equal(values.heldUntil, "Tuesday, November 17, 2026, 18:00 your time");
  assert.equal(valuesFor(snapshot, "copy")!.heldUntil, "Tuesday, November 17, 2026, 18:00 Europe/London");
  assert.deepEqual(values.caseStudy, { name: "Robert", text: "Canada to New Zealand.", url: "https://stories.example/robert", sameRoute: true });
  assert.deepEqual(values.included, [...INCLUDED.two_window]); assert.equal(values.guaranteeIntro, GUARANTEE_INTRO.two_window);
  assert.ok(!values.guaranteeIntro.includes("["), "the unapproved guarantee wording is not in the letter");
  // Pay in full: no installment wording, the split box is a quote at the default amounts with the 28-day caption.
  const full = valuesFor(snap(plan({ payment_option: "full", split_first_minor: null, split_second_minor: null })), "player")!;
  assert.deepEqual([full.selected, full.splitIsQuote, full.amountNow, full.amountNowNote, full.secondPayment, full.splitPrice], ["full", true, "€2,500.00", "", "", "€1,250.00 + €1,250.00"]);
  assert.equal(full.splitCaption, "€1,250.00 due 28 days after we receive your first payment");
});

test("fallbacks: PLAYER for a blank name, no story for 'no case study', no 'same route' for a default, legacy plans keep the plain letter with a zoned date-only deadline", () => {
  assert.equal(headlineName("  "), "PLAYER"); assert.equal(headlineName(undefined), "PLAYER"); assert.equal(headlineName(" josé "), "JOSÉ");
  assert.equal(valuesFor(snap(plan(), ""), "player")!.headlineName, "PLAYER");
  assert.equal(valuesFor(snap(plan({ case_study_choice: NO_CASE_STUDY, case_study_name: null, case_study_text: null, case_study_url: null, case_study_match: null })), "player")!.caseStudy, null);
  assert.equal(valuesFor(snap(plan({ case_study_match: 0 })), "player")!.caseStudy?.sameRoute, false);
  assert.equal(valuesFor(snap(plan({ playing_level_detail: null })), "player")!.playingLevelDetail, "");
  const legacy = snap(plan({ strategy_call_on: null, offer_deadline_at: null, offer_zone: null }));
  assert.equal(legacy.personalised, null);
  assert.equal(legacy.heldUntil, "the end of Tuesday, November 17, 2026 (Asia/Manila)");
  assert.equal(legacy.copyHeldUntil, legacy.heldUntil, "never 'your time' on a date-only plan");
  assert.equal(legacy.deadlineAt, "2026-11-17T16:00:00.000Z");
});
