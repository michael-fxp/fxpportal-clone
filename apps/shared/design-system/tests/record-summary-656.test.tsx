// Issue #656: what the scannable review page added to RecordSummary, FactGrid, Card, CardZone and CardColumns. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as ds from "../src/components";
import { Card, CardColumns, CardZone } from "../src/components/surfaces";
import { FactGrid, RecordSummary } from "../src/components/record-summary";

const css = readFileSync(new URL("../src/styles/record-summary.css", import.meta.url), "utf8");
const facts = [{ label: "Amount due now", value: "€2,500.00" }, { label: "Offer expiry", value: "November 30, 2026" }];

test("exported from the package index", () => assert.ok("CardColumns" in ds));

test("FactGrid `action`: with stats it adds one last tile with a label and any content, in the normal type; without stats it adds nothing", () => {
  const tile = { label: "Next action", content: h("span", null, "A proof waits.", h("button", { type: "button" }, "Check the proof")) };
  const stats = renderToStaticMarkup(h(FactGrid, { fields: facts, variant: "stats", columns: 3, action: tile }));
  assert.match(stats, /<div class="ds-fact-grid__item ds-fact-grid__item--action"><dt>Next action<\/dt><dd><span>A proof waits\.<button type="button">Check the proof<\/button><\/span><\/dd><\/div><\/dl>$/);
  assert.equal(stats.match(/<dt>/g)?.length, 3, "two facts and the action, each label once");
  assert.doesNotMatch(renderToStaticMarkup(h(FactGrid, { fields: facts, action: tile })), /Next action|--action/, "only the stats variant has the tile");
  assert.doesNotMatch(renderToStaticMarkup(h(FactGrid, { fields: facts, variant: "stats" })), /--action/, "no action, no tile");
});

test("RecordSummary `lead`: sits between the note and the details row, and is absent without it", () => {
  const html = renderToStaticMarkup(h(RecordSummary, { title: "Ana Player", note: "Read only", lead: h("p", null, "The key facts"), details: [{ label: "Email", value: "ana@example.test" }] }, h("p", null, "A notice")));
  const order = ["ds-record-summary__note", '<div class="ds-record-summary__lead"><p>The key facts</p></div>', "ds-record-summary__details", "ds-record-summary__notices"].map(part => html.indexOf(part));
  assert.ok(order.every(at => at > 0), "every slot renders");
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "note, lead, details, notices");
  assert.doesNotMatch(renderToStaticMarkup(h(RecordSummary, { title: "Ana Player" })), /ds-record-summary__lead/);
});

test("Card `id` and CardZone `id`: the anchors a section link scrolls to; CardZone `titleHidden` keeps the title for screen readers only", () => {
  assert.match(renderToStaticMarkup(h(Card, { id: "review-proofs" }, "x")), /^<section id="review-proofs" class="form-card">x<\/section>$/);
  assert.match(renderToStaticMarkup(h(Card, null, "x")), /^<section class="form-card">x<\/section>$/, "no id, no attribute");
  const shown = renderToStaticMarkup(h(CardZone, { title: "Payment", id: "review-payment" }, "x"));
  assert.match(shown, /^<section id="review-payment" class="ds-card-zone" aria-labelledby="([^"]+)"><h2 id="\1" class="ds-card-zone__title">Payment<\/h2>x<\/section>$/);
  const hidden = renderToStaticMarkup(h(CardZone, { title: "Payment", titleHidden: true }, "x"));
  assert.match(hidden, /<h2 id="[^"]+" class="ds-card-zone__title sr-only">Payment<\/h2>/, "still the section's name for a screen reader");
});

test("CardColumns: a wrapper for cards side by side; a CSS grid that fits columns of 440px and stacks on a phone", () => {
  assert.equal(renderToStaticMarkup(h(CardColumns, { className: "x" }, h("i", null))), '<div class="ds-card-columns x"><i></i></div>');
  assert.match(css, /\.ds-card-columns\{display:grid;grid-template-columns:repeat\(auto-fit,minmax\(min\(100%,440px\),1fr\)\)/);
});

test("the stylesheet: the action tile is told apart by more than colour, a section lands below the sticky nav, and the lead has room", () => {
  assert.match(css, /\.ds-fact-grid__item--action\{[^}]*(background|border)/);
  assert.match(css, /\.ds-card-zone\{[^}]*scroll-margin-top:56px|\.ds-card-zone\{scroll-margin-top:56px\}/);
  assert.match(css, /\.ds-record-summary__lead\{/);
});
