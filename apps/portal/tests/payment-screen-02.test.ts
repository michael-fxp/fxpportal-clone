import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { BankAccountBlock } from "@fxp/design-system";
import { CurrencyChoice } from "../src/components/payment-forms";
import { RECEIVABLE_CURRENCIES } from "../src/lib/fx";
import { PAID_LABEL, PaidActions, canSendPaid } from "../src/components/payment-wizard";

// tsx compiles the design-system sources with the classic JSX runtime, which looks up a global React (see payment-link-ui.test.ts).
Object.assign(globalThis, { React });

/*
 * Screen 02 Payment (proposal screens): the currency chips offers only the currencies the offer has (no hard-coded EUR, USD, GBP, AUD), and "I have paid" stays off
 * until a proof is chosen and the tick (which accepts the Terms of Service) is ticked, and while it sends. Markup checks (no DOM); the browser walk is in the PR's QA report.
 */
const account = (currency: string, amount: string, primary = false): BankAccountBlock => ({ currency, primary, amounts: [amount], rows: [{ label: "IBAN", value: `${currency}00 1234` }] });
const EUR = account("EUR", "€1,250.00", true), USD = account("USD", "$1,360.00"), GBP = account("GBP", "£1,080.00");
const picker = (accounts: BankAccountBlock[], value = "EUR") => renderToStaticMarkup(createElement(CurrencyChoice, { accounts, value, onChange: () => undefined, chips: true }));
const options = (html: string) => [...html.matchAll(/<input[^>]*value="([A-Z]{3})"/g)].map(match => match[1]);

test("screen 02: the currency chips list only the offer's currencies, code only, with the chosen one checked", () => {
  const two = picker([EUR, USD]);
  assert.deepEqual(options(two), ["EUR", "USD"], "no currency the offer does not have");
  assert.ok(two.includes("pay-currency") && two.includes("choice-field--chips"), "the wrapping chips variant");
  assert.ok(!two.includes("€1,250.00") && !two.includes("$1,360.00"), "codes only: the amount is in the bank card under it");
  assert.match(two, /<input[^>]*value="EUR"[^>]*checked=""|<input[^>]*checked=""[^>]*value="EUR"/, "the offer currency is chosen");
  assert.deepEqual(options(picker([EUR, USD, GBP], "GBP")), ["EUR", "USD", "GBP"]);
  assert.match(picker([EUR, USD, GBP], "GBP"), /<input[^>]*value="GBP"[^>]*checked=""|<input[^>]*checked=""[^>]*value="GBP"/);
  assert.equal(picker([EUR]), "", "one currency: no picker");
});

test("screen 02, issue #576: an offer with all 10 receivable currencies shows all 10 as wrapping chips, and choosing one tells the wizard", () => {
  const codes = [...RECEIVABLE_CURRENCIES];
  assert.equal(codes.length, 10);
  const ten = codes.map((code, index) => account(code, `${code} 1,250.00`, index === 0));
  const html = picker(ten, "MXN");
  assert.deepEqual(options(html), codes, "every currency, in the offer's order");
  assert.ok(html.includes("choice-field--chips") && !html.includes("choice-field--segmented"), "chips that wrap, not the one-row segmented tray");
  assert.match(html, /<input[^>]*value="MXN"[^>]*checked=""|<input[^>]*checked=""[^>]*value="MXN"/, "the last currency can be the chosen one");
  let chosen = "";
  const element = CurrencyChoice({ accounts: ten, value: "EUR", onChange: value => { chosen = value; }, chips: true }) as React.ReactElement<{ onChange: (value: string) => void }>;
  element.props.onChange("NZD");
  assert.equal(chosen, "NZD", "the choice goes to the wizard, which shows that currency's amount and bank details");
});

test("screen 02: I have paid is off until the proof is chosen and the Terms tick is ticked, and while it sends", () => {
  const proof = new File(["x"], "proof.pdf", { type: "application/pdf" });
  assert.equal(canSendPaid({ busy: false, file: undefined, ticked: false }), false, "nothing yet");
  assert.equal(canSendPaid({ busy: false, file: proof, ticked: false }), false, "proof, no tick");
  assert.equal(canSendPaid({ busy: false, file: undefined, ticked: true }), false, "tick, no proof");
  assert.equal(canSendPaid({ busy: true, file: proof, ticked: true }), false, "sending");
  assert.equal(canSendPaid({ busy: false, file: proof, ticked: true }), true, "proof and tick");
  const render = (busy: boolean, ready: boolean) => renderToStaticMarkup(createElement(PaidActions, { busy, ready, onBack: () => undefined, onSend: () => undefined }));
  const paid = (html: string) => html.match(/<button[^>]*>(?:(?!<\/button>)[^])*?(?:I have paid|Sending…)<\/button>/)?.[0] ?? "";
  const off = render(false, false), on = render(false, true), sending = render(true, false);
  assert.ok(off.includes("ds-primary-action") && off.includes("pay-review__actions"), "pinned at the bottom");
  assert.ok(paid(off).includes(PAID_LABEL) && /\sdisabled=""/.test(paid(off)), "off");
  assert.ok(paid(on).includes(PAID_LABEL) && !/\sdisabled=""/.test(paid(on)), "on");
  assert.ok(paid(sending).includes("Sending…") && /\saria-disabled="true"/.test(paid(sending)) && !/\sdisabled=""/.test(paid(sending)), "off while sending, and keeps the focus");
  assert.ok(off.indexOf(">Back<") < off.indexOf(PAID_LABEL), "Back first, then I have paid");
});
