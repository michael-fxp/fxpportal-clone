import assert from "node:assert/strict";
import test from "node:test";
import {
  BANK_CURRENCIES, CODE_PATTERN, PAYMENT_CLAUSE, TERMS_OF_SERVICE, addDays, amountDueMinor, bankBlocks, convertUp, defaultSplit, euro, fxCurrencyFor, nextPlanStatus, offerExpired, paymentReference,
  playerGate, priceLine, pricing, publicCode, secondDueText, settlementCurrency, standardPriceMinor, validateSetup,
} from "../src/lib/payment-plan";
import type { BankDetails } from "../src/lib/payment-plan";
import { LETTER_SETUP } from "./onboarding-fixtures";

const TODAY = "2026-11-18", NOW_MS = Date.parse("2026-11-18T02:00:00Z");
const setup = (patch: Record<string, string> = {}) => ({
  package: "one_window", windows: "Winter 2027", paymentOption: "full", btPrice: "2500", splitFirst: "", splitSecond: "", splitDueDate: "", offerExpiresOn: "2026-11-30", country: "DE",
  payerName: "Pat Payer", payerEmail: "Payer@Example.test", payerPhoneCountry: "us", payerWhatsappNational: "202 555 0147", ...LETTER_SETUP, ...patch,
});

test("AC1: €2,500.00 gives a standard price of €2,630.00 and a saving of €130.00; the price is the closer's, not a list", () => {
  assert.equal(standardPriceMinor(250000), 263000);
  assert.deepEqual(pricing(250000), { btMinor: 250000, standardMinor: 263000, savingMinor: 13000 });
  assert.equal(euro(263000), "€2,630.00");
  // Another player's own price: ÷ 0.95 and the nearest €10.00.
  assert.deepEqual(pricing(180000), { btMinor: 180000, standardMinor: 189000, savingMinor: 9000 });
  assert.equal(standardPriceMinor(310000), 326000, "3100 / 0.95 = 3263.16, nearest 10 is 3260");
});

test("AC1: the server ignores a sent standard price and saving and recalculates them", () => {
  const checked = validateSetup({ ...setup(), standardPrice: "9999", saving: "1" }, TODAY, NOW_MS);
  assert.ok(checked.ok);
  assert.equal(checked.setup.price.standardMinor, 263000);
  assert.equal(checked.setup.price.savingMinor, 13000);
  assert.equal(validateSetup({ ...setup(), surprise: "x" }, TODAY, NOW_MS).ok, false, "other unknown keys are refused");
});

test("AC2: a split defaults to 50/50 with the default due date and needs no approval; other amounts or a date need approval; the amounts add up to the price", () => {
  assert.deepEqual(defaultSplit(250000), { firstMinor: 125000, secondMinor: 125000 });
  assert.deepEqual(defaultSplit(250001), { firstMinor: 125001, secondMinor: 125000 });
  const plain = validateSetup(setup({ paymentOption: "split" }), TODAY, NOW_MS);
  assert.ok(plain.ok); assert.equal(plain.setup.custom, false); assert.deepEqual(plain.setup.split, { firstMinor: 125000, secondMinor: 125000, dueDate: null });
  const amounts = validateSetup(setup({ paymentOption: "split", splitFirst: "1500", splitSecond: "1000" }), TODAY, NOW_MS);
  assert.ok(amounts.ok); assert.equal(amounts.setup.custom, true);
  const dated = validateSetup(setup({ paymentOption: "split", splitDueDate: "2027-01-10" }), TODAY, NOW_MS);
  assert.ok(dated.ok); assert.equal(dated.setup.custom, true);
  const wrong = validateSetup(setup({ paymentOption: "split", splitFirst: "1600", splitSecond: "1000" }), TODAY, NOW_MS);
  assert.equal(wrong.ok, false);
  if (!wrong.ok) assert.match(wrong.errors.splitSecond, /add up to the bank transfer price of €2,500.00/);
});

test("setup checks: required PDF fields, expiry not in the past, the country sets the settlement currency, the payer is normalised", () => {
  const empty = validateSetup({}, TODAY, NOW_MS);
  assert.equal(empty.ok, false);
  if (!empty.ok) for (const key of ["package", "windows", "btPrice", "offerExpiresOn", "country", "payerName", "payerEmail", "payerWhatsappNational"]) assert.ok(empty.errors[key], key);
  assert.equal(validateSetup(setup({ offerExpiresOn: "2026-11-17" }), TODAY, NOW_MS).ok, false);
  const ok = validateSetup(setup({ country: "au" }), TODAY, NOW_MS);
  assert.ok(ok.ok);
  assert.equal(ok.setup.country, "AU"); assert.equal(ok.setup.settlementCurrency, "AUD"); assert.equal(ok.setup.payer.email, "payer@example.test"); assert.equal(ok.setup.payer.whatsapp, "+12025550147");
  assert.equal(settlementCurrency("DE"), "EUR"); assert.equal(settlementCurrency("us"), "USD"); assert.equal(settlementCurrency("GB"), "GBP"); assert.equal(settlementCurrency("CA"), "CAD"); assert.equal(settlementCurrency("NZ"), "EUR");
});

test("AC6: the letter's price line is the PDF approved copy with the player's amounts; the default due date reads the 28-day text, an approved date reads the date", () => {
  const base = { btPriceMinor: 250000, standardPriceMinor: 263000, savingMinor: 13000, splitFirstMinor: null, splitSecondMinor: null, splitDueDate: null, firstFundsOn: null };
  assert.equal(priceLine({ ...base, paymentOption: "full" }), "Your price: €2,500.00 by bank transfer. You save €130.00 on the standard price of €2,630.00.");
  assert.equal(priceLine({ ...base, paymentOption: "split", splitFirstMinor: 160000, splitSecondMinor: 90000, splitDueDate: "2026-12-20" }),
    "Split payment by bank transfer: €1,600.00 now, €900.00 by December 20, 2026. You save €130.00 on the standard price of €2,630.00.");
  assert.equal(priceLine({ ...base, paymentOption: "split", splitFirstMinor: 125000, splitSecondMinor: 125000 }),
    "Split payment by bank transfer: €1,250.00 now, €1,250.00 due 28 days after we receive your first payment. You save €130.00 on the standard price of €2,630.00.");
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

test("AC5 / item 17: bank details in the order EUR, USD, GBP, AUD, CAD; the local currency shows the amount at the fixed rate rounded up; no local account shows EUR", () => {
  const details = (name: string): BankDetails => ({ accountName: "FXP", bankName: name, accountNumber: "1", routing: "", address: "" });
  const stored = { CAD: details("c"), EUR: details("e"), GBP: details("g"), USD: details("u") };
  const blocks = bankBlocks(stored, { settlement: "USD", fxRate: "1.0843", amountsMinor: [250000] });
  assert.deepEqual(blocks.map(block => block.currency), ["EUR", "USD", "GBP", "CAD"]);
  assert.deepEqual(blocks.find(block => block.currency === "USD")?.amounts, ["$2,711.00"], "2500 × 1.0843 = 2710.75, rounded up");
  assert.equal(blocks.find(block => block.primary)?.currency, "USD");
  assert.deepEqual(blocks.find(block => block.currency === "EUR")?.amounts, ["€2,500.00"]);
  const none = bankBlocks(stored, { settlement: "AUD", fxRate: null, amountsMinor: [250000] });
  assert.equal(none.find(block => block.primary)?.currency, "EUR", "no AUD account: EUR details and the euro amount");
  assert.equal(convertUp(250000, "1"), 2500); assert.equal(convertUp(100, "1.000001"), 2);
  assert.equal(fxCurrencyFor("USD", stored, { USD: "1.08" }), "USD"); assert.equal(fxCurrencyFor("AUD", stored, { AUD: "1.6" }), null); assert.equal(fxCurrencyFor("EUR", stored, {}), null);
  assert.deepEqual([...BANK_CURRENCIES], ["EUR", "USD", "GBP", "AUD", "CAD"]);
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

test("gating: a new-flow player sees only the payment screen until the terms are accepted and in Awaiting payment, Card requested and Card link sent; old-flow players are never redirected", () => {
  assert.equal(playerGate(null), null);
  assert.equal(playerGate({ flowVersion: 1, status: "awaiting_payment", termsAccepted: false, invoiceDetails: false }), null);
  assert.equal(playerGate({ flowVersion: 2, status: "proof_uploaded", termsAccepted: false, invoiceDetails: false }), "/player/payment");
  for (const status of ["awaiting_payment", "card_requested", "card_link_sent"]) assert.equal(playerGate({ flowVersion: 2, status, termsAccepted: true, invoiceDetails: true }), "/player/payment", status);
  // Issue #176: after the payment, the invoice details screen until they are sent.
  for (const status of ["proof_uploaded", "funds_received"]) assert.equal(playerGate({ flowVersion: 2, status, termsAccepted: true, invoiceDetails: false }), "/player/invoice-details", status);
  for (const status of ["proof_uploaded", "funds_received"]) assert.equal(playerGate({ flowVersion: 2, status, termsAccepted: true, invoiceDetails: true }), null, status);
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
});

test("AC6: the Terms of Service carry the PDF payment clause verbatim", () => {
  assert.equal(PAYMENT_CLAUSE, "Prices are shown as bank transfer prices, which include a saving on the standard price. Card payments are available on request, charged at the standard price and paid in full. Split payments are available by bank transfer only.");
  assert.ok(TERMS_OF_SERVICE.some(section => section.body === PAYMENT_CLAUSE));
});

test("plan 2 card transitions: request only from Awaiting payment; approve and decline from Card requested; return from either card status; the form needs a reason and both ticks", async () => {
  const { nextPlanStatus: next, cardRequestSchema, invoiceUrlOk } = await import("../src/lib/payment-plan");
  assert.equal(next("awaiting_payment", "request_card"), "card_requested");
  for (const from of ["proof_uploaded", "card_requested", "card_link_sent", "funds_received"]) assert.equal(next(from, "request_card"), undefined, from);
  assert.equal(next("card_requested", "approve_card"), "card_link_sent"); assert.equal(next("card_link_sent", "approve_card"), undefined);
  assert.equal(next("card_requested", "decline_card"), "awaiting_payment"); assert.equal(next("card_link_sent", "decline_card"), undefined);
  assert.equal(next("card_requested", "return_to_bank"), "awaiting_payment"); assert.equal(next("card_link_sent", "return_to_bank"), "awaiting_payment"); assert.equal(next("awaiting_payment", "return_to_bank"), undefined);
  assert.equal(next("card_link_sent", "funds_received"), "funds_received"); assert.equal(next("card_requested", "funds_received"), undefined);
  assert.ok(cardRequestSchema.safeParse({ reason: "fees", tickTerms: true, tickCardholder: true }).success);
  assert.ok(!cardRequestSchema.safeParse({ reason: "fees", tickTerms: true, tickCardholder: false }).success);
  assert.ok(!cardRequestSchema.safeParse({ reason: "other", tickTerms: true, tickCardholder: true }).success);
  assert.ok(cardRequestSchema.safeParse({ reason: "other", otherText: "x", tickTerms: true, tickCardholder: true }).success);
  assert.ok(invoiceUrlOk("https://shop.test/i")); assert.ok(!invoiceUrlOk("http://shop.test/i")); assert.ok(!invoiceUrlOk("javascript:alert(1)"));
});
