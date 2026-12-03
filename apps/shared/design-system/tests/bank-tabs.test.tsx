// Issue #354: BankAccountTabs never hides every panel. The tabs set their own currency once, at mount; after the payment wizard's "Pay in another currency" the accounts change and
// that currency may be gone. Markup checks (no DOM here): a stale active currency, from the tabs' own state or the `active` prop, falls back to the primary or the first account.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BankAccountTabs, shownBankCurrency } from "../src/components";
import type { BankAccountBlock } from "../src/components";

const account = (currency: string, primary = false): BankAccountBlock => ({
  currency, primary, amounts: [`${currency} 1,000.00`], rows: [{ label: "Account name", value: "FXP Ltd" }, { label: "IBAN", value: `${currency}00 1234` }],
});
const EUR = account("EUR", true), USD = account("USD"), GBP = account("GBP");

/** The section tag of one currency's block, or "" when it is not rendered. */
const section = (html: string, currency: string) => html.match(new RegExp(`<section[^>]*aria-label="${currency} bank details"[^>]*>`))?.[0] ?? "";
const shows = (html: string, currency: string) => { const tag = section(html, currency); return !!tag && !/ hidden=""/.test(tag); };
const visible = (html: string) => [...html.matchAll(/<section[^>]*aria-label="(\w+) bank details"[^>]*>/g)].filter(match => !/ hidden=""/.test(match[0])).map(match => match[1]);

test("issue #354: the shown currency is the active one when it is in the accounts, else the primary, else the first", () => {
  assert.equal(shownBankCurrency([EUR], "EUR"), "EUR");
  assert.equal(shownBankCurrency([USD], "EUR"), "USD", "one account: the offer currency from mount is gone after the switch, so the only account shows");
  assert.equal(shownBankCurrency([EUR, USD, GBP], "USD"), "USD");
  assert.equal(shownBankCurrency([EUR, USD, GBP], "CHF"), "EUR", "several: the primary");
  assert.equal(shownBankCurrency([USD, GBP], "CHF"), "USD", "several, no primary: the first");
  assert.equal(shownBankCurrency([USD, GBP], undefined), "USD");
  assert.equal(shownBankCurrency([USD, EUR], ""), "EUR");
  assert.equal(shownBankCurrency([], "EUR"), "");
});

test("issue #354, one account: rendered with [EUR] then [USD], the USD block is not hidden, with its Send amount and every row's copy button", () => {
  const before = renderToStaticMarkup(h(BankAccountTabs, { accounts: [EUR], reference: "FXP-9" }));
  assert.ok(shows(before, "EUR"));
  // The tabs' own state is still "EUR" after the switch; the `active` prop gives the same stale value here.
  for (const props of [{}, { active: "EUR" }]) {
    const after = renderToStaticMarkup(h(BankAccountTabs, { accounts: [USD], reference: "FXP-9", ...props }));
    assert.ok(section(after, "USD"), "the USD block is rendered");
    assert.ok(shows(after, "USD"), "the USD block is not hidden");
    assert.ok(after.includes("USD 1,000.00") && after.includes('aria-label="Copy amount"'), "its Send amount, with a copy button");
    for (const name of ["Copy Account name", "Copy IBAN"]) assert.ok(after.includes(`aria-label="${name}"`), name);
    assert.ok(!/role="tablist"/.test(after), "one account: no tab strip");
  }
  // Switching back to the offer currency shows it again.
  assert.ok(shows(renderToStaticMarkup(h(BankAccountTabs, { accounts: [EUR], reference: "FXP-9", active: "USD" })), "EUR"));
});

test("issue #354, several accounts: exactly one block shows, the active one when present, else the primary or the first", () => {
  const render = (accounts: BankAccountBlock[], active?: string) => renderToStaticMarkup(h(BankAccountTabs, { accounts, reference: "FXP-9", active }));
  assert.deepEqual(visible(render([EUR, USD, GBP], "GBP")), ["GBP"]);
  assert.deepEqual(visible(render([EUR, USD, GBP], "CHF")), ["EUR"], "a missing active currency: the primary");
  assert.deepEqual(visible(render([USD, GBP], "EUR")), ["USD"], "no primary: the first");
  assert.deepEqual(visible(render([EUR, USD, GBP])), ["EUR"], "uncontrolled: the primary opens first");
  const tabs = render([USD, GBP], "EUR");
  assert.match(tabs, /role="tablist"/, "several accounts keep the tab strip");
  assert.match(tabs, /<section id="bank-tabs-panel"[^>]*aria-label="USD bank details"/, "the shown block is the tab panel");
});
