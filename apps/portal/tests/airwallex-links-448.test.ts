import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AIRWALLEX_WEB_LIVE, AIRWALLEX_WEB_SANDBOX, BALANCE_LINK_TEXT, CONVERSION_LINK_TEXT, airwallexBalanceUrl, airwallexConversionUrl, airwallexWeb } from "../src/lib/airwallex-links";
import { ConfirmProvider } from "@fxp/design-system";
import { PaymentTaskList } from "../src/components/payment-task-list";
import { EvidenceEvent } from "../src/components/payment-plan-review";
import type { PaymentTaskView } from "../src/server/payment-tasks";

Object.assign(globalThis, { React });

/** Issue #448 (R2 §5.1 and §5.1a): Airwallex links on the convert task and on the automatic payment's evidence line. */

const staging = airwallexWeb({ environment: "staging" }), production = airwallexWeb({ environment: "production" });

test("#448 link builder: production opens the live web app, staging and local the sandbox", () => {
  assert.equal(production.base, AIRWALLEX_WEB_LIVE);
  assert.equal(staging.base, AIRWALLEX_WEB_SANDBOX);
  assert.equal(airwallexWeb({ environment: "local" }).base, AIRWALLEX_WEB_SANDBOX);
  assert.equal(airwallexBalanceUrl(production, "USD"), "https://www.airwallex.com/app/wallet/balances/USD");
  assert.equal(airwallexBalanceUrl(staging, "gbp"), "https://www.sandbox.airwallex.com/app/wallet/balances/GBP");
  assert.equal(airwallexConversionUrl(production, "c8f0b2e4-1a2b-4c3d-9e8f-000000000001"), "https://www.airwallex.com/app/wallet/conversions/c8f0b2e4-1a2b-4c3d-9e8f-000000000001");
  assert.equal(airwallexConversionUrl(staging, "conv_1"), "https://www.sandbox.airwallex.com/app/wallet/conversions/conv_1");
});

test("#448 link builder: the conversion ID is escaped, bad input gives no link", () => {
  assert.equal(airwallexConversionUrl(production, "a/../b?x=1#y"), "https://www.airwallex.com/app/wallet/conversions/a%2F..%2Fb%3Fx%3D1%23y");
  assert.equal(airwallexConversionUrl(production, ""), null);
  assert.equal(airwallexConversionUrl(production, 42), null);
  assert.equal(airwallexConversionUrl(production, undefined), null);
  assert.equal(airwallexConversionUrl(null, "conv_1"), null);
  assert.equal(airwallexBalanceUrl(production, "US D"), null);
  assert.equal(airwallexBalanceUrl(production, "USD/../x"), null);
  assert.equal(airwallexBalanceUrl(production, null), null);
});

test("#448 link builder: the owner's settings override the base and paths; a bad or secret-carrying value falls back", () => {
  const custom = airwallexWeb({ environment: "staging", base: "https://demo.airwallex.com/app/", balancePath: "/balances?currency={currency}", conversionPath: "/conversions/{id}/details" });
  assert.equal(airwallexBalanceUrl(custom, "USD"), "https://demo.airwallex.com/app/balances?currency=USD");
  assert.equal(airwallexConversionUrl(custom, "conv 1"), "https://demo.airwallex.com/app/conversions/conv%201/details");
  assert.equal(airwallexWeb({ environment: "production", base: "http://www.airwallex.com/app" }).base, AIRWALLEX_WEB_LIVE);
  assert.equal(airwallexWeb({ environment: "production", base: "https://user:pass@www.airwallex.com/app" }).base, AIRWALLEX_WEB_LIVE);
  assert.equal(airwallexWeb({ environment: "production", base: "https://www.airwallex.com/app?token=abc" }).base, AIRWALLEX_WEB_LIVE);
  assert.equal(airwallexWeb({ environment: "production", base: "not a url" }).base, AIRWALLEX_WEB_LIVE);
  assert.equal(airwallexWeb({ environment: "production", balancePath: "/no-placeholder" }).balancePath, "/wallet/balances/{currency}");
  assert.equal(airwallexWeb({ environment: "production", conversionPath: "conversions/{id}" }).conversionPath, "/wallet/conversions/{id}");
});

const task = (patch: Partial<PaymentTaskView>): PaymentTaskView => ({
  id: "task-1", kind: "convert", kindLabel: "Convert to EUR", submissionId: "sub-1", seq: 1, playerName: "Ana Lima", reference: "FXP-QAPRUF", received: "USD 2,720.00", currency: "USD",
  amountMinor: 272000, eurRecorded: null, eurMinor: null, due: "€2,500.00", dueMinor: 250000, difference: null, todo: "USD 2,720.00 is not converted to EUR.", status: "open", outcome: null,
  outcomeLabel: null, reason: null, createdAt: "2026-12-07T01:00:00.000Z", doneAt: null, doneBy: null, depositId: "dep-1", bankReference: "FXP-QAPRUF", payerName: "Ana Lima", note: null,
  request: null, ...patch,
});
const list = (tasks: PaymentTaskView[], airwallex = production) => renderToStaticMarkup(createElement(ConfirmProvider, null, createElement(PaymentTaskList, { tasks, approver: false, onAnswer: () => undefined, airwallex })));

test("#448 an Airwallex convert task, open or done, links to the balance of its currency in a new tab", () => {
  for (const shown of [task({}), task({ status: "done", outcome: "converted", outcomeLabel: "EUR amount entered", doneAt: "2026-12-07T02:00:00.000Z", eurRecorded: "€2,494.00", eurMinor: 249400 })]) {
    const html = list([shown]);
    assert.match(html, new RegExp(BALANCE_LINK_TEXT));
    assert.match(html, /href="https:\/\/www\.airwallex\.com\/app\/wallet\/balances\/USD"/);
    assert.match(html, /target="_blank"/);
    assert.match(html, /rel="noopener noreferrer"/);
  }
  assert.match(list([task({})], staging), /href="https:\/\/www\.sandbox\.airwallex\.com\/app\/wallet\/balances\/USD"/);
});

test("#448 a Revolut convert task, another task kind or no web app shows no Airwallex link", () => {
  assert.doesNotMatch(list([task({ depositId: null })]), /airwallex\.com/);
  assert.doesNotMatch(list([task({ kind: "short_payment", kindLabel: "Short payment" })]), /airwallex\.com/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(ConfirmProvider, null, createElement(PaymentTaskList, { tasks: [task({})], approver: false, onAnswer: () => undefined }))), /airwallex\.com/);
});

const payment = (detail: Record<string, unknown>) => ({ at: "2026-12-07T01:00:00.000Z", kind: "airwallex_payment", detail });

test("#448 an automatic payment's evidence line links to its conversion; one with no conversion does not", () => {
  const converted = renderToStaticMarkup(createElement(EvidenceEvent, { event: payment({ summary: "USD 2,720.00 received, converted to €2,494.00, accepted within tolerance (-€6.00). Conversion conv_1.", conversionId: "conv_1" }), airwallex: production }));
  assert.match(converted, new RegExp(CONVERSION_LINK_TEXT));
  assert.match(converted, /href="https:\/\/www\.airwallex\.com\/app\/wallet\/conversions\/conv_1"/);
  assert.match(converted, /rel="noopener noreferrer"/);
  assert.match(converted, /target="_blank"/);
  const eur = renderToStaticMarkup(createElement(EvidenceEvent, { event: payment({ summary: "EUR 2,500.00 received, accepted as paid in full." }), airwallex: production }));
  assert.match(eur, /EUR 2,500\.00 received/);
  assert.doesNotMatch(eur, /airwallex\.com/);
  const byHand = renderToStaticMarkup(createElement(EvidenceEvent, { event: payment({ summary: "USD 2,720.00 received, converted to €2,494.00 (entered by hand), accepted as paid in full." }), airwallex: production }));
  assert.doesNotMatch(byHand, /airwallex\.com/);
  // Not a funds reviewer (the page passes no web app), or another event kind: no link.
  assert.doesNotMatch(renderToStaticMarkup(createElement(EvidenceEvent, { event: payment({ summary: "x", conversionId: "conv_1" }) })), /airwallex\.com/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(EvidenceEvent, { event: { ...payment({ conversionId: "conv_1" }), kind: "payment_recorded" }, airwallex: production })), /airwallex\.com/);
});
