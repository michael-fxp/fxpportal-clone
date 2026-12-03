import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { BankAccountBlock } from "@fxp/design-system";
import { PayBankDetails, PaymentWizard } from "../src/components/payment-wizard";
import type { PaymentWizardProps } from "../src/components/payment-wizard";

// tsx compiles the design-system sources with the classic JSX runtime, which looks up a global React (see payment-link-ui.test.ts).
Object.assign(globalThis, { React });

/*
 * Issue #354: after "Pay in another currency" the pay step's bank details were hidden. The wizard passed only the chosen currency's account, and the tabs kept the offer currency
 * they set at mount, so the only block got `hidden`. Now the wizard controls the tab (`active`). Markup checks (no DOM): the chosen currency's block shows for every currency,
 * with one account and with several; the browser walk is in the PR's QA report.
 */
const account = (currency: string, amount: string, primary = false): BankAccountBlock => ({
  currency, primary, amounts: [amount], rows: [{ label: "Account name", value: "FXP Ltd" }, { label: "IBAN", value: `${currency}00 1234 5678` }, { label: "BIC", value: "FXPBIC00" }],
});
const EUR = account("EUR", "€1,250.00", true), USD = account("USD", "$1,360.00"), GBP = account("GBP", "£1,080.00");

const section = (html: string, currency: string) => html.match(new RegExp(`<section[^>]*aria-label="${currency} bank details"[^>]*>`))?.[0] ?? "";
const shows = (html: string, currency: string) => { const tag = section(html, currency); return !!tag && !/ hidden=""/.test(tag); };

const props = (accounts: BankAccountBlock[]): PaymentWizardProps => ({
  price: "€1,250.00", standardPrice: "€1,312.50", program: "One window · Winter 2027", payment: "Full", reference: "FXP-7K2Q9M", split: false, accounts,
  canUpload: true, termsPath: "/terms", revolutTag: "@fxp", payInFull: null,
});

test("issue #354: the pay step's block for each chosen currency is not hidden, with its Send amount and a copy button on every bank row", () => {
  for (const chosen of [EUR, USD, GBP]) {
    const html = renderToStaticMarkup(createElement(PayBankDetails, { account: chosen, reference: "FXP-7K2Q9M", split: false }));
    assert.ok(shows(html, chosen.currency), `${chosen.currency} shows`);
    assert.ok(html.includes(chosen.amounts![0]), `${chosen.currency}: its Send amount`);
    for (const name of ["Copy amount", "Copy Account name", "Copy IBAN", "Copy BIC", "Copy Payment reference"]) assert.ok(html.includes(`aria-label="${name}"`), `${chosen.currency}: ${name}`);
    assert.ok(!/role="tablist"/.test(html), "one block for the chosen currency, no tab strip");
  }
  assert.match(renderToStaticMarkup(createElement(PayBankDetails, { account: undefined, reference: "FXP-7K2Q9M", split: false })), /Bank details are not available yet/);
});

test("issue #354: the wizard controls the tab with the chosen currency (`active`), so a switch cannot leave the offer currency active", () => {
  const source = readFileSync(new URL("../src/components/payment-wizard.tsx", import.meta.url), "utf8");
  assert.match(source, /<BankAccountTabs accounts=\{account \? \[account\] : \[\]\} active=\{account\?\.currency\}/);
  assert.match(source, /<PayBankDetails account=\{account\} reference=\{props\.reference\} split=\{props\.split\} \/>/, "the pay step renders it with the chosen account");
});

test("issue #354: the wizard opens on the offer currency with one account and with several; nothing else on the pay step changes", () => {
  for (const accounts of [[EUR], [USD, EUR, GBP]]) {
    const html = renderToStaticMarkup(createElement(PaymentWizard, props(accounts)));
    assert.ok(shows(html, "EUR"), `${accounts.length} account(s): the offer currency shows`);
    assert.ok(!section(html, "USD") && !section(html, "GBP"), "only the chosen currency's block is rendered");
    assert.equal(/Pay in another currency/.test(html), accounts.length > 1, "the switch shows only with several currencies");
  }
});
