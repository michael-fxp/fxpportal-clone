// Tests for AttachedTabPanel: accessible tablist/tab/tabpanel markup, indicator dot, roving tabindex and tokenized CSS.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as React from "react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AttachedTabPanel } from "../src/components/attached-tab-panel";

Object.assign(globalThis, { React });

test("AttachedTabPanel renders a tablist attached to a labelled tabpanel with roving tabindex and indicator dots", () => {
  const tabs = [
    { value: "EUR", label: "EUR (SEPA)", indicated: true, indicatorLabel: "configured" },
    { value: "EUR:swift", label: "EUR (SWIFT)", indicated: false },
    { value: "GBP", label: "GBP", indicated: true, indicatorLabel: "configured" },
  ];
  const html = renderToStaticMarkup(
    h(AttachedTabPanel, { tabs, active: "EUR:swift", onChange: () => undefined, label: "Bank account currency", id: "bank", mono: true }, h("p", null, "SWIFT fields")),
  );
  assert.match(html, /role="tablist"[^>]*aria-label="Bank account currency"/);
  assert.match(html, /id="bank-tab-EUR"[^>]*role="tab"[^>]*aria-selected="false"[^>]*aria-controls="bank-panel"[^>]*aria-label="EUR \(SEPA\), configured"[^>]*tabindex="-1"[^>]*data-indicated="true"/);
  assert.match(html, /id="bank-tab-EUR:swift"[^>]*role="tab"[^>]*aria-selected="true"[^>]*aria-controls="bank-panel"[^>]*tabindex="0"/);
  assert.match(html, /class="ds-attached-tabs__tab ds-attached-tabs__tab--mono"/);
  assert.equal(html.match(/class="ds-attached-tabs__dot"/g)?.length, 2, "only indicated tabs render the gold dot");
  assert.match(html, /id="bank-panel"[^>]*role="tabpanel"[^>]*aria-labelledby="bank-tab-EUR:swift"/);
  assert.ok(html.includes("SWIFT fields"));
});

test("AttachedTabPanel CSS uses semantic tokens only and is imported by the design system", () => {
  const css = readFileSync(new URL("../src/styles/attached-tab-panel.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/, "no raw hex values");
  assert.match(css, /\.ds-attached-tabs__list\{[^}]*margin-bottom:-1px[^}]*overflow-x:auto/);
  assert.match(css, /\.ds-attached-tabs__dot\{[^}]*background:var\(--accent\)/);
  assert.match(readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8"), /@import "\.\/attached-tab-panel\.css";/);
  assert.ok(readFileSync(new URL("../src/stories/detail.stories.tsx", import.meta.url), "utf8").includes('name: "AttachedTabPanel"'));
});
