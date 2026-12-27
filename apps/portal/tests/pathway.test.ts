import assert from "node:assert/strict";
import test from "node:test";
import { emptySetup, validateSetup } from "../src/lib/payment-plan";
import { formFixedPrices } from "../src/lib/price-book";
import type { CurrencyMode, FixedPrice, PriceRow } from "../src/lib/price-book";
import { MISSING_PRICE_ERROR, WINDOW2_LEVEL_ERROR, letterVersion, listPrices, listRows, priceMaths, stripPrices, upcomingWindows, validatePathway, window2WhyOptions } from "../src/lib/pathway";
import { LETTER_SETUP } from "./onboarding-fixtures";

/*
 * Issue #223, the closer form's Pathway section (Portal Pack ch.3 §2, ch.5 §5): the version rule, window 2 above window 1, the price maths and its 15% rule, the save refused
 * without both prices on the closer's list, and the upcoming window list.
 */
const TODAY = "2026-11-18", NOW = Date.parse("2026-11-18T02:00:00Z");
const PLAYER = { firstName: "Paul", lastName: "Player", email: "paul@example.test", phoneCountry: "us", whatsappNational: "202 555 0147" };
const row = (id: string, listId: string, program: PriceRow["program"], fullMinor: number): PriceRow => ({ id, listId, listName: listId, program, fullMinor, firstMinor: fullMinor / 2, secondMinor: fullMinor / 2, archived: false });
const DECLAN = [row("pr-declan-one", "pl-declan", "one_window", 160000), row("pr-declan-two", "pl-declan", "two_window", 250000)];
const fields = (patch: Record<string, string> = {}) => ({
  ...emptySetup(), paymentOption: "full", priceRowId: "pr-declan-one", offerExpiresOn: "2026-11-30", country: "US", payerIsPlayer: "yes", ...LETTER_SETUP, ...patch,
});

test("the version rule: Committed Two Window or a proven spender sends Two Window only, else Full; Two Window only needs the Two Window program", () => {
  for (const [commitment, proven, version] of [
    ["undecided", false, "full"], ["leaning_one", false, "full"], ["committed_two", false, "two_only"],
    ["undecided", true, "two_only"], ["leaning_one", true, "two_only"], ["committed_two", true, "two_only"],
  ] as const) assert.equal(letterVersion(commitment, proven), version, `${commitment}, proven ${proven}`);
  const one = validateSetup(fields({ commitment: "committed_two" }), TODAY, NOW, PLAYER, DECLAN);
  assert.equal(one.ok, false);
  if (!one.ok) assert.match(one.errors.package, /needs the Two Window program/);
  const two = validateSetup(fields({ priceRowId: "pr-declan-two", provenSpender: "yes" }), TODAY, NOW, PLAYER, DECLAN);
  assert.ok(two.ok, JSON.stringify(!two.ok && two.errors));
  assert.equal(two.setup.planPathway.version, "two_only", "the server works the version out; the browser cannot send it");
  assert.equal(two.setup.windows, "Early 2027 (Jan to Mar) and window 2", "the letter's windows come from window 1 and the program; window 2 has no date");
  assert.equal(validateSetup({ ...fields(), letterVersion: "full" }, TODAY, NOW, PLAYER, DECLAN).ok, false, "an unknown key such as a version is refused");
});

test("window 2's ideal level is optional and the same as window 1 or higher: a lower one is refused; the higher tier line needs a strictly higher level", () => {
  const base = { ...LETTER_SETUP, provenSpender: "" };
  assert.ok(validatePathway({ ...base, window1Level: "Semi Pro", window2Level: "Entry Pro" }, TODAY, "one_window").pathway);
  assert.equal(validatePathway({ ...base, window1Level: "Mid-Level Pro", window2Level: "Mid-Level Pro" }, TODAY, "one_window").pathway?.window2Level, "Mid-Level Pro", "the top level can be ticked for both");
  assert.equal(validatePathway({ ...base, window2Level: "" }, TODAY, "one_window").pathway?.window2Level, "", "no level ticked");
  assert.ok(validatePathway({ ...base, window2Level: "Top flight" }, TODAY, "one_window").errors.window2Level, "a level that is not on the list");
  assert.equal(validatePathway({ ...base, window1Level: "Entry Pro", window2Level: "Amateur" }, TODAY, "one_window").errors.window2Level, WINDOW2_LEVEL_ERROR);
  assert.ok(validatePathway({ ...base, window1Level: "College or academy" }, TODAY, "one_window").errors.window1Level, "College or academy is for the Now step only");
  const whys = (one: string, two: string) => window2WhyOptions(one, two).map(item => item.value);
  assert.deepEqual(whys("Semi Pro", "Entry Pro"), ["full_season", "half_season", "higher_tier"], "no timing filter");
  for (const [one, two] of [["Semi Pro", "Semi Pro"], ["Semi Pro", ""], ["", "Entry Pro"], ["", ""]]) assert.deepEqual(whys(one, two), ["full_season", "half_season"], `${one} to ${two}`);
  const higher = (window2Level: string) => validatePathway({ ...base, window2Level, window2Why: "higher_tier" }, TODAY, "one_window").errors.window2Why;
  assert.equal(higher("Entry Pro"), undefined);
  assert.ok(higher("Semi Pro") && higher(""), "the save refuses the higher tier line on the same level, or none");
});

test("the price maths: Declan's €1,600 and €2,500 give an anchor of €3,200, €700 kept, €1,250 a window and €900 to upgrade; the saving shows only from 15% of the anchor", () => {
  assert.deepEqual(priceMaths(160000, 250000), { anchorMinor: 320000, savingMinor: 70000, perWindowMinor: 125000, upgradeMinor: 90000, showSaving: true });
  assert.equal(priceMaths(100000, 170000).showSaving, true, "exactly 15% shows");
  assert.equal(priceMaths(100000, 170100).showSaving, false, "just under 15% hides the tag and the anchor");
  assert.equal(priceMaths(250000, 250000).showSaving, true, "a saving of half the anchor shows");
});

test("the save is refused when the closer's list lacks a program for the Full letter; the prices come from the list, not the request", () => {
  const onlyOne = [DECLAN[0], row("pr-main-two", "pl-main", "two_window", 250000)];
  const refused = validateSetup(fields(), TODAY, NOW, PLAYER, onlyOne);
  assert.equal(refused.ok, false);
  if (!refused.ok) assert.equal(refused.errors.priceRowId, MISSING_PRICE_ERROR, "another list's Two Window row does not count");
  const saved = validateSetup({ ...fields(), customAmount: "1200" }, TODAY, NOW, PLAYER, DECLAN);
  assert.ok(saved.ok, JSON.stringify(!saved.ok && saved.errors));
  assert.deepEqual([saved.setup.planPathway.oneWindowMinor, saved.setup.planPathway.twoWindowMinor], [160000, 250000], "the list prices, not the custom amount");
  assert.equal(saved.setup.planPathway.version, "full");
});

test("window 1 offers the next 4 Early and Mid windows; Early drops out in March and Mid in September", () => {
  const labels = (today: string) => upcomingWindows(today).map(item => item.label);
  assert.deepEqual(upcomingWindows("2026-12-26"), [
    { value: "2027-01", label: "Early 2027 (Jan to Mar)" }, { value: "2027-07", label: "Mid 2027 (Jun to Sep)" },
    { value: "2028-01", label: "Early 2028 (Jan to Mar)" }, { value: "2028-07", label: "Mid 2028 (Jun to Sep)" },
  ], "the stored keys are the same as before");
  const fromEarly = ["Early 2027 (Jan to Mar)", "Mid 2027 (Jun to Sep)", "Early 2028 (Jan to Mar)", "Mid 2028 (Jun to Sep)"];
  const fromMid = ["Mid 2027 (Jun to Sep)", "Early 2028 (Jan to Mar)", "Mid 2028 (Jun to Sep)", "Early 2029 (Jan to Mar)"];
  assert.deepEqual(labels("2027-02-28"), fromEarly, "February: Early is offered");
  assert.deepEqual(labels("2027-03-01"), fromMid, "March: it is not");
  assert.deepEqual(labels("2027-08-31"), fromMid, "August: Mid is offered");
  assert.deepEqual(labels("2027-09-01"), ["Early 2028 (Jan to Mar)", "Mid 2028 (Jun to Sep)", "Early 2029 (Jan to Mar)", "Mid 2029 (Jun to Sep)"], "September: it is not");
  const window1Error = (window1: string, today: string) => validatePathway({ ...LETTER_SETUP, provenSpender: "", window1 }, today, "one_window").errors.window1;
  assert.ok(window1Error("2026-07", TODAY), "a past window is refused");
  assert.equal(window1Error("2027-01", "2027-02-28"), undefined, "the save accepts Early in February");
  assert.ok(window1Error("2027-01", "2027-03-01"), "the save refuses it in March");
});

/* ---------- Issue #705: the price strip in the offer currency ---------- */

const fixed = (rowId: string, currency: string, fullMinor: number) => ({ rowId, currency, fullMinor });
const GBP_FIXED = [fixed("pr-declan-one", "GBP", 140000), fixed("pr-declan-two", "GBP", 220000)];

test("the strip's prices: a currency switched to fixed shows its fixed prices; any other currency shows the Price Book euros and says it is a live rate", () => {
  const two = DECLAN[1];
  assert.deepEqual(stripPrices(DECLAN, two, "EUR", GBP_FIXED), { currency: "EUR", oneMinor: 160000, twoMinor: 250000, liveRate: false }, "EUR is the Price Book's own currency");
  assert.deepEqual(stripPrices(DECLAN, two, "GBP", GBP_FIXED), { currency: "GBP", oneMinor: 140000, twoMinor: 220000, liveRate: false }, "GBP is fixed: its own prices");
  assert.deepEqual(stripPrices(DECLAN, two, "USD", GBP_FIXED), { currency: "EUR", oneMinor: 160000, twoMinor: 250000, liveRate: true }, "USD is a live rate: euros, converted when sent");
  assert.deepEqual(stripPrices(DECLAN, DECLAN[0], "GBP", GBP_FIXED), stripPrices(DECLAN, two, "GBP", GBP_FIXED), "the chosen row does not change the list's prices");
  assert.deepEqual(stripPrices(DECLAN, two, "GBP", []), { currency: "EUR", oneMinor: 160000, twoMinor: 250000, liveRate: true }, "no fixed price at all: euros");
  assert.equal(stripPrices(DECLAN, two, "", GBP_FIXED).liveRate, false, "no currency yet: nothing to convert");
  // A fixed price for only one of the two rows would mix currencies in one line, so the whole strip stays in euros (the server also falls back to the live rate for that row).
  assert.deepEqual(stripPrices(DECLAN, two, "GBP", [GBP_FIXED[1]]), { currency: "EUR", oneMinor: 160000, twoMinor: 250000, liveRate: true });
  // A list with one program: that program in the currency, the other is not set.
  assert.deepEqual(stripPrices([DECLAN[1]], DECLAN[1], "GBP", GBP_FIXED), { currency: "GBP", oneMinor: null, twoMinor: 220000, liveRate: false });
  // An archived row is not part of the list's prices, fixed or not.
  const archived = [DECLAN[0], { ...DECLAN[1], archived: true, id: "pr-old-two", fullMinor: 100000 }, DECLAN[1]];
  assert.equal(stripPrices(archived, DECLAN[0], "EUR", []).twoMinor, 250000);
});

test("listRows and listPrices agree: the chosen row gives its own program, the other is the list's cheapest active row", () => {
  const more = [...DECLAN, row("pr-declan-two-b", "pl-declan", "two_window", 240000), row("pr-main-one", "pl-main", "one_window", 100000)];
  const { one, two } = listRows(more, DECLAN[0]);
  assert.deepEqual([one?.id, two?.id], ["pr-declan-one", "pr-declan-two-b"]);
  assert.deepEqual(listPrices(more, DECLAN[0]), { oneMinor: one?.fullMinor, twoMinor: two?.fullMinor });
  assert.deepEqual(listPrices(more, DECLAN[1]), { oneMinor: 160000, twoMinor: 250000 }, "the chosen Two Window row wins for its own program");
});

test("the form gets only the fixed prices of its own rows in the currencies switched to fixed", () => {
  const mode = (currency: string, kind: CurrencyMode["mode"]): CurrencyMode => ({ currency, mode: kind, updatedAt: "2026-12-01T00:00:00.000Z", updatedBy: "Lore" });
  const amount = (rowId: string, currency: string, fullMinor: number): FixedPrice => ({ rowId, currency, fullMinor, firstMinor: 1, secondMinor: 2, updatedAt: "2026-12-01T00:00:00.000Z", updatedBy: "Lore" });
  const all = [amount("pr-declan-one", "GBP", 140000), amount("pr-declan-one", "USD", 150000), amount("pr-main-one", "GBP", 130000)];
  assert.deepEqual(formFixedPrices(DECLAN, [mode("GBP", "fixed"), mode("USD", "live")], all), [{ rowId: "pr-declan-one", currency: "GBP", fullMinor: 140000 }]);
  assert.deepEqual(formFixedPrices(DECLAN, [mode("GBP", "live"), mode("USD", "live")], all), []);
});
