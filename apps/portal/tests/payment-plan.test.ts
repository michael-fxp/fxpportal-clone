import assert from "node:assert/strict";
import test from "node:test";
import {
  BANK_CURRENCIES, CODE_PATTERN, PAYMENT_CLAUSE, TERMS_OF_SERVICE, TERMS_VERSION, addDays, amountDueMinor, bankBlocks, convertUp, defaultSplit, euro, fxCurrencyFor, lockRates, lockedRatesOf, nextPlanStatus, offerExpired, paymentReference,
  playerGate, quoteMinor, sentTickLabel, toEurMinor, priceLine, pricing, publicCode, secondDueText, settlementCurrency, validateSetup,
} from "../src/lib/payment-plan";
import type { BankDetails } from "../src/lib/payment-plan";
import { LETTER_SETUP } from "./onboarding-fixtures";

const TODAY = "2026-11-18", NOW_MS = Date.parse("2026-11-18T02:00:00Z");
const setup = (patch: Record<string, string> = {}) => ({
  package: "one_window", windows: "Winter 2027", paymentOption: "full", btPrice: "2500", splitFirst: "", splitSecond: "", splitDueDate: "", offerExpiresOn: "2026-11-30", country: "DE",
  payerName: "Pat Payer", payerEmail: "Payer@Example.test", payerPhoneCountry: "us", payerWhatsappNational: "202 555 0147", ...LETTER_SETUP, ...patch,
});

test("issue #174: the agreed price is the price: no worked-out standard price or saving; the full price is kept for a card payment", () => {
  assert.deepEqual(pricing(250000), { btMinor: 250000, standardMinor: 250000, savingMinor: 0 });
  assert.deepEqual(pricing(260000, 250000), { btMinor: 260000, standardMinor: 250000, savingMinor: 0 }, "a split total above the full price");
  assert.equal(euro(263000), "€2,630.00");
});

test("AC1: the server ignores a sent standard price and saving and recalculates them", () => {
  const checked = validateSetup({ ...setup(), standardPrice: "9999", saving: "1" }, TODAY, NOW_MS);
  assert.ok(checked.ok);
  assert.equal(checked.setup.price.standardMinor, 250000);
  assert.equal(checked.setup.price.savingMinor, 0);
  assert.equal(validateSetup({ ...setup(), surprise: "x" }, TODAY, NOW_MS).ok, false, "other unknown keys are refused");
});

test("AC2: a split defaults to 50/50 and needs no approval; other amounts need approval; the closer's old due date is ignored (issue #186); the amounts add up to the price", () => {
  assert.deepEqual(defaultSplit(250000), { firstMinor: 125000, secondMinor: 125000 });
  assert.deepEqual(defaultSplit(250001), { firstMinor: 125001, secondMinor: 125000 });
  const plain = validateSetup(setup({ paymentOption: "split" }), TODAY, NOW_MS);
  assert.ok(plain.ok); assert.equal(plain.setup.custom, false); assert.deepEqual(plain.setup.split, { firstMinor: 125000, secondMinor: 125000, dueDate: null });
  const amounts = validateSetup(setup({ paymentOption: "split", splitFirst: "1500", splitSecond: "1000" }), TODAY, NOW_MS);
  assert.ok(amounts.ok); assert.equal(amounts.setup.custom, true);
  const dated = validateSetup(setup({ paymentOption: "split", splitDueDate: "2027-01-10" }), TODAY, NOW_MS);
  assert.ok(dated.ok); assert.equal(dated.setup.custom, false); assert.equal(dated.setup.split?.dueDate, null);
  const wrong = validateSetup(setup({ paymentOption: "split", splitFirst: "1600", splitSecond: "1000" }), TODAY, NOW_MS);
  assert.equal(wrong.ok, false);
  if (!wrong.ok) assert.match(wrong.errors.splitSecond, /add up to the bank transfer price of €2,500.00/);
});

test("setup checks: required PDF fields, expiry not in the past, the country sets the settlement currency, the payer is normalised", () => {
  const empty = validateSetup({}, TODAY, NOW_MS);
  assert.equal(empty.ok, false);
  if (!empty.ok) for (const key of ["package", "window1", "btPrice", "offerExpiresOn", "country", "dateOfBirth", "payerName", "payerEmail", "payerWhatsappNational"]) assert.ok(empty.errors[key], key);
  assert.equal(validateSetup(setup({ offerExpiresOn: "2026-11-17" }), TODAY, NOW_MS).ok, false);
  const ok = validateSetup(setup({ country: "au" }), TODAY, NOW_MS);
  assert.ok(ok.ok);
  assert.equal(ok.setup.country, "AU"); assert.equal(ok.setup.settlementCurrency, "AUD"); assert.equal(ok.setup.payer.email, "payer@example.test"); assert.equal(ok.setup.payer.whatsapp, "+12025550147");
  assert.equal(settlementCurrency("DE"), "EUR"); assert.equal(settlementCurrency("us"), "USD"); assert.equal(settlementCurrency("GB"), "GBP"); assert.equal(settlementCurrency("CA"), "CAD"); assert.equal(settlementCurrency("NZ"), "NZD"); assert.equal(settlementCurrency("BR"), "EUR");
});

test("AC6: the letter's price line is the PDF approved copy with the player's amounts; the default due date reads the 28-day text, an approved date reads the date", () => {
  const base = { btPriceMinor: 250000, standardPriceMinor: 263000, savingMinor: 13000, splitFirstMinor: null, splitSecondMinor: null, splitDueDate: null, firstFundsOn: null };
  assert.equal(priceLine({ ...base, paymentOption: "full" }), "Your price: €2,500.00 by bank transfer.");
  assert.equal(priceLine({ ...base, paymentOption: "split", splitFirstMinor: 160000, splitSecondMinor: 90000, splitDueDate: "2026-12-20" }),
    "Split payment by bank transfer: €1,600.00 now, €900.00 by December 20, 2026.");
  assert.equal(priceLine({ ...base, paymentOption: "split", splitFirstMinor: 125000, splitSecondMinor: 125000 }),
    "Split payment by bank transfer: €1,250.00 now, €1,250.00 due 28 days after we receive your first payment.");
  assert.equal(priceLine({ ...base, paymentOption: "split", splitFirstMinor: 80000, splitSecondMinor: 170000, schedule: [{ amountMinor: 80000, dueOn: "2026-12-01" }, { amountMinor: 80000, dueOn: "2027-01-01" }, { amountMinor: 90000, dueOn: "2027-02-01" }] }),
    "Payment plan by bank transfer: €800.00 by December 1, 2026, €800.00 by January 1, 2027 and €900.00 by February 1, 2027.", "a Custom schedule");
});

test("AC5: after the first funds are recorded, the default second due date is 28 days after the bank received them", () => {
  assert.equal(secondDueText({ splitSecondMinor: 125000, splitDueDate: null, firstFundsOn: "2026-11-20" }), "€1,250.00 by December 18, 2026");
  assert.equal(addDays("2026-12-20", 28), "2027-01-17");
});

test("AC7: two players get different references, FXP- and a 6-character code without look-alike characters", () => {
  const codes = new Set(Array.from({ length: 500 }, () => publicCode()));
  assert.ok(codes.size > 495, "random codes do not repeat in practice (the database index makes them unique)");
  for (const code of codes) assert.match(code, CODE_PATTERN);
  assert.equal(paymentReference("7K2Q9M"), "FXP-7K2Q9M");
  let calls = 0;
  const fixed = (bytes: Uint8Array) => bytes.fill(calls++);
  assert.notEqual(publicCode(fixed), publicCode(fixed));
});

test("AC5 / item 17, issue #180, issue #175: bank details in the order EUR, GBP, USD, CAD, AUD, NZD, SGD, AED, ILS, MXN for every currency with a locked rate, each amount rounded up to the nearest 5; the offer currency is primary; no local account shows EUR", () => {
  const details = (name: string): BankDetails => ({ accountName: "FXP", bankName: name, accountNumber: "1", routing: "", address: "" });
  const stored = { CAD: details("c"), EUR: details("e"), GBP: details("g"), USD: details("u") };
  const blocks = bankBlocks(stored, { settlement: "USD", rates: { USD: "1.0843", GBP: "0.85" }, amountsMinor: [250000] });
  assert.deepEqual(blocks.map(block => block.currency), ["EUR", "GBP", "USD"], "CAD has no locked rate, so it cannot be paid in");
  assert.deepEqual(blocks.find(block => block.currency === "USD")?.amounts, ["$2,715.00"], "2500 × 1.0843 = 2710.75, rounded up to the nearest 5");
  assert.deepEqual(blocks.find(block => block.currency === "GBP")?.amounts, ["£2,125.00"]);
  assert.equal(blocks.find(block => block.primary)?.currency, "USD");
  assert.deepEqual(blocks.find(block => block.currency === "EUR")?.amounts, ["€2,500.00"]);
  const none = bankBlocks(stored, { settlement: "AUD", rates: {}, amountsMinor: [250000] });
  assert.equal(none.find(block => block.primary)?.currency, "EUR", "no AUD account: EUR details and the euro amount");
  // The rates locked on the offer (issue #180): the admin's figures, and PR #196's EUR-per-unit meaning; an older offer has its one fixed rate; a transfer back to EUR rounds down.
  const json = lockRates({ USD: "1.0843", GBP: "0.85", AUD: "bad" }, "2026-11-18T00:00:00.000Z")!;
  assert.deepEqual(JSON.parse(json), { rates: { USD: "0.9222539887", GBP: "1.1764705882" }, perEur: { USD: "1.0843", GBP: "0.85" }, takenAt: "2026-11-18T00:00:00.000Z", source: "settings" });
  assert.equal(lockRates({}, "2026-11-18T00:00:00.000Z"), null);
  assert.deepEqual(lockedRatesOf({ fx_rates_json: json, fx_currency: "USD", fx_rate: "1.5" }), { USD: "1.0843", GBP: "0.85" }, "the lock wins");
  assert.deepEqual(lockedRatesOf({ fx_rates_json: null, fx_currency: "USD", fx_rate: "1.0843" }), { USD: "1.0843" }, "an older offer: the rate fixed on first view");
  assert.deepEqual(lockedRatesOf({ fx_rates_json: null, fx_currency: null, fx_rate: null }), {});
  assert.equal(quoteMinor(250000, "GBP", { GBP: "0.85" }), 212500); assert.equal(quoteMinor(250100, "GBP", { GBP: "0.85" }), 213000, "2125.85, up to the nearest 5"); assert.equal(quoteMinor(250000, "AUD", {}), undefined); assert.equal(quoteMinor(250000, "EUR", {}), 250000);
  assert.equal(toEurMinor(212500, "0.85"), 250000, "the exact quote covers the price"); assert.equal(toEurMinor(271100, "1.0843"), 250023);
  assert.equal(convertUp(250000, "1"), 2500); assert.equal(convertUp(100, "1.000001"), 2);
  assert.equal(fxCurrencyFor("USD", stored, { USD: "1.08" }), "USD"); assert.equal(fxCurrencyFor("AUD", stored, { AUD: "1.6" }), null); assert.equal(fxCurrencyFor("EUR", stored, {}), null);
  assert.deepEqual([...BANK_CURRENCIES], ["EUR", "GBP", "USD", "CAD", "AUD", "NZD", "SGD", "AED", "ILS", "MXN"]);
});

test("status transitions: first proof, rejected proof, Funds received; everything else is refused", () => {
  assert.equal(nextPlanStatus("awaiting_payment", "upload_first_proof"), "proof_uploaded");
  assert.equal(nextPlanStatus("card_requested", "upload_first_proof"), undefined, "no upload in Card requested");
  assert.equal(nextPlanStatus("card_link_sent", "upload_first_proof"), undefined, "no upload in Card link sent");
  assert.equal(nextPlanStatus("proof_uploaded", "reject_first_proof"), "awaiting_payment");
  assert.equal(nextPlanStatus("proof_uploaded", "funds_received"), "funds_received");
  assert.equal(nextPlanStatus("card_link_sent", "funds_received"), "funds_received");
  assert.equal(nextPlanStatus("awaiting_payment", "funds_received"), undefined);
  assert.equal(nextPlanStatus("funds_received", "funds_received"), undefined);
});

test("gating: a new-flow player sees only the payment screen in Awaiting payment, Card requested and Card link sent (issue #180: the Terms no longer gate it); old-flow players are never redirected", () => {
  assert.equal(playerGate(null), null);
  assert.equal(playerGate({ flowVersion: 1, status: "awaiting_payment", invoiceDetails: false }), null);
  for (const status of ["awaiting_payment", "card_requested", "card_link_sent"]) assert.equal(playerGate({ flowVersion: 2, status, invoiceDetails: true }), "/player/payment", status);
  // Issue #176: after the payment, the invoice details screen until they are sent. Issue #180: the Terms no longer gate (accepted with the proof).
  for (const status of ["proof_uploaded", "funds_received"]) assert.equal(playerGate({ flowVersion: 2, status, invoiceDetails: false }), "/player/invoice-details", status);
  for (const status of ["proof_uploaded", "funds_received"]) assert.equal(playerGate({ flowVersion: 2, status, invoiceDetails: true }), null, status);
});

test("the offer expires at the end of its date in the business time zone", () => {
  const zone = "Asia/Manila";
  assert.equal(offerExpired("2026-11-30", zone, Date.parse("2026-11-30T15:59:00Z")), false, "23:59 in Manila");
  assert.equal(offerExpired("2026-11-30", zone, Date.parse("2026-11-30T16:00:00Z")), true, "midnight in Manila");
});

test("amount due: the bank transfer price in full, the first or second amount for a split, the standard price after a card switch", () => {
  const plan = { paymentOption: "split", btPriceMinor: 250000, standardPriceMinor: 263000, splitFirstMinor: 160000, splitSecondMinor: 90000, paidInFullCard: false };
  assert.equal(amountDueMinor(plan, 1), 160000); assert.equal(amountDueMinor(plan, 2), 90000);
  assert.equal(amountDueMinor({ ...plan, paymentOption: "full" }, 1), 250000);
  assert.equal(amountDueMinor({ ...plan, paidInFullCard: true }, 1), 263000);
  // Issue #180, #596: a staff-issued card link is the full price (no card fee), full payment only.
  assert.equal(amountDueMinor({ ...plan, standardPriceMinor: 250000, paidInFullCard: true }, 1), 250000); assert.equal(amountDueMinor({ ...plan, paidInFullCard: true }, 2), 0);
});

test("issues #180, #596, #594: the revised Terms of Service (new version): payment is by bank transfer (no \"only\", no card), the 1% shortfall rule, no standard-price saving; accepted in the tick", () => {
  assert.equal(TERMS_VERSION, "terms-of-service-2.1-2026-12-17");
  assert.equal(PAYMENT_CLAUSE, "Payment is by bank transfer, unless another method is agreed in writing, at the same price. You can pay in euros or in one of the other currencies on your payment screen, at the rate locked on your offer. The price on your offer is the price you pay. Payments must arrive in full in the currency on your payment screen. Shortfalls up to 1% of the amount due (maximum €15 or the equivalent) are accepted.");
  assert.doesNotMatch(PAYMENT_CLAUSE, /\bonly\b|card/i);
  assert.ok(TERMS_OF_SERVICE.some(section => section.body === PAYMENT_CLAUSE));
  for (const section of TERMS_OF_SERVICE) assert.doesNotMatch(section.body, /saving|standard price|available on request,/i, section.title);
  assert.equal(sentTickLabel("£2,125.00", "FXP-7K2Q9M"), "I sent £2,125.00 with reference FXP-7K2Q9M and agree to the Terms of Service");
});

test("plan 2 card transitions: request only from Awaiting payment; approve and decline from Card requested; return from either card status; an invoice link is https", async () => {
  const { nextPlanStatus: next, invoiceUrlOk } = await import("../src/lib/payment-plan");
  assert.equal(next("awaiting_payment", "request_card"), "card_requested");
  for (const from of ["proof_uploaded", "card_requested", "card_link_sent", "funds_received"]) assert.equal(next(from, "request_card"), undefined, from);
  assert.equal(next("card_requested", "approve_card"), "card_link_sent"); assert.equal(next("card_link_sent", "approve_card"), undefined);
  assert.equal(next("card_requested", "decline_card"), "awaiting_payment"); assert.equal(next("card_link_sent", "decline_card"), undefined);
  assert.equal(next("card_requested", "return_to_bank"), "awaiting_payment"); assert.equal(next("card_link_sent", "return_to_bank"), "awaiting_payment"); assert.equal(next("awaiting_payment", "return_to_bank"), undefined);
  assert.equal(next("card_link_sent", "funds_received"), "funds_received"); assert.equal(next("card_requested", "funds_received"), undefined);
  assert.ok(invoiceUrlOk("https://shop.test/i")); assert.ok(!invoiceUrlOk("http://shop.test/i")); assert.ok(!invoiceUrlOk("javascript:alert(1)"));
});
