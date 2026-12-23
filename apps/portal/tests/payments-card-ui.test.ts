import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EditPriceDialog, PaymentsCard } from "../src/components/payments-card";
import { PlanPaymentsCard } from "../src/components/closer-player-view";
import { paymentsDetail } from "../src/lib/payments";
import type { LedgerLine, PaymentsDetail } from "../src/lib/payments";

/*
 * Plan 0049, the Payments card as markup (no browser here): the admin-only Edit price button in both variants, the "Price corrected" history row and the dialog.
 * Clicking is covered by the Playwright specs (read only) and by a look in a browser.
 */
// tsx applies the portal's tsconfig (automatic JSX) only to files it includes, so the design-system sources it compiles from the workspace use the classic runtime and look up a global React.
Object.assign(globalThis, { React });
const html = (node: ReactNode) => renderToStaticMarkup(node as never);
const AT = "2026-10-20T10:00:00.000Z";
const line = (entryId: string, side: LedgerLine["side"], account: LedgerLine["account"], entryType: LedgerLine["entryType"], amountMinor: number, extra: Partial<LedgerLine> = {}): LedgerLine => ({
  entryId, side, account, amountMinor, currency: "USD", entryType, relatedEntryId: null, paidOn: null, note: null, actorUserId: "u1", createdAt: AT, entryKey: null, ...extra,
});
const pair = (entryId: string, entryType: LedgerLine["entryType"], debit: LedgerLine["account"], credit: LedgerLine["account"], amount: number, extra: Partial<LedgerLine> = {}) =>
  [line(entryId, "debit", debit, entryType, amount, extra), line(entryId, "credit", credit, entryType, amount, extra)];
const opening = [...pair("p1", "price", "receivable", "sales", 120000), ...pair("r1", "payment_reported", "unverified_receipts", "receivable", 50000, { paidOn: "2026-10-19" })];
const edited = [...opening, ...pair("x1", "reversal", "sales", "receivable", 120000, { relatedEntryId: "p1", note: "The program was upgraded", createdAt: "2026-10-21T08:00:00.000Z" }),
  ...pair("p2", "price", "receivable", "sales", 150000, { entryKey: "price-edit:x1", createdAt: "2026-10-21T08:00:00.000Z" })];
const detail = (over: Partial<Parameters<typeof paymentsDetail>[0]> = {}): PaymentsDetail => paymentsDetail({
  lines: opening, installments: [], plan: "full", submissionStatus: "pending_review", replaced: false, own: false, admin: true, today: "2026-10-27", names: { u1: "Ada Admin" }, ...over,
});
const card = (initial: PaymentsDetail, variant: "full" | "review" | "view" = "full") => html(createElement(PaymentsCard, { id: "s1", variant, initial }));
const dialog = (patch: Partial<Parameters<typeof EditPriceDialog>[0]> = {}) => html(createElement(EditPriceDialog, { detail: detail(), busy: false, error: "", onClose: () => undefined, onSave: () => undefined, ...patch }));

test("Edit price is offered to an admin in both variants while the application is pending or has changes requested, and to nobody else", () => {
  for (const variant of ["full", "review"] as const) {
    assert.match(card(detail(), variant), /<button[^>]*>[\s\S]*?Edit price<\/button>/, `${variant}: the admin sees the button`);
    assert.match(card(detail({ submissionStatus: "changes_requested" }), variant), /Edit price/);
    for (const hidden of [detail({ admin: false, own: true }), detail({ submissionStatus: "approved" }), detail({ submissionStatus: "rejected" }), detail({ replaced: true }), detail({ lines: [] })]) {
      assert.doesNotMatch(card(hidden, variant), /Edit price/, `${variant}: no button`);
    }
  }
  assert.match(card(detail()), /Add payment/, "the other actions are unchanged in the full variant");
  assert.doesNotMatch(card(detail(), "review"), /Add payment|Propose schedule/, "and the review variant still has none of them");
  assert.doesNotMatch(card(detail()), /Edit price<\/h|Save price/, "the dialog is not open until the button is pressed");
});

test("the history shows a price edit as one Price corrected row with the old and new price, the admin, the time and the reason; the closer sees the same", () => {
  for (const admin of [true, false]) {
    const markup = card(detail({ lines: edited, admin, own: !admin }));
    assert.match(markup, /Price corrected/);
    assert.match(markup, /\$1,200\.00 to \$1,500\.00/);
    assert.match(markup, /The program was upgraded/);
    assert.match(markup, /Ada Admin/);
    assert.match(markup, /October 21, 2026/);
    assert.doesNotMatch(markup, />Reversal</, "the pair is not shown as a bare Reversal");
    assert.match(markup, /Total price<\/dt>\s*<dd[^>]*>\$1,500\.00/, "the summary has the new price");
  }
  const plain = card(detail({ lines: [...opening, ...pair("x9", "reversal", "sales", "receivable", 120000, { relatedEntryId: "p1", note: "Application corrected and resubmitted." })] }));
  assert.match(plain, />Reversal</); assert.doesNotMatch(plain, /Price corrected/);
});

test("the Edit price dialog shows the current price, asks for a new price and a required reason in the bare textarea, and has Cancel and Save price", () => {
  const markup = dialog();
  assert.match(markup, /Edit price/);
  assert.match(markup, /\$1,200\.00/);
  assert.match(markup, /Current total program price\. \$500\.00 is reported as paid\./);
  assert.match(markup, /<label[^>]*>New price \*<\/label>/);
  assert.match(markup, /In USD, at least \$500\.00\./);
  assert.match(markup, /<label[^>]*>Reason \*<\/label>/);
  assert.match(markup, /class="textarea-bare"/, "the reason uses the bare textarea of plan 0047");
  assert.match(markup, /<textarea[^>]*required=""/);
  assert.match(markup, /0\/1000/);
  assert.match(markup, />Save price<\/button>/);
  assert.match(markup, />Cancel<\/button>/);
  assert.match(markup, /What the closer entered is not changed/);
  assert.doesNotMatch(dialog({ detail: detail({ lines: [...opening.filter(row => row.entryType === "price")] }) }), /reported as paid/, "with nothing reported there is no floor to mention");
  assert.match(dialog({ error: "The price or the payments changed while you were working. Reload and try again." }), /role="alert"[\s\S]*changed while you were working/, "a refusal shows in the dialog");
  assert.match(dialog({ busy: true }), /<button[^>]*disabled=""[^>]*>Cancel<\/button>/);
});

test("a closer opening their own submission in Approvals sees the figures and history, with no Verify, Edit price, Add payment or Reverse, and a note that fits them (plan 0053)", () => {
  const mine = card(detail({ admin: false, own: true }), "review");
  assert.match(mine, /A Provisional payment stays provisional until an admin verifies it/);
  assert.doesNotMatch(mine, /Verify each one|>Verify<|Edit price|Add payment|Propose schedule|Reverse|Remove/, "the Verify, Edit price and write buttons are absent");
  assert.match(mine, /Payment history/);
  assert.match(mine, /\$500\.00/, "the reported payment is listed");
  assert.match(card(detail(), "review"), /Verify each Provisional payment against the actual payment/, "the admin keeps the original note");
  assert.match(card(detail(), "review"), />[^<]*Verify<\/button>/, "and the Verify button");
});

/* Plan 0079: the review variant shows Payment history as a receipt. */
const UPLOAD = "Player paid by payment link, receipt uploaded";
// The receipt comes before the Summary and ends with its table (plan 0088: the review variant has a dotted line after it, the view variant does not).
const slipOf = (markup: string) => markup.slice(markup.indexOf('class="form-card receipt-slip"'), markup.indexOf("</table>"));
const reportedLines = pair("v1", "payment_verified", "bank", "unverified_receipts", 50000, { relatedEntryId: "r1", paidOn: "2026-10-19", createdAt: "2026-10-20T11:00:00.000Z" });
const reversalsOfVerified = [
  ...pair("x1", "reversal", "unverified_receipts", "bank", 50000, { relatedEntryId: "v1", note: "Bank returned it", createdAt: "2026-10-21T09:00:00.000Z" }),
  ...pair("x2", "reversal", "receivable", "unverified_receipts", 50000, { relatedEntryId: "r1", note: "Bank returned it", createdAt: "2026-10-21T09:00:00.000Z" }),
];

test("the receipt: a provisional payment has a plus sign as text, a Provisional badge and Verify for an admin; the heading stays Payment history and the rows are a real table", () => {
  const slip = slipOf(card(detail(), "review"));
  assert.match(slip, /<h3[^>]*>Payment history/);
  assert.match(slip, /receipt-slip__value--credit">\+ \$500\.00</);
  assert.match(slip, /Provisional/);
  assert.match(slip, />[^<]*Verify<\/button>/);
  assert.match(slip, /<table[^>]*role="table"/);
  assert.doesNotMatch(slip, /Entered by|Ada Admin/, "who entered it moves to the Activity history");
  assert.doesNotMatch(slipOf(card(detail({ admin: false, own: true }), "review")), />[^<]*Verify<\/button>/, "a closer has no Verify");
});

test("the receipt has no Reported or Verified rows; Remaining balance stays with its once-verified line while money is provisional", () => {
  const slip = slipOf(card(detail(), "review"));
  assert.doesNotMatch(slip, /scope="row">(Reported|Verified)</);
  assert.match(slip, /scope="row">Remaining balance<\/th>[\s\S]*<strong>\$1,200\.00<\/strong>[\s\S]*<span class="fxp-figure">\$700\.00<\/span> once reported payments are verified/);
  const settled = slipOf(card(detail({ lines: [...opening, ...reportedLines] }), "review"));
  assert.match(settled, /<strong>\$700\.00<\/strong>/);
  assert.doesNotMatch(settled, /once reported payments are verified/, "nothing provisional, no such line");
});

test("the review and view variants mark their figures; the full variant, the Edit price dialog on its own and the free text do not", () => {
  const scheduled = detail({ plan: "custom", installments: [{ seq: 1, dueDate: "2026-11-20", amountMinor: 70000, revision: 1, status: "approved" }] as never });
  const reviewed = card(scheduled, "review");
  assert.match(reviewed, /<dt>Total price<\/dt><dd class="fxp-figure">\$1,200\.00<\/dd>/);
  assert.match(reviewed, /Provisional <span class="fxp-figure">\$500\.00<\/span>[\s\S]*Next due: <span class="fxp-figure">\$700\.00<\/span> on <span class="fxp-figure">November 20, 2026<\/span>/, "review: the due line");
  assert.match(reviewed, /<td><span class="fxp-figure">November 20, 2026<\/span><\/td><td><span class="fxp-figure">\$700\.00<\/span><\/td>/, "review: the instalment schedule");
  for (const variant of ["view"] as const) {
    const markup = card(scheduled, variant);
    assert.match(markup, /<dt>Total price<\/dt><dd class="fxp-figure">\$1,200\.00<\/dd>/, variant);
    assert.match(markup, /<dt>Verified<\/dt><dd class="fxp-figure">\$0\.00<\/dd>/, variant);
    assert.match(markup, /<dt>Provisional<\/dt><dd><span class="fxp-figure">\$500\.00<\/span>/, variant);
    assert.match(markup, /<dt>Remaining balance<\/dt><dd><span class="fxp-figure">\$1,200\.00<\/span>/, variant);
    assert.match(markup, /<td><span class="fxp-figure">November 20, 2026<\/span><\/td><td><span class="fxp-figure">\$700\.00<\/span><\/td>/, `${variant}: the instalment schedule`);
    assert.match(markup, /<dt>Next payment due<\/dt><dd><span class="fxp-figure">\$700\.00<\/span> on <span class="fxp-figure">November 20, 2026<\/span>/, variant);
  }
  assert.doesNotMatch(card(scheduled, "full"), /fxp-figure/);
  assert.doesNotMatch(dialog(), /fxp-figure/);
});

test("plan 0079: the form's amount is Verified with no Verify; a link entry is the upload's line with a green plus and Verify, and no second upload line; a replacement upload stays a line with no amount", () => {
  const LINK_AT = "2026-10-22T09:00:00.000Z";
  const form = [...pair("p1", "price", "receivable", "sales", 120000), ...pair("r1", "payment_reported", "unverified_receipts", "receivable", 50000, { paidOn: "2026-10-19", entryKey: "open-paid:s1" }),
    ...pair("v1", "payment_verified", "bank", "unverified_receipts", 50000, { relatedEntryId: "r1", paidOn: "2026-10-19", entryKey: "open-verified:s1", actorUserId: "system:onboarding-form", note: "The amount paid on the form counts as verified." })];
  const onForm = slipOf(card(detail({ lines: form }), "review"));
  assert.match(onForm, /Amount paid on the form/); assert.match(onForm, /receipt-slip__value--credit">\+ \$500\.00</); assert.match(onForm, /Verified/);
  assert.doesNotMatch(onForm, /Provisional/); assert.doesNotMatch(onForm, />[^<]*Verify<\/button>/);
  assert.doesNotMatch(onForm, /counts as verified/, "the verification is no line of its own");

  const lines = [...form, ...pair("l1", "payment_reported", "unverified_receipts", "receivable", 70000, { paidOn: "2026-10-22", entryKey: "link-paid:k1", actorUserId: "system:payment-link", createdAt: LINK_AT })];
  const linked = detail({ lines, uploads: [{ at: LINK_AT }] });
  assert.deepEqual(linked.entries.at(-1), { ...linked.entries.at(-1), source: "link", enteredBy: "Player", canVerify: true, state: "provisional" });
  assert.deepEqual(linked.uploads, [{ at: LINK_AT, entered: true }]);
  const slip = slipOf(card(linked, "review"));
  assert.equal(slip.match(/Player paid by payment link, receipt uploaded/g)?.length, 1, "one line for one upload");
  assert.match(slip, /receipt-slip__value--credit">\+ \$700\.00</); assert.match(slip, /Provisional/); assert.match(slip, />[^<]*Verify<\/button>/);
  assert.match(slip, /<strong>\$700\.00<\/strong>/, "Remaining falls only when an admin verifies");

  const replaced = slipOf(card(detail({ lines, uploads: [{ at: LINK_AT }, { at: "2026-10-22T11:00:00.000Z" }] }), "review"));
  assert.equal(replaced.match(/Player paid by payment link, receipt uploaded/g)?.length, 2);
  assert.match(replaced, /Needs verification/);
  assert.doesNotMatch(slipOf(card(detail({ lines: form, uploads: [] }), "review")), /Needs verification/);
  assert.doesNotMatch(card(linked, "full"), /Amount paid on the form/, "the table keeps its own words");
  assert.match(card(linked, "full"), /Player<\/td>/, "the table's Entered by says Player");
});

test("verifying shows as the status of the payment line: no separate verification line and no Verify any more", () => {
  const slip = slipOf(card(detail({ lines: [...opening, ...reportedLines] }), "review"));
  assert.equal(slip.match(/receipt-slip__line[" ]/g)?.length, 1, "one line");
  assert.match(slip, /Verified/);
  assert.doesNotMatch(slip, /Verification|>[^<]*Verify<\/button>/);
});

test("a payment reversed after verification is one red minus line next to the struck-through payment, however many reversals were posted", () => {
  const slip = slipOf(card(detail({ lines: [...opening, ...reportedLines, ...reversalsOfVerified] }), "review"));
  assert.equal(slip.match(/receipt-slip__line[" ]/g)?.length, 2, "the payment and one reversal");
  assert.match(slip, /<s class="receipt-slip__value receipt-slip__value--void">\$500\.00<\/s>/);
  assert.match(slip, /Reversed/);
  assert.equal(slip.match(/receipt-slip__value--debit">\u2212 \$500\.00</g)?.length, 1);
  assert.match(slip, /Bank returned it/);
});

test("a price correction shows the old and new price with no sign, and a correction's reversal of the old price is not a line", () => {
  const slip = slipOf(card(detail({ lines: edited }), "review"));
  assert.match(slip, /Price correction/);
  assert.match(slip, /class="receipt-slip__value">\$1,200\.00 to \$1,500\.00</);
  assert.match(slip, /The program was upgraded/);
  const replaced = slipOf(card(detail({ lines: [...opening, ...pair("x9", "reversal", "sales", "receivable", 120000, { relatedEntryId: "p1", note: "Application corrected and resubmitted." })] }), "review"));
  assert.doesNotMatch(replaced, /Reversal|Application corrected/);
});

test("a receipt upload is a line with no amount that needs verification, in time order, and each upload has its own line", () => {
  const at = "2026-10-20T12:00:00.000Z", later = "2026-10-22T12:00:00.000Z";
  const slip = slipOf(card(detail({ uploads: [{ at }, { at: later }] }), "review"));
  assert.equal(slip.match(new RegExp(UPLOAD, "g"))?.length, 2);
  assert.equal(slip.match(/Needs verification/g)?.length, 2);
  assert.ok(slip.indexOf("Payment<") < slip.indexOf(UPLOAD), "the closer's entry was posted first");
  assert.equal(slip.match(/receipt-slip__value--credit/g)?.length, 1, "only the payment has an amount");
  assert.match(slip, /October 20, 2026/);
  const verified = slipOf(card(detail({ lines: [...opening, ...reportedLines], uploads: [{ at }] }), "review"));
  assert.doesNotMatch(verified, /Needs verification/, "Verified once all reported money is verified");
  assert.match(verified, new RegExp(`${UPLOAD}[\\s\\S]*fxp-status--success[^>]*>Verified`));
  const reversed = slipOf(card(detail({ lines: [...opening, ...reversalsOfVerified.slice(2)], uploads: [{ at: later }] }), "review"));
  assert.match(reversed, /Needs verification/, "no verified money: it still needs verification");
});

test("with nothing reported an admin gets the hint with a link to the player's page, under the newest upload only; a closer does not", () => {
  const blank = opening.filter(row => row.entryType === "price"), uploads = [{ at: AT }, { at: "2026-10-22T12:00:00.000Z" }];
  const slip = slipOf(card(detail({ lines: blank, uploads }), "review"));
  assert.equal(slip.match(/No amount reported\./g)?.length, 1);
  assert.match(slip, /No amount reported\. <a class="link" href="\/closers\/s1">Add it on the player(&#x27;|')s page<\/a>/);
  assert.ok(slip.lastIndexOf(UPLOAD) < slip.indexOf("No amount reported"), "under the newest upload");
  assert.doesNotMatch(card(detail({ lines: blank, uploads, admin: false, own: true }), "review"), /No amount reported/);
  assert.doesNotMatch(card(detail({ uploads }), "review"), /No amount reported/, "an amount is reported");
  assert.doesNotMatch(card(detail({ lines: blank }), "review"), /No amount reported/, "no upload, no hint");
  assert.match(slipOf(card(detail({ lines: blank }), "review")), /No payments recorded yet\./);
});

test("the full variant keeps today's table and its footer rows, and shows no upload line", () => {
  const markup = card(detail({ uploads: [{ at: AT }] }), "full");
  assert.doesNotMatch(markup, /receipt-slip|Player paid by payment link|\+ \$500\.00/);
  for (const header of ["Date paid", "Entry", "Amount", "Note", "Status", "Entered by"]) assert.match(markup, new RegExp(`<th scope="col">${header}</th>`), header);
  for (const label of ["Reported", "Verified", "Remaining"]) assert.match(markup, new RegExp(`<th scope="row" colSpan="[0-9]+">${label}</th>`, "i"), label);
  assert.match(markup, /Ada Admin/);
  assert.match(markup, /<h3>Payment history<\/h3>/);
  assert.match(card(detail()), />[^<]*Reverse<\/button>/, "the full variant keeps Reverse");
});

test("the view variant shows the same receipt as the review variant, read only", () => {
  const blank = pair("p1", "price", "receivable", "sales", 120000), upload = [{ at: AT }];
  // For a viewer who cannot verify, the two receipts are the same markup.
  const closer = detail({ admin: false, own: true, uploads: upload });
  assert.equal(slipOf(card(closer, "view")), slipOf(card(closer, "review")));
  const view = card(detail({ uploads: upload }), "view");
  const slip = slipOf(view);
  assert.match(slip, /Payment history/);
  assert.match(slip, /\+ \$500\.00/);
  assert.match(slip, />Provisional</);
  assert.match(slip, /Player paid by payment link/);
  assert.doesNotMatch(view, /<button/, "no button at all, even for an admin who could verify");
  assert.doesNotMatch(view, /Verify each Provisional|Entered by|<th scope="row" colSpan/, "no review note, no table and no footer rows");
  assert.doesNotMatch(card(detail({ lines: blank, uploads: upload }), "view"), /No amount reported|Add it on the player/, "no hint to add an amount");
  assert.match(slipOf(card(detail({ lines: blank }), "view")), /No payments recorded yet\./);
});

test("issue #543: the review page's Payments card has the status badge in its header, Total price, Verified and Remaining as figures, the receipt, then the Provisional and Next due line and the footer; Player Detail > Payments keeps its flat Summary after a line, the closer's page has no line (PR #98)", () => {
  const review = html(createElement(PaymentsCard, { id: "s1", variant: "review", initial: detail(), footer: createElement("p", { className: "link-line" }, "Payment link: Sent") }));
  assert.match(review, /<div class="ds-card-header__title"><h2 class="section-title">Payments<\/h2><span class="fxp-status fxp-status--neutral">Unverified<\/span><\/div>/);
  assert.match(review, /<dl class="ds-fact-grid ds-fact-grid--3 ds-fact-grid--stats" aria-label="Payment summary"><div class="ds-fact-grid__item"><dt>Total price<\/dt><dd class="fxp-figure">\$1,200\.00<\/dd><\/div><div class="ds-fact-grid__item"><dt>Verified<\/dt><dd class="fxp-figure">\$0\.00<\/dd><\/div><div class="ds-fact-grid__item"><dt>Remaining<\/dt><dd class="fxp-figure">\$1,200\.00<\/dd><\/div><\/dl>/);
  assert.match(review, /<p class="payments-card__due muted">Provisional <span class="fxp-figure">\$500\.00<\/span> <span class="fxp-status fxp-status--warning">Provisional<\/span> · Next due: None scheduled<\/p><p class="link-line">Payment link: Sent<\/p>/);
  const order = ["ds-fact-grid--stats", "Payment history", "payments-card__due", "link-line"].map(part => review.indexOf(part));
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "figures, receipt, the due line, the footer");
  assert.doesNotMatch(review, /ds-divider|>Summary<|Payment status/, "no Summary section on the review page");
  assert.match(card(detail({ admin: false, own: true }), "review"), /ds-fact-grid--stats/, "a closer's read-only review too");
  const view = card(detail(), "view");
  assert.match(view, /<hr class="ds-divider ds-divider--solid"\/><div class="review-sections review-sections--flat"><section class="review-section"/);
  assert.doesNotMatch(view, /<div class="review-sections">|ds-fact-grid/);
  const full = card(detail(), "full");
  assert.match(full, /<div class="review-sections review-sections--flat"><section class="review-section"/);
  assert.doesNotMatch(full, /ds-divider|ds-fact-grid/);
});

test("issue #718: a new-flow registration's Payments card on the closer's page shows the plan's price and no No price set notice; an old one with no price keeps the notice", () => {
  const plan = html(createElement(PlanPaymentsCard, { id: "nf", currency: "EUR", plan: { priceMinor: 250000, verifiedMinor: 0, remainingMinor: 250000 } }));
  assert.match(plan, /Total price[\s\S]*?€2,500\.00[\s\S]*?Verified[\s\S]*?€0\.00[\s\S]*?Remaining[\s\S]*?€2,500\.00/);
  assert.match(plan, /href="\/approvals\/nf"/, "the payments are listed on the payment plan");
  assert.doesNotMatch(plan, /No price set/);
  assert.match(card(detail({ lines: [], admin: false, own: true }), "full"), /No price set/, "an old registration with no price still says so");
});
