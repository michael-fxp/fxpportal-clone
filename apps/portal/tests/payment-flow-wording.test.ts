import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CARD_REASONS, PAYMENT_METHOD_LINE, TROUBLE_LABEL, WISE_OR_REVOLUT, sentTickLabel } from "../src/lib/payment-plan";
import { CLOSER_CARD_LINE, PAYMENT_CLAUSE, PLAYER_STATUS_TEXT, TERMS_OF_SERVICE, wordingProblems } from "../src/lib/payment-plan";
import { SETUP_INVITE_INTRO, WELCOME_PACK_SUBJECT, cardDeclinedMail, cardLinkMail, cardReturnedMail, letterLines, letterMail, proofRejectedMail, reviewerAlertMail, welcomePackMail, youreInMail } from "../src/lib/payment-flow-mail";
import { CARD_DECLINE_REASONS } from "../src/lib/card-decline";
import { acceptanceLetterPdf } from "../src/server/acceptance-letter";
import { PaymentScreenView } from "../src/components/payment-screen";
import type { PaymentScreen } from "../src/server/payment-flow";

/*
 * The wording rule (PDF, AC6): no new text says "extra" or "5% more", and card is mentioned only on the card screens (a card request made before issue #180, a staff-issued card link),
 * the Terms of Service payment clause and the closer line. Issue #180: no card option anywhere on the player's payment screen. Every new string the player or the payer reads is scanned here.
 */
// tsx compiles the design-system sources with the classic JSX runtime, which looks up a global React (see payment-link-ui.test.ts).
Object.assign(globalThis, { React });
const letter = { playerName: "Test Player", package: "one_window", windows: "Winter 2027", offerExpiresOn: "2026-11-30", reference: "FXP-7K2Q9M", btPriceMinor: 250000, standardPriceMinor: 263000, savingMinor: 13000,
  splitFirstMinor: 125000, splitSecondMinor: 125000, splitDueDate: null, firstFundsOn: null };
const texts = () => [
  ...letterLines({ ...letter, paymentOption: "full" }), ...letterLines({ ...letter, paymentOption: "split" }),
  ...[false, true].flatMap(copy => { const mail = letterMail({ ...letter, paymentOption: "split", to: "p@example.test", copy, baseUrl: "https://portal.test" }); return [mail.subject, mail.text, mail.html]; }),
  ...[false, true].flatMap(copy => { const mail = youreInMail({ to: "p@example.test", playerName: "Test", copy, baseUrl: "https://portal.test", packAttached: !copy }); return [mail.subject, mail.text, mail.html]; }),
  ...[false, true].flatMap(parent => { const mail = welcomePackMail({ to: "p@example.test", playerName: "Test", parent, baseUrl: "https://portal.test" }); return [mail.subject, mail.text, mail.html]; }),
  ...(() => { const mail = proofRejectedMail({ to: "p@example.test", playerName: "Test", reason: "Amount not found", baseUrl: "https://portal.test" }); return [mail.subject, mail.text]; })(),
  ...(["proof", "split"] as const).map(kind => reviewerAlertMail({ to: "a@example.test", kind, playerName: "Test", reviewUrl: "https://portal.test/approvals/x" }).text),
  ...Object.entries(PLAYER_STATUS_TEXT).filter(([status]) => !status.startsWith("card_")).map(([, text]) => text), ...TERMS_OF_SERVICE.filter(section => section.body !== PAYMENT_CLAUSE).flatMap(section => [section.title, section.body]), SETUP_INVITE_INTRO,
  sentTickLabel("€2,500.00", "FXP-7K2Q9M"), TROUBLE_LABEL, WISE_OR_REVOLUT,
];

test("AC6: no new text says extra or 5% more, and none mentions card outside the allowed places", () => {
  for (const text of texts()) assert.deepEqual(wordingProblems(text), [], text.slice(0, 120));
  assert.deepEqual(wordingProblems(PAYMENT_CLAUSE, true), [], "the payment clause may name card");
  assert.deepEqual(wordingProblems(CLOSER_CARD_LINE, true), [], "the closer line may name card");
  assert.deepEqual(wordingProblems("Card costs 5% more"), ["says 5% more", "mentions card"]);
  assert.deepEqual(wordingProblems("an extra fee"), ["says extra"]);
});

test("AC6: the source of the new screens never says extra or 5% more", () => {
  for (const file of ["src/components/card-request-queue.tsx", "src/components/payment-wizard.tsx", "src/components/payment-help.tsx", "src/server/payment-flow.ts", "src/components/payment-screen.tsx", "src/components/payment-forms.tsx", "src/components/payment-setup-section.tsx", "src/components/payment-plan-review.tsx", "src/lib/payment-flow-mail.ts", "src/lib/payment-plan.ts"]) {
    // Comments describe the rule and are not shown to anyone; the rule's own patterns are left out.
    const source = readFileSync(resolve(file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "").replace(/export function wordingProblems[\s\S]*?\n}\n/, "");
    assert.doesNotMatch(source, /["'`>][^"'`<]*\bextra\b/i, file);
    assert.doesNotMatch(source, /["'`>][^"'`<]*5\s*%\s*more/i, file);
  }
});

const screen = (patch: Partial<PaymentScreen> = {}): PaymentScreen => ({
  status: "awaiting_payment", statusLabel: "Awaiting payment", playerText: "Complete your payment", expiresOn: "2026-11-30", expiresText: "November 30, 2026", expired: false,
  packageLabel: "One Window", windows: "Winter 2027", price: "€2,500.00", standardPrice: "€2,630.00", saving: "€130.00", priceLine: "", split: { first: "€1,250.00", secondText: "€1,250.00 due 28 days after we receive your first payment" },
  banks: [{ currency: "EUR", primary: true, amounts: ["€1,250.00", "€1,250.00"], details: { accountName: "FXP", bankName: "Bank", accountNumber: "DE00", routing: "", address: "" } },
    { currency: "GBP", primary: false, amounts: ["£1,063.00", "£1,063.00"], details: { accountName: "FXP", bankName: "UK Bank", accountNumber: "12345678", routing: "", address: "" } }],
  reference: "FXP-7K2Q9M", canUpload: true, amountStillDue: null, sent: { amount: "€2,500.00", onText: "November 18, 2026" }, rejection: null,
  card: { split: true, invoiceUrl: null, declined: null, returned: false, price: "€2,630.00", reasonLabel: "", requestedText: null }, termsPath: "/terms", second: null, ...patch,
});
const visibleText = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");

test("AC5 (owner, 23 Nov: the stepper as the step card's flush head, then the title inside the step card, then the expiry below it): the default payment screen shows the expiry, the agreed price with no saving line (issue #174), the split with the 28-day text, the bank details, the reference, the upload and the small button, and no card mention", () => {
  const markup = renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen(), playerName: "Test" })), text = visibleText(markup);
  assert.ok(text.includes("Offer open until November 30, 2026"), "the expiry shows");
  // Issue #368: the wizard has no stepper of its own; its steps are the Payment step's parts in the journey tracker (the player frame).
  // Screen 02: the back tile and the SECURE YOUR SPOT eyebrow, then the title, at the head of the step card.
  assert.match(markup, /class="pay-wizard__card"><header class="ds-back-header[^"]*"><a class="ds-back-header__back" href="\/player\/home" aria-label="Back">[^]*?<p class="ds-back-header__eyebrow">Secure your spot<\/p><\/header><h1 class="pay-wizard__heading ds-display">Complete your payment<\/h1>/, "the title heads the step card, under the back header");
  assert.ok(text.includes("Secure your spot"), "the eyebrow");
  assert.ok(!/Payment steps|ds-progress-disclosure|progress-step/.test(markup), "no stepper in the card");
  assert.ok(!markup.includes("pay-wizard__steps-card") && !/Step \d of \d/.test(text), "no separate step bar or Step N of M line");
  assert.ok(markup.indexOf("Offer open until November 30, 2026") > markup.indexOf('class="pay-wizard__nav"'), "the expiry is below the step card");
  assert.equal((markup.match(/<h1\b/g) ?? []).length, 1, "one page title");
  assert.ok(!text.includes("You save") && !text.includes("standard price"), "issue #174: no standard price or saving line");
  for (const part of ["€2,500.00", "€1,250.00 due 28 days after we receive your first payment", "FXP-7K2Q9M", "DE00", "Pay and upload proof"]) assert.ok(text.includes(part), part);
  assert.deepEqual(wordingProblems(text), [], "no card option for the player anywhere on the screen");
  assert.match(markup, /class="ds-price"/); assert.match(markup, /class="ds-bank ds-bank--card"/);
});

test("issue #180: the offer currency's details, amount and reference with copy buttons; the switch, Having trouble paying? and the required tick with the Terms link; issue #428: no Revolut card", () => {
  const markup = renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen(), playerName: "Test" })), text = visibleText(markup);
  // The offer currency only: its account number and amount, not the other currency's (the switch shows those, from the page, without a request).
  assert.ok(text.includes("DE00") && !text.includes("12345678"), "only the offer currency's details");
  for (const label of ["Copy Payment reference", "Copy amount", "Copy IBAN or account number"]) assert.ok(markup.includes(`aria-label="${label}"`), label);
  for (const part of ["Pay in another currency", TROUBLE_LABEL]) assert.ok(text.includes(part), part);
  // Issue #428: the Revolut card ("Have Revolut? Pay instantly.", the tag, "Open Revolut") is gone; no Revolut link of any kind.
  for (const part of ["Have Revolut", "Pay instantly", "Open Revolut", "Revolut tag", "@futxperform", "Revolut"]) assert.ok(!text.includes(part), part);
  assert.ok(!markup.includes('id="pay-revolut"') && !markup.includes("pay-help--revolut")); assert.doesNotMatch(markup, /revolut:\/\/|revolut\.com|revolut\.me|checkout/i, "no Revolut link or checkout");
  assert.ok(text.includes("I sent €1,250.00 with reference FXP-7K2Q9M and agree to the Terms of Service"), "the tick, verbatim, with the amount in the offer currency");
  assert.match(markup, /<a href="\/terms" target="_blank" rel="noopener noreferrer">Terms of Service<\/a>/, "the Terms as a link");
  assert.doesNotMatch(markup, /wa\.me|whatsapp/i, "issue #364: no WhatsApp on the payment screen");
  assert.deepEqual(wordingProblems(text), []);
  // One currency only: no switch.
  assert.ok(!visibleText(renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen({ banks: screen().banks.slice(0, 1) }), playerName: "Test" }))).includes("Pay in another currency"));
});

test("AC8: Proof uploaded reads 'Payment sent, we're verifying' and opens the steps; an expired offer shows Offer expired and no upload", () => {
  const verifying = visibleText(renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen({ status: "proof_uploaded", playerText: "Payment sent, we're verifying", canUpload: false }), playerName: "Test" })));
  assert.ok(verifying.includes("Payment sent, we're verifying")); assert.ok(verifying.includes("Continue"), "Continue opens the next step"); assert.ok(!verifying.includes("Upload proof of payment"));
  const expired = visibleText(renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen({ expired: true, canUpload: false }), playerName: "Test" })));
  assert.ok(expired.includes("Offer expired")); assert.ok(!expired.includes("Upload proof of payment")); assert.deepEqual(wordingProblems(expired), []);
});

test("AC3 / AC6: the Acceptance Letter PDF is a PDF with the approved copy, the euro sign encoded in WinAnsi", () => {
  const bytes = acceptanceLetterPdf({ ...letter, paymentOption: "full" }), text = new TextDecoder("latin1").decode(bytes);
  assert.ok(text.startsWith("%PDF-1.4")); assert.ok(text.trimEnd().endsWith("%%EOF"));
  assert.ok(text.includes("Your price: \\2002,500.00 by bank transfer."), "€ is byte 0x80 (octal 200)");
  assert.ok(!text.includes("You save") && !text.includes("standard price"), "issue #174: no saving line in the letter");
  assert.ok(!/card/i.test(text));
});

/* ---------- Issue #596 (R3.1 spec 4.5): the method is "Payment is by bank transfer." ---------- */

test("the letter (email and PDF), the payment screen and the emails state the method as \"Payment is by bank transfer.\", with no \"only\" and no card", () => {
  const letters = [
    ...[false, true].flatMap(copy => [letterMail({ ...letter, paymentOption: "full", to: "p@example.test", copy, baseUrl: "https://portal.test", setPasswordUrl: copy ? undefined : "https://portal.test/accept" })]),
    letterMail({ ...letter, paymentOption: "full", to: "p@example.test", copy: false, parent: true, baseUrl: "https://portal.test", setPasswordUrl: "https://portal.test/accept" }),
    letterMail({ ...letter, paymentOption: "split", to: "p@example.test", copy: false, baseUrl: "https://portal.test" }),
  ];
  for (const mail of letters) assert.ok(mail.text.includes(PAYMENT_METHOD_LINE), `${mail.subject}: the letter email states the method`);
  assert.ok(letterLines({ ...letter, paymentOption: "full" }).includes(PAYMENT_METHOD_LINE), "the letter PDF (fallback) states the method");
  assert.ok(visibleText(renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen(), playerName: "Test" }))).includes(PAYMENT_METHOD_LINE), "the payment screen states the method");
  const welcomePdf = readFileSync(resolve("../welcome-pdf/src/render-letter.ts"), "utf8");
  assert.ok(welcomePdf.includes(`"${PAYMENT_METHOD_LINE} Upload your proof of payment`), "the letter PDF the welcome-pdf service renders states the method");
  const playerCopy = [
    // The terms text (`TERMS_OF_SERVICE`) is left out: JAY updates it himself (spec section 10).
    ...texts(), ...letters.flatMap(mail => [mail.text, mail.html]), PAYMENT_METHOD_LINE,
    visibleText(renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen(), playerName: "Test" }))),
  ];
  for (const text of playerCopy) {
    assert.doesNotMatch(text, /bank transfer only|only (?:by |via )?(?:a )?bank transfer|transfer only/i, `no "only" in: ${text.slice(0, 100)}`);
    assert.deepEqual(wordingProblems(text), [], text.slice(0, 100));
  }
  assert.doesNotMatch(readFileSync(resolve("src/lib/payment-plan.ts"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, ""), /105 \+ 50|cardLinkPriceMinor|card_price_minor/, "no card fee logic is left");
});

/* ---------- Plan 2: the card screens ---------- */

/** Texts on the card request screens and the card mails: they may name card (PDF exception), never "extra" or "5% more". */
const cardTexts = () => [
  ...CARD_REASONS.map(reason => reason.label),
  ...(() => { const mail = cardLinkMail({ to: "p@example.test", playerName: "Test", price: "€2,500.00", invoiceUrl: "https://shop.test/i", baseUrl: "https://portal.test", requested: false, covers: "program" }); return [mail.subject, mail.text, mail.html]; })(),
  ...CARD_DECLINE_REASONS.flatMap(reason => { const mail = cardDeclinedMail({ to: "p@example.test", playerName: "Test", reason: reason.value, baseUrl: "https://portal.test" }); return [mail.subject, mail.text, mail.html, reason.label]; }),
  ...(() => { const mail = cardReturnedMail({ to: "p@example.test", playerName: "Test", baseUrl: "https://portal.test" }); return [mail.subject, mail.text, mail.html]; })(),
  reviewerAlertMail({ to: "a@example.test", kind: "card", playerName: "Test", reviewUrl: "https://portal.test/approvals/x", reason: "Transfer fees are too high" }).text,
];

test("wording rule on the card screens: card allowed, never extra or 5% more; the card states never show the bank upload", () => {
  for (const text of cardTexts()) assert.deepEqual(wordingProblems(text, true), [], text.slice(0, 120));
  const requested = visibleText(renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen({ status: "card_requested", playerText: "Card requested", canUpload: false }), playerName: "Test" })));
  assert.ok(requested.includes("Card requested")); assert.ok(!requested.includes("Upload proof of payment")); assert.ok(!requested.includes("FXP-7K2Q9M"), "no bank details");
  assert.deepEqual(wordingProblems(requested, true), []);
  // A staff-issued card link (issue #180): the player keeps the "Pay by card" link and sees the card price, never how it was worked out.
  const linked = renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen({ status: "card_link_sent", playerText: "Card link sent", canUpload: false, card: { ...screen().card, split: false, invoiceUrl: "https://shop.test/i", price: "€2,500.00" } }), playerName: "Test" }));
  assert.match(linked, /href="https:\/\/shop.test\/i"/); assert.ok(!visibleText(linked).includes("Upload proof of payment")); assert.ok(visibleText(linked).includes("€2,500.00, paid in full"));
  assert.deepEqual(wordingProblems(visibleText(linked), true), []); assert.doesNotMatch(visibleText(linked), /5\s*%/);
  // Back in Awaiting payment after a decline: the default screen again. Issue #361: the reason is the written sentence of the reason picked, which may name card (it answers
  // the player's card request), never extra or 5% more.
  for (const reason of CARD_DECLINE_REASONS) {
    const declined = visibleText(renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen({ card: { ...screen().card, declined: reason.sentence } }), playerName: "Test" })));
    assert.ok(declined.includes(reason.sentence)); assert.deepEqual(wordingProblems(declined, true), []);
  }
});

test("phase 3: payer reminders never name card, extra or 5% more; staff flags never say extra or 5% more", async () => {
  const { payerReminderMail, secondPaymentOverdueMail, staffFlagMail } = await import("../src/lib/payment-flow-mail");
  for (const kind of ["1d", "3d", "expiry", "second_7d", "second_1d", "second_2d", "second_due"] as const) for (const payer of [true, false]) {
    const mail = payerReminderMail({ to: "p@example.test", kind, playerName: "Pia", payer, amount: "€1,250.00", date: "2026-11-30", baseUrl: "https://portal.test", reference: "FXP-7K2Q9M" });
    assert.deepEqual(wordingProblems(`${mail.subject}\n${mail.text}`), [], `${kind} ${payer}`);
    assert.ok(!/FXP-/.test(mail.subject), "no reference in a subject");
  }
  // Issue #599: email 8.2 (the day-4 staff flag is replaced by the admin flag `second_payment_overdue`).
  for (const payer of [true, false]) {
    const mail = secondPaymentOverdueMail({ to: "p@example.test", playerName: "Pia", payer, amount: "€1,250.00", dueOn: "2026-11-30", baseUrl: "https://portal.test", reference: "FXP-7K2Q9M" });
    assert.deepEqual(wordingProblems(`${mail.subject}\n${mail.text}`), [], `second payment overdue ${payer}`);
    assert.ok(!/FXP-/.test(mail.subject), "no reference in a subject");
  }
  for (const kind of ["check", "funds", "card", "closer", "expired_invoice"] as const) {
    const mail = staffFlagMail({ to: "a@example.test", kind, playerName: "Pia", reviewUrl: "https://portal.test/approvals/x", seq: 2 });
    assert.deepEqual(wordingProblems(`${mail.subject}\n${mail.text}`, true), []);
  }
});

test("AC16: at Funds received the screen shows the second payment with its due date, the bank details and the upload, and no card button", () => {
  const second = { amount: "€1,250.00", dueText: "€1,250.00 due on November 22, 2026", banks: screen().banks, canUpload: true, uploaded: false, recorded: false, rejection: null, title: "Second payment" };
  const text = visibleText(renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen({ status: "funds_received", playerText: "You're in", canUpload: false, second }), playerName: "Test" })));
  for (const part of ["You're in", "Second payment", "€1,250.00 due on November 22, 2026", "FXP-7K2Q9M", "Upload proof of payment"]) assert.ok(text.includes(part), part);
  assert.deepEqual(wordingProblems(text), []);
  const checking = visibleText(renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen({ status: "funds_received", playerText: "You're in", canUpload: false, second: { ...second, canUpload: false, uploaded: true } }), playerName: "Test" })));
  assert.ok(checking.includes("Second payment sent, we're verifying")); assert.ok(!checking.includes("Upload proof of payment"));
});

test("issue #300: the split \"You're in\" with the second payment has exactly one primary button, Continue; the second payment's upload is outlined", () => {
  const second = { amount: "€1,250.00", dueText: "€1,250.00 due on November 22, 2026", banks: screen().banks, canUpload: true, uploaded: false, recorded: false, rejection: null, title: "Second payment" };
  const paid = screen({ status: "funds_received", playerText: "You're in", canUpload: false, second });
  const primaries = (html: string) => [...html.matchAll(/<(?:a|button)\b[^>]*class="[^"]*\bbtn-primary\b[^"]*"[^>]*>([\s\S]*?)<\/(?:a|button)>/g)].map(match => visibleText(match[1]!).trim());
  const page = renderToStaticMarkup(createElement(PaymentScreenView, { screen: paid, playerName: "Test" }));
  assert.deepEqual(primaries(page), ["Continue"], "only Continue is primary");
  assert.match(page, /<button(?=[^>]*type="submit")(?=[^>]*class="[^"]*\bbtn-secondary\b)[^>]*>Upload proof of payment<\/button>/, "same action and words, outlined");
  // Inside the portal (step 1) the pinned wizard Continue is the one primary, so the view itself adds none.
  assert.deepEqual(primaries(renderToStaticMarkup(createElement(PaymentScreenView, { screen: paid, playerName: "Test", embedded: true }))), []);
  // "Pay the rest" (a short first payment) keeps its upload as the primary action.
  const rest = renderToStaticMarkup(createElement(PaymentScreenView, { screen: screen({ status: "proof_uploaded", canUpload: true, amountStillDue: "€100.00" }), playerName: "Test" }));
  assert.match(rest, /<button(?=[^>]*type="submit")(?=[^>]*class="[^"]*\bbtn-primary\b)[^>]*>Upload proof of payment<\/button>/);
});

test("issue #307: no You're in email carries a Welcome Pack link; the payer copy never mentions the pack; the player's says it is attached only when it is", () => {
  const base = { to: "p@example.test", playerName: "Test Player", baseUrl: "https://portal.test" };
  for (const mail of [youreInMail({ ...base, copy: false, packAttached: true }), youreInMail({ ...base, copy: true }), youreInMail({ ...base, copy: false, parent: true, packAttached: true })])
    assert.doesNotMatch(mail.text + mail.html, /\/welcome\/|Welcome Pack \(PDF\)/);
  assert.doesNotMatch(youreInMail({ ...base, copy: true }).text, /Welcome Pack/);
  assert.ok(youreInMail({ ...base, copy: false, packAttached: true }).text.includes("Your Welcome Pack is attached."));
  assert.ok(!youreInMail({ ...base, copy: false }).text.includes("Welcome Pack"));
  assert.equal(welcomePackMail({ ...base, parent: false }).subject, WELCOME_PACK_SUBJECT);
});
