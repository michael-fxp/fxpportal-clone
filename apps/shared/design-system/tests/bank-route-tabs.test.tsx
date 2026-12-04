// Issue #428: a currency FXP receives two ways (EUR by SEPA and by SWIFT) shows its accounts as route tabs inside the currency's panel, in BankAccountTabs (client) and
// BankDetailsList (server). Markup checks (no DOM here): the default route opens, every route keeps its copy buttons, one route has no tabs, ids stay apart per list.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BankAccountTabs, BankDetailsList, BankRouteTabs, shownBankRoute } from "../src/components";
import type { BankAccountBlock, BankRoute } from "../src/components";

const SEPA: BankRoute = { value: "sepa", label: "From the EU (SEPA)", rows: [{ label: "Account name", value: "Example Ltd" }, { label: "IBAN or account number", value: "NL00 TEST 0000 0000 00" }] };
const SWIFT: BankRoute = { value: "swift", label: "From outside the EU (SWIFT)", rows: [{ label: "Account name", value: "Example Ltd" }, { label: "IBAN or account number", value: "DK00 TEST 0000 0000 00" }, { label: "Intermediary BIC/SWIFT", value: "TESTLU00" }] };
const eur = (route?: string): BankAccountBlock => ({ currency: "EUR", primary: true, amounts: ["€1,250.00"], rows: SEPA.rows, routes: [SEPA, SWIFT], route });

const panels = (html: string) => [...html.matchAll(/<div class="ds-bank__route" role="tabpanel"([^>]*)>/g)].map(match => ({ tab: /-tab-(\w+)"/.exec(match[1])?.[1], visible: !/ hidden=""/.test(match[1]) }));
const selected = (html: string) => [...html.matchAll(/<button[^>]*aria-selected="true"[^>]*>([^<]*)<\/button>/g)].map(match => match[1]);

test("issue #428: the shown route is the asked one when it exists, else the first", () => {
  assert.equal(shownBankRoute([SEPA, SWIFT], "swift"), "swift");
  assert.equal(shownBankRoute([SEPA, SWIFT], "other"), "sepa");
  assert.equal(shownBankRoute([SEPA, SWIFT], undefined), "sepa");
  assert.equal(shownBankRoute([], "swift"), "");
});

test("issue #428: BankRouteTabs opens on the default route; both panels are in the page with their copy buttons; one route has no tabs", () => {
  const html = renderToStaticMarkup(h(BankRouteTabs, { routes: [SEPA, SWIFT], initial: "swift", id: "r" }));
  assert.match(html, /role="tablist" aria-label="Where you pay from"/); assert.match(html, /tabs--underline/);
  assert.deepEqual(selected(html), ["From outside the EU (SWIFT)"]);
  assert.deepEqual(panels(html), [{ tab: "sepa", visible: false }, { tab: "swift", visible: true }]);
  assert.match(html, /<div class="ds-bank__route" role="tabpanel" id="r-panel" aria-labelledby="r-tab-swift">/, "the shown panel is the tabs' panel");
  for (const name of ["Copy Account name", "Copy IBAN or account number", "Copy Intermediary BIC/SWIFT"]) assert.ok(html.includes(`aria-label="${name}"`), name);
  const one = renderToStaticMarkup(h(BankRouteTabs, { routes: [SEPA] }));
  assert.ok(!/role="tablist"/.test(one) && one.includes("NL00 TEST"), "one route: its rows only");
});

test("issue #428: BankAccountTabs and BankDetailsList show a block's routes under its amount; a block without routes is unchanged", () => {
  for (const html of [renderToStaticMarkup(h(BankAccountTabs, { accounts: [eur("swift")], reference: "FXP-9" })), renderToStaticMarkup(h(BankDetailsList, { accounts: [eur("swift")], reference: "FXP-9", id: "rest" }))]) {
    assert.deepEqual(panels(html), [{ tab: "sepa", visible: false }, { tab: "swift", visible: true }]);
    assert.ok(html.indexOf("€1,250.00") < html.indexOf("Where you pay from"), "the amount above the route tabs");
    assert.ok(html.includes('aria-label="Copy Payment reference"'), "the reference once, above");
  }
  assert.match(renderToStaticMarkup(h(BankDetailsList, { accounts: [eur()], reference: "FXP-9", id: "rest" })), /id="rest-EUR-route-tab-sepa"/, "the list's own ids; no route asked: the first");
  const plain = renderToStaticMarkup(h(BankAccountTabs, { accounts: [{ currency: "GBP", amounts: ["£1,080.00"], rows: [{ label: "Account number", value: "00000000" }] }], reference: "FXP-9" }));
  assert.ok(!plain.includes("ds-bank__route") && plain.includes('aria-label="Copy Account number"'));
});
