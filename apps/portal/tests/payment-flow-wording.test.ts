import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CARD_CARDHOLDER_TICK, CARD_REASONS, CARD_SPLIT_NOTICE, CARD_SUBMIT_LABEL, cardTermsText, cardTermsTickLabel } from "../src/lib/payment-plan";
import { CARD_BUTTON_LABEL, CLOSER_CARD_LINE, PAYMENT_CLAUSE, PLAYER_STATUS_TEXT, TERMS_OF_SERVICE, TERMS_ACCEPT_LABEL, wordingProblems } from "../src/lib/payment-plan";
import { SETUP_INVITE_INTRO, cardDeclinedMail, cardLinkMail, cardReturnedMail, letterLines, letterMail, proofRejectedMail, reviewerAlertMail, youreInMail } from "../src/lib/payment-flow-mail";
import { acceptanceLetterPdf } from "../src/server/acceptance-letter";
import { PaymentScreenView } from "../src/components/payment-screen";
import type { PaymentScreen } from "../src/server/payment-flow";

/*
 * The wording rule (PDF, AC6): no new text says "extra" or "5% more", and card is mentioned only on the "Can't pay by bank transfer?" button, the card request screens, the Terms of Service
 * payment clause and the closer line. Every new string the player or the payer reads is scanned here.
 */
// tsx compiles the design-system sources with the classic JSX runtime, which looks up a global React (see payment-link-ui.test.ts).
Object.assign(globalThis, { React });
const letter = { playerName: "Test Player", package: "one_window", windows: "Winter 2027", offerExpiresOn: "2026-11-30", reference: "FXP-7K2Q9M", btPriceMinor: 250000, standardPriceMinor: 263000, savingMinor: 13000,
  splitFirstMinor: 125000, splitSecondMinor: 125000, splitDueDate: null, firstFundsOn: null };
const texts = () => [
  ...letterLines({ ...letter, paymentOption: "full" }), ...letterLines({ ...letter, paymentOption: "split" }),
  ...[false, true].flatMap(copy => { const mail = letterMail({ ...letter, paymentOption: "split", to: "p@example.test", copy, baseUrl: "https://portal.test" }); return [mail.subject, mail.text, mail.html]; }),
  ...[false, true].flatMap(copy => { const mail = youreInMail({ to: "p@example.test", playerName: "Test", copy, baseUrl: "https://portal.test", welcomePackUrl: "https://portal.test/welcome/x.pdf" }); return [mail.subject, mail.text, mail.html]; }),
  ...(() => { const mail = proofRejectedMail({ to: "p@example.test", playerName: "Test", reason: "Amount not found", baseUrl: "https://portal.test" }); return [mail.subject, mail.text]; })(),
  ...(["proof", "split"] as const).map(kind => reviewerAlertMail({ to: "a@example.test", kind, playerName: "Test", reviewUrl: "https://portal.test/approvals/x" }).text),
  ...Object.entries(PLAYER_STATUS_TEXT).filter(([status]) => !status.startsWith("card_")).map(([, text]) => text), ...TERMS_OF_SERVICE.filter(section => section.body !== PAYMENT_CLAUSE).flatMap(section => [section.title, section.body]), TERMS_ACCEPT_LABEL, SETUP_INVITE_INTRO, CARD_BUTTON_LABEL,
];

test("AC6: no new text says extra or 5% more, and none mentions card outside the allowed places", () => {
  for (const text of texts()) assert.deepEqual(wordingProblems(text), [], text.slice(0, 120));
  assert.deepEqual(wordingProblems(PAYMENT_CLAUSE, true), [], "the payment clause may name card");
  assert.deepEqual(wordingProblems(CLOSER_CARD_LINE, true), [], "the closer line may name card");
  assert.deepEqual(wordingProblems("Card costs 5% more"), ["says 5% more", "mentions card"]);
  assert.deepEqual(wordingProblems("an extra fee"), ["says extra"]);
});

test("AC6: the source of the new screens never says extra or 5% more", () => {
  for (const file of ["src/components/card-request-queue.tsx", "src/server/payment-flow.ts", "src/components/payment-screen.tsx", "src/components/payment-forms.tsx", "src/components/payment-setup-section.tsx", "src/components/payment-plan-review.tsx", "src/lib/payment-flow-mail.ts", "src/lib/payment-plan.ts"]) {
    // Comments describe the rule and are not shown to anyone; the rule's own patterns are left out.
    const source = readFileSync(resolve(file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "").replace(/export function wordingProblems[\s\S]*?\n}\n/, "");
    assert.doesNotMatch(source, /["'`>][^"'`<]*\bextra\b/i, file);
    assert.doesNotMatch(source, /["'`>][^"'`<]*5\s*%\s*more/i, file);
  }
});

const screen = (patch: Partial<PaymentScreen> = {}): PaymentScreen => ({
  state: "payment", status: "awaiting_payment", statusLabel: "Awaiting payment", playerText: "Complete your payment", expiresOn: "2026-11-30", expiresText: "November 30, 2026", expired: false,
  packageLabel: "One Window", windows: "Winter 2027", price: "€2,500.00", standardPrice: "€2,630.00", saving: "€130.00", priceLine: "", split: { first: "€1,250.00", secondText: "€1,250.00 due 28 days after we receive your first payment" },
  banks: [{ currency: "EUR", primary: true, amounts: ["€1,250.00", "€1,250.00"], details: { accountName: "FXP", bankName: "Bank", accountNumber: "DE00", routing: "", address: "" } }],
  reference: "FXP-7K2Q9M", canUpload: true, canRequestCard: true, cardButtonLabel: CARD_BUTTON_LABEL, amountStillDue: null, sent: { amount: "€2,500.00", onText: "November 18, 2026" }, rejection: null,
  card: { split: true, invoiceUrl: null, declined: null, returned: false }, second: null, ...patch,
});
const visibleText = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");

test("AC5 (owner, 23 Nov: the stepper as the step card's flush head, then the title inside the step card, then the expiry below it): the default payment screen shows the expiry, the price with the saving, the split with the 28-day text, the bank details, the reference, the upload and the small button, and no card mention", () => {
  const markup = renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen(), playerName: "Test" })), text = visibleText(markup);
  assert.ok(text.includes("Offer open until November 30, 2026"), "the expiry shows");
  assert.match(markup, /class="pay-wizard__card"><section class="ds-progress-disclosure ds-progress-disclosure--flush ds-progress-disclosure--head pay-wizard__progress"[^>]*aria-label="Payment steps">[\s\S]*?<\/section><h1 class="pay-wizard__heading">Complete your payment<\/h1>/, "the expandable stepper heads the step card, then the title");
  assert.match(markup, /ds-progress-disclosure__title" data-state="current">Your plan<\/span><span class="ds-progress-disclosure__count"><span aria-hidden="true"> · <\/span>1 of 3/, "the closed row: the active step, tinted, and its count, with no number prefix");
  assert.ok(!markup.includes("pay-wizard__steps-card") && !/Step \d of \d/.test(text), "no separate step bar or Step N of M line");
  assert.equal((markup.match(/progress-step--locked/g) ?? []).length, 2, "later steps are locked");
  assert.ok(!markup.includes("progress-step__button"), "the first step has no earlier step to go back to");
  assert.ok(markup.indexOf("Offer open until November 30, 2026") > markup.indexOf('class="pay-wizard__nav"'), "the expiry is below the step card");
  assert.equal((markup.match(/<h1\b/g) ?? []).length, 1, "one page title");
  for (const part of ["€2,500.00", "You save €130.00 on the standard price of €2,630.00.", "€1,250.00 due 28 days after we receive your first payment", "FXP-7K2Q9M", "DE00", "Pay and upload proof", "Can't pay by bank transfer?"]) assert.ok(text.includes(part), part);
  assert.deepEqual(wordingProblems(text), []);
  assert.match(markup, /class="ds-price"/); assert.match(markup, /class="ds-bank"/);
});

test("AC8: Proof uploaded reads 'Payment sent, we're verifying' and opens the steps; an expired offer shows Offer expired and no upload", () => {
  const verifying = visibleText(renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen({ status: "proof_uploaded", playerText: "Payment sent, we're verifying", canUpload: false, canRequestCard: false }), playerName: "Test" })));
  assert.ok(verifying.includes("Payment sent, we're verifying")); assert.ok(verifying.includes("Continue"), "Continue opens the next step"); assert.ok(!verifying.includes("Upload proof of payment"));
  const expired = visibleText(renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen({ expired: true, canUpload: false, canRequestCard: false }), playerName: "Test" })));
  assert.ok(expired.includes("Offer expired")); assert.ok(!expired.includes("Upload proof of payment")); assert.ok(!expired.includes("Can't pay by bank transfer?"));
  const terms = visibleText(renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen({ state: "terms" }), playerName: "Test" })));
  assert.ok(terms.includes(PAYMENT_CLAUSE)); assert.ok(terms.includes("Refund policy"));
  assert.ok(terms.includes("Terms of Service")); assert.ok(!terms.includes("Program Terms"), "owner, 19 Nov: the page is called Terms of Service"); assert.ok(!terms.includes("FXP-7K2Q9M"), "no payment details before the terms");
});

test("AC3 / AC6: the Acceptance Letter PDF is a PDF with the approved copy, the euro sign encoded in WinAnsi", () => {
  const bytes = acceptanceLetterPdf({ ...letter, paymentOption: "full" }), text = new TextDecoder("latin1").decode(bytes);
  assert.ok(text.startsWith("%PDF-1.4")); assert.ok(text.trimEnd().endsWith("%%EOF"));
  assert.ok(text.includes("Your price: \\2002,500.00 by bank transfer."), "€ is byte 0x80 (octal 200)");
  assert.ok(text.includes("You save \\200130.00 on the standard price of") && text.includes("\\2002,630.00."), "the line wraps before the standard price");
  assert.ok(!/card/i.test(text));
});

/* ---------- Plan 2: the card screens ---------- */

/** Texts on the card request screens and the card mails: they may name card (PDF exception), never "extra" or "5% more". */
const cardTexts = () => [
  ...CARD_REASONS.map(reason => reason.label), cardTermsText("€2,630.00"), CARD_SPLIT_NOTICE, cardTermsTickLabel("€2,630.00"), CARD_CARDHOLDER_TICK, CARD_SUBMIT_LABEL,
  ...(() => { const mail = cardLinkMail({ to: "p@example.test", playerName: "Test", standardPrice: "€2,630.00", invoiceUrl: "https://shop.test/i", baseUrl: "https://portal.test" }); return [mail.subject, mail.text, mail.html]; })(),
  ...(() => { const mail = cardDeclinedMail({ to: "p@example.test", playerName: "Test", reason: "Use Wise", baseUrl: "https://portal.test" }); return [mail.subject, mail.text, mail.html]; })(),
  ...(() => { const mail = cardReturnedMail({ to: "p@example.test", playerName: "Test", baseUrl: "https://portal.test" }); return [mail.subject, mail.text, mail.html]; })(),
  reviewerAlertMail({ to: "a@example.test", kind: "card", playerName: "Test", reviewUrl: "https://portal.test/approvals/x", reason: "Transfer fees are too high" }).text,
];

test("AC12: the card form copy is the PDF text, verbatim with the standard price", () => {
  assert.deepEqual(CARD_REASONS.map(reason => reason.label), ["My bank doesn't allow international transfers", "Transfer fees are too high", "I'd prefer to pay by card", "Other"]);
  assert.equal(cardTermsText("€2,630.00"), "Card payment is available at the standard price of €2,630.00, paid in full. Split payments are bank transfer only.");
  assert.equal(CARD_SPLIT_NOTICE, "Requesting card switches you to pay in full.");
  assert.equal(cardTermsTickLabel("€2,630.00"), "I agree to the FXP Terms of Service, including that card payment is at the standard price of €2,630.00, paid in full, and I'll contact FXP first about any payment issue.");
  assert.equal(CARD_CARDHOLDER_TICK, "I am the cardholder, or I have the cardholder's permission to make this payment.");
  assert.equal(CARD_SUBMIT_LABEL, "Request card payment");
});

test("wording rule on the card screens: card allowed, never extra or 5% more; the card states never show the bank upload", () => {
  for (const text of cardTexts()) assert.deepEqual(wordingProblems(text, true), [], text.slice(0, 120));
  const requested = visibleText(renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen({ status: "card_requested", playerText: "Card requested", canUpload: false, canRequestCard: false }), playerName: "Test" })));
  assert.ok(requested.includes("Card requested")); assert.ok(!requested.includes("Upload proof of payment")); assert.ok(!requested.includes("FXP-7K2Q9M"), "no bank details");
  assert.deepEqual(wordingProblems(requested, true), []);
  const linked = renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen({ status: "card_link_sent", playerText: "Card link sent", canUpload: false, canRequestCard: false, card: { split: false, invoiceUrl: "https://shop.test/i", declined: null, returned: false } }), playerName: "Test" }));
  assert.match(linked, /href="https:\/\/shop.test\/i"/); assert.ok(!visibleText(linked).includes("Upload proof of payment"));
  // Back in Awaiting payment after a decline: the default screen again, card only on the button (the reason is the admin's own words).
  const declined = visibleText(renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen({ card: { split: true, invoiceUrl: null, declined: "Use Wise", returned: false } }), playerName: "Test" })));
  assert.ok(declined.includes("Use Wise")); assert.deepEqual(wordingProblems(declined.replace(CARD_BUTTON_LABEL, "")), []);
});

test("phase 3: payer reminders never name card, extra or 5% more; staff flags never say extra or 5% more", async () => {
  const { payerReminderMail, staffFlagMail, REMINDER_SUBJECT } = await import("../src/lib/payment-flow-mail");
  for (const kind of Object.keys(REMINDER_SUBJECT) as (keyof typeof REMINDER_SUBJECT)[]) for (const payer of [true, false]) {
    const mail = payerReminderMail({ to: "p@example.test", kind, playerName: "Pia", payer, amount: "€1,250.00", date: "2026-11-30", baseUrl: "https://portal.test" });
    assert.deepEqual(wordingProblems(`${mail.subject}\n${mail.text}`), [], `${kind} ${payer}`);
    assert.ok(!/FXP-/.test(mail.subject), "no reference in a subject");
  }
  for (const kind of ["check", "funds", "card", "closer", "overdue", "expired_invoice"] as const) {
    const mail = staffFlagMail({ to: "a@example.test", kind, playerName: "Pia", reviewUrl: "https://portal.test/approvals/x", seq: 2 });
    assert.deepEqual(wordingProblems(`${mail.subject}\n${mail.text}`, true), []);
  }
});

test("AC16: at Funds received the screen shows the second payment with its due date, the bank details and the upload, and no card button", () => {
  const second = { amount: "€1,250.00", dueText: "€1,250.00 due on November 22, 2026", banks: screen().banks, canUpload: true, uploaded: false, recorded: false, rejection: null };
  const text = visibleText(renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen({ status: "funds_received", playerText: "You're in", canUpload: false, canRequestCard: false, second }), playerName: "Test" })));
  for (const part of ["You're in", "Second payment", "€1,250.00 due on November 22, 2026", "FXP-7K2Q9M", "Upload proof of payment"]) assert.ok(text.includes(part), part);
  assert.deepEqual(wordingProblems(text), []);
  const checking = visibleText(renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen({ status: "funds_received", playerText: "You're in", canUpload: false, canRequestCard: false, second: { ...second, canUpload: false, uploaded: true } }), playerName: "Test" })));
  assert.ok(checking.includes("Second payment sent, we're verifying")); assert.ok(!checking.includes("Upload proof of payment"));
});
