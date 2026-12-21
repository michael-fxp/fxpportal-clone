import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { planReview } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { invoicingOn } from "../src/server/zoho-books";
import { INVOICE_CONFIRM_TEXT, INVOICE_SCREEN_TITLE, INVOICE_SUBMIT_LABEL, parentInviteLine } from "../src/lib/invoice";
import { InvoiceDetailsScreen } from "../src/components/invoice-details-screen";
import { ConfirmProvider } from "@fxp/design-system";
import { PaymentPlanReview } from "../src/components/payment-plan-review";
import { openPortalDb } from "./portal-db";

/* Issue #285: the invoice copy follows the ZOHO_BOOKS_ENABLED switch. Off, nothing promises an invoice now or by email; on, the copy is unchanged. */
Object.assign(globalThis, { React });
const prefill = { legalName: "Pat Payer", email: "pat@example.test", country: "US" };
const screen = (invoicing: boolean) => renderToStaticMarkup(createElement(InvoiceDetailsScreen, { prefill, invoicing }));
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };

test("issue #285: invoicingOn reads the switch; unset, empty, other values and an unreadable setting are off", async () => {
  const reader = (value: string | undefined) => async () => value;
  assert.equal(await invoicingOn(reader("true")), true);
  assert.equal(await invoicingOn(reader(" TRUE ")), true);
  for (const value of [undefined, "", "false", "1", "yes"]) assert.equal(await invoicingOn(reader(value)), false, String(value));
  assert.equal(await quietly(() => invoicingOn(async () => { throw new Error("unreadable"); })), false);
});

test("issue #285: player screen, switch off: still collects every detail, says FXP will send the invoice, no Generate and no email promise", () => {
  const html = screen(false);
  for (const label of ["Full legal name", "Street address", "City", "Postcode", "Country", "Invoice email"]) assert.ok(html.includes(label), label);
  assert.ok(html.includes(INVOICE_CONFIRM_TEXT), "the tick, verbatim");
  assert.match(html, /FXP will send your invoice\./);
  assert.match(html, /Save my invoice details/);
  assert.doesNotMatch(html, /Generate/, "no Generate wording");
  assert.doesNotMatch(html, /goes to the email/, "no promise of an email now");
  assert.ok(!html.includes(INVOICE_SUBMIT_LABEL) && !html.includes(INVOICE_SCREEN_TITLE));
});

test("issue #285: player screen, switch on: the copy is unchanged", () => {
  const html = screen(true);
  assert.ok(html.includes(INVOICE_SCREEN_TITLE));
  assert.ok(html.includes("Generate my invoice"));
  assert.ok(html.includes("Your invoice goes to the email below once we confirm your payment."));
  assert.doesNotMatch(html, /Save my invoice details|FXP will send your invoice/);
});

test("issue #285 (issue #690: Invoices & Letter is a card that is always open): its switch lines show, and the closed Invite parent row prints none of its lines (DOM test)", async () => {
  const opened = await openPortalDb(), { database, proxy } = opened;
  try {
    const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
    await run(seedSettingsSql("2026-11-01T00:00:00Z"));
    await run(seedPlayerSql("awaiting_payment", { passwordHash: "hash", now: "2026-11-24T02:00:00Z", offerExpiresOn: "2026-11-30" }));
    const review = (await planReview(database, seedSubmissionId("awaiting_payment"), { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))!;
    assert.equal(review.invoices.length, 0);
    // Issue #690: the card says which switch state applies without a press; Invite parent stays a closed row, and the lines of each switch state when it opens are tested in a DOM (approval-review-dom-656.test.ts).
    for (const [invoicing, line, other] of [[false, /Invoicing is off/, /No invoice yet/], [true, /No invoice yet/, /Invoicing is off/]] as const) {
      const markup = renderToStaticMarkup(createElement(ConfirmProvider, null, createElement(PaymentPlanReview, { initial: review, invoicing })));
      assert.match(markup, /class="ds-review-block__title">Invoices &amp; Letter<\/h2>/);
      assert.match(markup, line);
      assert.doesNotMatch(markup, other);
      assert.doesNotMatch(markup, /Acceptance Letter and invoices/, "the closed Invite parent row prints none of its lines");
    }
  } finally { await proxy.dispose(); }
});

test("issue #285 with #270: the staff Invite parent line promises invoices only with the switch on", () => {
  assert.match(parentInviteLine(true), /with the Acceptance Letter and invoices\./);
  assert.match(parentInviteLine(false), /with the Acceptance Letter\. What they do/);
  assert.doesNotMatch(parentInviteLine(false), /invoices/);
});
