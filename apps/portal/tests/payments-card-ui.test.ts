import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EditPriceDialog, PaymentsCard } from "../src/components/payments-card";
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
  entryId, side, account, amountMinor, currency: "USD", entryType, relatedEntryId: null, paidOn: null, method: null, note: null, actorUserId: "u1", createdAt: AT, entryKey: null, ...extra,
});
const pair = (entryId: string, entryType: LedgerLine["entryType"], debit: LedgerLine["account"], credit: LedgerLine["account"], amount: number, extra: Partial<LedgerLine> = {}) =>
  [line(entryId, "debit", debit, entryType, amount, extra), line(entryId, "credit", credit, entryType, amount, extra)];
const opening = [...pair("p1", "price", "receivable", "sales", 120000), ...pair("r1", "payment_reported", "unverified_receipts", "receivable", 50000, { paidOn: "2026-10-19" })];
const edited = [...opening, ...pair("x1", "reversal", "sales", "receivable", 120000, { relatedEntryId: "p1", note: "The program was upgraded", createdAt: "2026-10-21T08:00:00.000Z" }),
  ...pair("p2", "price", "receivable", "sales", 150000, { entryKey: "price-edit:x1", createdAt: "2026-10-21T08:00:00.000Z" })];
const detail = (over: Partial<Parameters<typeof paymentsDetail>[0]> = {}): PaymentsDetail => paymentsDetail({
  lines: opening, installments: [], plan: "full", submissionStatus: "pending_review", replaced: false, own: false, admin: true, today: "2026-10-27", names: { u1: "Ada Admin" }, ...over,
});
const card = (initial: PaymentsDetail, variant: "full" | "review" = "full") => html(createElement(PaymentsCard, { id: "s1", variant, initial }));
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
    assert.match(markup, /USD 1,200 to USD 1,500/);
    assert.match(markup, /The program was upgraded/);
    assert.match(markup, /Ada Admin/);
    assert.match(markup, /Oct 21, 2026/);
    assert.doesNotMatch(markup, />Reversal</, "the pair is not shown as a bare Reversal");
    assert.match(markup, /Total price<\/dt>\s*<dd[^>]*>USD 1,500/, "the summary has the new price");
  }
  const plain = card(detail({ lines: [...opening, ...pair("x9", "reversal", "sales", "receivable", 120000, { relatedEntryId: "p1", note: "Application corrected and resubmitted." })] }));
  assert.match(plain, />Reversal</); assert.doesNotMatch(plain, /Price corrected/);
});

test("the Edit price dialog shows the current price, asks for a new price and a required reason in the bare textarea, and has Cancel and Save price", () => {
  const markup = dialog();
  assert.match(markup, /Edit price/);
  assert.match(markup, /USD 1,200/);
  assert.match(markup, /Current total program price\. USD 500 is reported as paid\./);
  assert.match(markup, /<label[^>]*>New price \*<\/label>/);
  assert.match(markup, /In USD, at least USD 500\./);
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

test("a closer opening their own submission in Player Approvals sees the figures and history, with no Verify, Edit price, Add payment or Reverse, and a note that fits them (plan 0053)", () => {
  const mine = card(detail({ admin: false, own: true }), "review");
  assert.match(mine, /Reported payments stay provisional until an admin verifies them/);
  assert.doesNotMatch(mine, /Verify each one|>Verify<|Edit price|Add payment|Propose schedule|Reverse|Remove/, "the Verify, Edit price and write buttons are absent");
  assert.match(mine, /Payment history/);
  assert.match(mine, /USD 500/, "the reported payment is listed");
  assert.match(card(detail(), "review"), /Verify each one against the actual payment/, "the admin keeps the original note");
  assert.match(card(detail(), "review"), />[^<]*Verify<\/button>/, "and the Verify button");
});
