import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PayForm } from "../src/components/pay-form";
import { PayView } from "../src/components/pay-view";
import { PaymentLinkButton } from "../src/components/payment-link-button";
import { ReceiptSlip } from "@fxp/design-system";
import { PAYMENT_LINK_INVALID, PAYMENT_LINK_SUBJECT, canManagePaymentLink, payProfile, payReceipt, canSendPaymentLink, linkBalanceMinor, paymentLinkBlock, paymentLinkMail, paymentLinkState, paymentLinkUsable, validatePaymentUrl } from "../src/lib/payment-link";
import type { PaymentLinkRow } from "../src/lib/payment-link";
import { PAYMENT_LINK_STATE_LABEL } from "../src/lib/payment-link";

/* Plan 0067, the pieces of the payment link that have no server: the player's form as markup, the button, and the pure rules. Clicking is covered by the Playwright specs. */
// tsx applies the portal's tsconfig (automatic JSX) only to files it includes, so the design-system sources it compiles from the workspace use the classic runtime and look up a global React.
Object.assign(globalThis, { React });
const html = (node: ReactNode) => renderToStaticMarkup(node as never);

test("the player's form has the Payment receipt dropzone, the privacy tick and a Send receipt button; a replacement says it replaces the receipt on file", () => {
  const markup = html(createElement(PayForm, { token: "a".repeat(64), replacing: false }));
  assert.match(markup, /<form[^>]*aria-label="Payment receipt"/);
  assert.match(markup, /Payment receipt/); assert.match(markup, /type="file"/);
  assert.match(markup, /accept="application\/pdf,image\/png,image\/jpeg,image\/webp"/, "the same types as the server's rules");
  assert.match(markup, /Up to 10 MB/);
  assert.match(markup, /Drag your receipt here, or choose a file/, "the receipt box keeps its own wording");
  assert.match(markup, /I agree to the privacy statement/); assert.match(markup, /type="checkbox"/);
  assert.match(markup, /<button [^>]*type="submit"[^>]*>Send receipt<\/button>/);
  assert.doesNotMatch(markup, /a{64}/, "the token is never rendered into the form");
  assert.doesNotMatch(markup, /already on file/);
  assert.match(html(createElement(PayForm, { token: "a".repeat(64), replacing: true })), /Receipt already on file<\/p><div class="fxp-alert__description">The file you send now replaces it\./);
});

test("the sender's button says Send payment link, or Resend payment link when one was already sent; both use Phosphor icons from the design system; it posts to Approvals or to the player page", () => {
  const send = html(createElement(PaymentLinkButton, { id: "s1", playerName: "Ana Player" }));
  assert.match(send, /<button[^>]*>.*Send payment link<\/button>/);
  assert.doesNotMatch(send, /Resend/);
  const resend = html(createElement(PaymentLinkButton, { id: "s1", playerName: "Ana Player", resend: true }));
  assert.match(resend, /Resend payment link<\/button>/);
  assert.match(resend, /<svg[^>]*aria-hidden="true"/, "the icon is the design system's Icon, decorative");
  assert.match(html(createElement(PaymentLinkButton, { id: "s1", playerName: "Ana Player", endpoint: "/api/approvals" })), /Send payment link<\/button>/, "the Approvals review page uses its own endpoint");
  assert.match(html(createElement(PaymentLinkButton, { id: "s1", playerName: "Ana Player", segment: true, onNotice: () => undefined })), /^<button type="button" class="ds-button-group__item"[^>]*>.*Send payment link<\/button>$/, "segment renders a ButtonGroup segment only (plan 0105)");
});

test("the payment URL: blank is none, only an https link without credentials is kept, and it is normalized", () => {
  assert.deepEqual(validatePaymentUrl(undefined), { ok: true, url: null });
  assert.deepEqual(validatePaymentUrl("   "), { ok: true, url: null });
  assert.deepEqual(validatePaymentUrl(" https://pay.example.test/a?b=1 "), { ok: true, url: "https://pay.example.test/a?b=1" });
  assert.deepEqual(validatePaymentUrl("HTTPS://Pay.Example.test"), { ok: true, url: "https://pay.example.test/" });
  for (const bad of ["http://pay.example.test", "javascript:alert(1)", "data:text/html,x", "//pay.example.test", "pay.example.test", "https://", "https://u:p@pay.example.test", "https://pay.example.test/a b", "https://pay.example.test/\u0000", 5, {}, `https://x.test/${"a".repeat(2001)}`]) {
    assert.equal(validatePaymentUrl(bad).ok, false, String(bad).slice(0, 40));
  }
});

test("who may manage a link: an admin, and the closer who submitted the player; and in which statuses", () => {
  assert.equal(canManagePaymentLink({ id: "a", role: "admin" }, "someone"), true);
  assert.equal(canManagePaymentLink({ id: "a", role: "admin" }, null), true);
  assert.equal(canManagePaymentLink({ id: "c", role: "closer" }, "c"), true);
  assert.equal(canManagePaymentLink({ id: "c", role: "closer" }, "other"), false);
  assert.equal(canManagePaymentLink({ id: "c", role: "closer" }, null), false);
  assert.equal(canManagePaymentLink({ id: "s", role: "staff" }, "s"), false, "staff never");
  assert.equal(canManagePaymentLink({ id: "p", role: "player" }, "p"), false);
  // No ledger price: today's status rule (plan 0095, Q3).
  const statuses = ["awaiting_payment", "pending_review", "changes_requested", "approved", "rejected", "x"];
  assert.deepEqual(statuses.map(status => canSendPaymentLink({ status, remainingMinor: null, replaced: false })), [true, true, true, false, false, false]);
});

test("plan 0095: a link can be sent while something is left to pay, in every status but On Hold, and never for a replaced registration", () => {
  const statuses = ["awaiting_payment", "pending_review", "changes_requested", "approved", "rejected", "x"];
  const rule = (remainingMinor: number | null, replaced = false) => statuses.map(status => canSendPaymentLink({ status, remainingMinor, replaced }));
  assert.deepEqual(rule(70000), [true, true, true, true, false, false], "balance above zero");
  assert.deepEqual(rule(1), [true, true, true, true, false, false], "one cent left still counts");
  assert.deepEqual(rule(0), [false, false, false, false, false, false], "fully paid, or a Provisional payment covers the rest");
  assert.deepEqual(rule(70000, true), [false, false, false, false, false, false], "replaced by a correction");
  assert.deepEqual(rule(null, true), [false, false, false, false, false, false]);
  assert.equal(paymentLinkBlock({ status: "approved", remainingMinor: 0, replaced: false }), "paid");
  assert.equal(paymentLinkBlock({ status: "rejected", remainingMinor: 500, replaced: false }), "status");
  assert.equal(paymentLinkBlock({ status: "approved", remainingMinor: null, replaced: false }), "status");
  assert.equal(paymentLinkBlock({ status: "approved", remainingMinor: 500, replaced: true }), "replaced");
  // The balance counts Provisional payments: a receipt waiting for review hides the button; reversing it brings it back.
  assert.equal(linkBalanceMinor({ priceMinor: 120000, unreportedMinor: 0 }), 0);
  assert.equal(linkBalanceMinor({ priceMinor: 120000, unreportedMinor: 70000 }), 70000);
  assert.equal(linkBalanceMinor({ priceMinor: 0, unreportedMinor: 0 }), null, "no ledger price");
});

test("a link's state: used, then revoked, then expired, then how it was sent", () => {
  const now = Date.parse("2026-10-29T12:00:00.000Z");
  const row: PaymentLinkRow = { sent_at: "2026-10-29T10:00:00.000Z", send_error: null, used_at: null, revoked_at: null, expires_at: "2026-10-30T10:00:00.000Z" };
  assert.equal(paymentLinkState(row, now), "sent");
  assert.equal(paymentLinkState({ ...row, sent_at: null, send_error: "not_sent_environment" }, now), "unsent");
  assert.equal(paymentLinkState({ ...row, sent_at: null, send_error: "send_failed" }, now), "send_failed");
  assert.equal(paymentLinkState({ ...row, used_at: "x", revoked_at: "y" }, now + 99 * 3_600_000), "used");
  assert.equal(paymentLinkState({ ...row, revoked_at: "y" }, now), "revoked");
  assert.equal(paymentLinkState(row, Date.parse(row.expires_at)), "expired", "expired the moment it reaches expires_at");
  assert.deepEqual(Object.keys(PAYMENT_LINK_STATE_LABEL).sort(), ["expired", "revoked", "send_failed", "sent", "unsent", "used"]);
  assert.deepEqual([paymentLinkUsable(row, now), paymentLinkUsable({ ...row, sent_at: null }, now), paymentLinkUsable({ ...row, revoked_at: "y" }, now), paymentLinkUsable({ ...row, used_at: "y" }, now), paymentLinkUsable(row, now + 24 * 3_600_000)], [true, true, false, false, false]);
  assert.equal(PAYMENT_LINK_INVALID, "This link is no longer valid. Ask the Fut x Perform team for a new one.");
});

test("the email carries no name (issue #337, design 09), the link and how long it works, and never a password", () => {
  const mail = paymentLinkMail({ to: "a@example.test", firstName: "<b>Ana</b>\r\nBcc: x@y.test", link: "https://p.example/pay/abc" });
  assert.equal(mail.subject, PAYMENT_LINK_SUBJECT, "the name never reaches the subject");
  assert.equal(mail.to, "a@example.test", "nor the recipient header");
  assert.ok(!(mail.text + mail.html).includes("Ana") && !mail.html.includes("<b>"), "no name, nothing renders as markup");
  assert.ok(mail.text.includes("https://p.example/pay/abc") && mail.html.includes('href="https://p.example/pay/abc"'));
  assert.match(mail.text, /works for 30 days/); assert.doesNotMatch(mail.text, /24 hours/); assert.match(mail.text, /We never ask for passwords/);
  assert.doesNotMatch(mail.text + mail.html, /password\s*:|your password is|temporary/i);
  assert.doesNotMatch(mail.text + mail.html, /program|price|amount|USD|EUR/i, "no amount or program in the email");
  assert.ok(!("attachments" in mail));
});

test("the payment link email (issue #337, design 09): the design wording in the text part, the same sentences on the Black Card, the gold button to the link", () => {
  const link = "https://p.example/pay/abc";
  const mail = paymentLinkMail({ to: "a@example.test", firstName: "Ana", link });
  assert.equal(mail.subject, "Your secure FUTXPERFORM payment page");
  assert.equal(mail.text, [
    "Your payment page is ready.",
    "Check the details, make the payment and upload the receipt on this secure page.",
    `Open your payment page: ${link}`,
    "This link works for 30 days and stops working once the receipt is uploaded. If it has expired, email onboarding@futxperform.com for a new one. We never ask for passwords or card details by email.",
    "The FUTXPERFORM Team", "Questions about the portal? onboarding@futxperform.com\nFUTXPERFORM LTD · Company No. HE 496549 · VAT CY60385486U\n20 Dimou Irodotou, Kato Platres, 4815 Limassol, Cyprus · Privacy Policy: https://futxperform.com/pages/privacy-policy",
  ].join("\n\n"));
  for (const sentence of mail.text.split("\n\n").slice(0, 4).filter(line => !line.includes(link))) assert.ok(mail.html.includes(sentence), sentence);
  assert.match(mail.html, /<a href="https:\/\/p\.example\/pay\/abc"[^>]*>Open your payment page<\/a>/);
  assert.ok(mail.html.includes('content="dark"') && mail.html.includes("https://p.example/email/futxperform-logo.png") && mail.html.includes(">Payment</div>"));
  assert.doesNotMatch(mail.html, /<script|<b>|<img(?![^>]*futxperform-logo\.png)/);
});

test("the payment link email (R3 5.3): the player, amount, reference and pay-before rows, and the link line with the held date and the player's city", () => {
  const mail = paymentLinkMail({ to: "a@example.test", firstName: "Ana", link: "https://p.example/pay/abc", playerName: "Ana Silva", amount: "€2,500.00", reference: "FXP-TRGYT4", life: { heldUntil: "30/11/2026", city: "Lisbon" } });
  assert.match(mail.text, /Check the details, make the payment and upload the receipt on this secure page\./);
  assert.match(mail.text, /This link works until 30\/11\/2026, 23:59 Ana's time \(Lisbon\) and stops working once the receipt is uploaded\. If it has expired, email onboarding@futxperform\.com for a new one\. We never ask for passwords or card details by email\./);
  for (const row of ["Player: Ana Silva", "Amount: €2,500.00", "Reference: FXP-TRGYT4", "Pay before: 30/11/2026"]) assert.ok(mail.text.includes(row), row);
  assert.ok(!mail.text.includes("Europe/Lisbon"), "the city, never the zone name");
  assert.doesNotMatch(mail.text, /24 hours/);
});

test("the pay page's receipt: the program lines and the money from the ledger, closing on the remaining balance, with figures marked; with no ledger price no total (plan 0079)", () => {
  const answers = { currency: "USD", totalPrice: "1200", amountPaid: "999", program: "VSL", paymentPlan: "full", whatsappNational: "2025550143", paymentNotes: "internal", firstName: "Ana", lastName: "Player 2", playerEmail: "ana2@example.test" };
  const receipt = payReceipt(answers, { currency: "USD", priceMinor: 150000, paidMinor: 50000, remainingMinor: 100000 });
  assert.deepEqual(receipt.details.map(line => line.label), ["Program", "Payment plan", "Total program price", "Amount paid so far"]);
  assert.deepEqual(receipt.details.slice(-2).map(line => line.value), ["$1,500.00", "$500.00"], "from the ledger, not the answers");
  assert.deepEqual(receipt.total, { label: "Remaining balance", value: "$1,000.00" });
  const markup = html(createElement(ReceiptSlip, { title: receipt.title, details: receipt.details, total: receipt.total }));
  assert.match(markup, /scope="row">Program<\/th><td role="cell">VSL/);
  assert.match(markup, /scope="row">Amount paid so far<\/th><td class="fxp-figure" role="cell">\$500\.00/);
  assert.match(markup, /scope="row">Remaining balance<\/th><td role="cell" colSpan="1"[^>]*><strong>\$1,000\.00<\/strong>/i);
  assert.doesNotMatch(markup, /internal/, "no internal note");
  for (const figures of [null, undefined]) {
    const typed = payReceipt(answers, figures);
    assert.equal(typed.total, undefined);
    assert.deepEqual(typed.details.slice(-2).map(line => line.value), ["$1,200.00", "$999.00"], "no price in the ledger: as typed");
  }
  assert.deepEqual(payReceipt({ program: "VSL", paymentPlan: "full" }).details.map(line => line.label), ["Program", "Payment plan"], "lines with nothing to show are left out");
});

test("the pay page's profile holds the player's name, email and WhatsApp number and nothing else (plan 0080)", () => {
  const profile = payProfile({ firstName: "Ana", lastName: "Player 2", playerEmail: "ana2@example.test", whatsappNational: "2025550143", paymentNotes: "internal note", paymentChannel: "Bank", totalPrice: "1200", program: "VSL", parentName: "Pat", guardianEmail: "pat@example.test" } as never);
  assert.deepEqual(Object.keys(profile).sort(), ["email", "name", "whatsapp"]);
  assert.equal(profile.name, "Ana Player 2");
  assert.equal(profile.email, "ana2@example.test");
  assert.match(profile.whatsapp, /2025550143/);
  assert.doesNotMatch(JSON.stringify(profile), /internal|Bank|1200|VSL|Pat|pat@/);
  assert.deepEqual(payProfile({}), { name: "", email: "", whatsapp: "" }, "nothing stored: empty values, so the band leaves them out");
});

/* Plan 0088: the header band is back on the pay page, and the page is one card. */
const payAnswers = { firstName: "Ana", lastName: "Player 2", playerEmail: "ana2@example.test", whatsappNational: "2025550143", program: "Single Window", paymentPlan: "full", currency: "USD", totalPrice: "1200", amountPaid: "500",
  paymentNotes: "internal note", paymentChannel: "Bank", parentName: "Pat Guardian", guardianEmail: "pat@example.test", respondentRole: "guardian" };
const payView = (patch: Partial<Parameters<typeof PayView>[0]["view"]> = {}) => html(createElement(PayView, { token: "a".repeat(64), view: {
  profile: payProfile(payAnswers as never), receipt: payReceipt(payAnswers as never, { currency: "USD", priceMinor: 120000, paidMinor: 50000, remainingMinor: 70000 }), firstName: "Ana", paymentUrl: "https://pay.example.test/x", expiresAt: "2026-11-12T00:00:00.000Z", replacing: false, ...patch,
} }));

test("the pay page's header: initials, the name as an h2 under the page's one h1, the email and WhatsApp number, and no badge or button (plan 0088)", () => {
  const markup = payView();
  assert.match(markup, /^<div class="admin-grid"><h1 class="sr-only">Hi Ana<\/h1><header class="ds-detail-header"/);
  assert.equal(markup.match(/<h1/g)?.length, 1);
  const band = markup.slice(markup.indexOf("<header"), markup.indexOf("</header>"));
  assert.match(band, /role="img" aria-label="Ana Player 2">AP<\/span>/, "initials from the name the page already shows");
  assert.match(band, /<h2 [^>]*class="ds-detail-header__title">Ana Player 2<\/h2>/);
  assert.match(band, /Email: <\/span><span class="ds-detail-header__value">ana2@example\.test/); assert.match(band, /WhatsApp: /); assert.match(band, /2025550143/);
  assert.doesNotMatch(band, /<button|ds-detail-header__actions|ds-detail-header__badges|fxp-status|Pathway|Single Window/);
  assert.equal(band.split('class="ds-detail-header__meta"').length - 1, 1, "one line: the contact");
  const bare = payView({ profile: { name: "", email: "", whatsapp: "" }, firstName: "" });
  assert.match(bare, /<h1 class="sr-only">Your payment page<\/h1>/); assert.match(bare, /class="ds-detail-header__title">Player<\/h2>/);
  assert.doesNotMatch(bare, /ds-detail-header__meta/, "no empty line");
});

test("the pay page shows nothing from the answers but the name, email and WhatsApp number outside the receipt: no program, pathway, note, method, guardian or closer (plan 0088, decision 3)", () => {
  const markup = payView(), slip = markup.slice(markup.indexOf('class="form-card receipt-slip"'), markup.indexOf("</table>"));
  assert.match(slip, /scope="row">Program<\/th><td role="cell">Single Window/, "the program is a receipt line");
  const outside = markup.replace(slip, "");
  assert.doesNotMatch(outside, /Single Window|Pathway|VSL|internal note|Bank|Pat Guardian|pat@example\.test|Closer|USD|FXP-/);
  assert.doesNotMatch(markup, /internal note|Bank|Pat Guardian|pat@example\.test/, "nor inside the receipt");
  assert.doesNotMatch(markup, /a{64}/, "the token is never rendered");
});

test("the pay page is one card: the receipt, a dotted line, Pay now, a dotted line, the upload form with no card of its own (plan 0088, decision 9)", () => {
  const markup = payView(), body = markup.slice(markup.indexOf("</header>"));
  assert.equal(body.match(/class="form-card pay-card"/g)?.length, 1);
  assert.equal(body.match(/form-card/g)?.length, 2, "the one card and the receipt, which is flat inside a card");
  assert.doesNotMatch(body, /detail-columns/);
  const order = ['class="form-card receipt-slip"', "ds-divider ds-divider--solid", "Pay now", "ds-divider ds-divider--solid", '<form class="pay-form"'];
  let at = 0;
  for (const part of order) { const next = body.indexOf(part, at); assert.ok(next >= 0, part); at = next + part.length; }
  assert.equal(body.match(/<hr class="ds-divider ds-divider--solid"\/>/g)?.length, 2);
  assert.match(body, /<form class="pay-form"[^>]*aria-label="Payment receipt"><h2 class="section-title">Upload your payment receipt<\/h2>/);
  const noPay = payView({ paymentUrl: null });
  assert.doesNotMatch(noPay, /Pay now/); assert.equal(noPay.match(/<hr /g)?.length, 1, "no Pay now, one line");
  const formOnly = payView({ paymentUrl: null, receipt: { title: "Program and payment", details: [] } });
  assert.doesNotMatch(formOnly, /<hr |receipt-slip/, "no receipt lines, no line: the form alone");
  assert.match(html(createElement(PayForm, { token: "a".repeat(64), replacing: false })), /<form class="form-card"/, "without bare the form keeps its card");
});
