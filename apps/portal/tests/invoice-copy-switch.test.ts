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
import { PaymentPlanReview } from "../src/components/payment-plan-review";
import { ParentPage } from "../src/components/parent-page";
import { PARENT_COPY } from "../src/lib/parent-view";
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

test("issue #285: staff Invoices card: Invoicing is off with the switch off; the receipt line with it on", async () => {
  const opened = await openPortalDb(), { database, proxy } = opened;
  try {
    const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
    await run(seedSettingsSql("2026-11-01T00:00:00Z"));
    await run(seedPlayerSql("awaiting_payment", { passwordHash: "hash", now: "2026-11-24T02:00:00Z", offerExpiresOn: "2026-11-30" }));
    const review = (await planReview(database, seedSubmissionId("awaiting_payment"), { id: "lore", reviewer: true }))!;
    assert.equal(review.invoices.length, 0);
    const off = renderToStaticMarkup(createElement(PaymentPlanReview, { initial: review, invoicing: false }));
    assert.match(off, /Invoicing is off\./);
    assert.doesNotMatch(off, /One is made for each confirmed receipt/);
    const on = renderToStaticMarkup(createElement(PaymentPlanReview, { initial: review, invoicing: true }));
    assert.match(on, /No invoice yet\. One is made for each confirmed receipt: the first payment at Funds received, a second payment when it is recorded\./);
    assert.doesNotMatch(on, /Invoicing is off/);
    // Issue #285 with #270: the Invite parent line promises invoices only with the switch on.
    const inviting = { ...review, login: { ...review.login, parent: { email: null, status: null, linked: false, canResend: false, canInvite: true, canRemove: false, flag: null } } };
    const inviteOff = renderToStaticMarkup(createElement(PaymentPlanReview, { initial: inviting, invoicing: false }));
    assert.ok(inviteOff.includes(parentInviteLine(false)), "the off line");
    assert.doesNotMatch(inviteOff, /Acceptance Letter and invoices/);
    assert.ok(renderToStaticMarkup(createElement(PaymentPlanReview, { initial: inviting, invoicing: true })).includes(parentInviteLine(true)), "the on line");
  } finally { await proxy.dispose(); }
});

test("issue #285 with #270: the parent view's empty documents line does not promise issued invoices with the switch off", () => {
  const child = { id: "kid", name: "Pay Funds", payment: { label: "Paid in full", detail: null, overdue: null, tone: "success" }, readiness: null, stage: null,
    documents: { letter: null, invoices: [] } } as unknown as Parameters<typeof ParentPage>[0]["items"][number];
  const page = (invoicing: boolean) => renderToStaticMarkup(createElement(ParentPage, { parentName: "Gina Guardian", items: [child], invoicing }));
  const off = page(false), on = page(true);
  assert.ok(off.includes(PARENT_COPY.noInvoiceOff)); assert.ok(!off.includes(PARENT_COPY.noInvoice));
  assert.ok(on.includes(PARENT_COPY.noInvoice)); assert.ok(!on.includes(PARENT_COPY.noInvoiceOff));
  assert.equal(parentInviteLine(true), "The parent gets their own login. They see payments, progress, the status, the Acceptance Letter and invoices; never club feedback, messages, requests or CV answers.");
  assert.equal(parentInviteLine(false), "The parent gets their own login. They see payments, progress, the status and the Acceptance Letter; never club feedback, messages, requests or CV answers.");
});
