// Issue #543: RecordSummary, FactGrid, CardZone and the CardHeader count (Approval Details redesign). Run with `pnpm test` in this package.
// No browser here: the markup, the slots' order and the CSS rules for the phone bar and the grid columns are checked; the layout at each width is in the PR's QA evidence.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as ds from "../src/components";
import { CardHeader, CardZone } from "../src/components/surfaces";
import { FactGrid, RecordSummary } from "../src/components/record-summary";

const css = readFileSync(new URL("../src/styles/record-summary.css", import.meta.url), "utf8");

test("exported from the package index, and the stylesheet is imported", () => {
  for (const name of ["RecordSummary", "FactGrid", "CardZone", "CardHeader"]) assert.ok(name in ds, name);
  assert.match(readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8"), /@import "\.\/record-summary\.css";/);
});

test("the summary card: avatar, the title as the h1 that names the section, the badge and chip, the actions group, then the notice under it, the note, the details and the notices", () => {
  const html = renderToStaticMarkup(h(RecordSummary, {
    title: "Ana Player", badge: h("span", { className: "badge" }, "Pending"), aside: h("button", { type: "button" }, "Chip"),
    actions: h("button", { type: "button", className: "btn" }, "Approve"), actionsNotice: h("p", null, "Done"), note: "Read only",
    details: [{ label: "Registration ID", value: "FXP-0A1B2C3D", figure: true }, { label: "Email", value: "", icon: "mail" }],
  }, h("p", null, "A notice")));
  assert.match(html, /^<section class="form-card ds-record-summary" aria-labelledby="([^"]+)"><div class="ds-record-summary__head"><span class="ds-avatar ds-avatar--lg ds-record-summary__avatar" data-tone="1" aria-hidden="true">AP<\/span>/);
  const id = html.match(/aria-labelledby="([^"]+)"/)![1];
  assert.match(html, new RegExp(`<h1 id="${id}" class="ds-record-summary__title">Ana Player</h1><div class="ds-record-summary__chips"><span class="badge">Pending</span><button type="button">Chip</button></div>`));
  assert.match(html, /<div role="group" aria-label="Actions" class="ds-record-summary__actions ds-record-summary__actions--sticky"><button type="button" class="btn">Approve<\/button><\/div>/);
  const order = ["ds-record-summary__actions", "ds-record-summary__notice\"", "ds-record-summary__note", "ds-record-summary__details", "ds-record-summary__notices"].map(part => html.indexOf(part));
  assert.ok(order.every(at => at > 0), "every slot renders");
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "the notice sits right under the actions; the notices close the card");
  assert.match(html, /<dl class="ds-fact-grid ds-fact-grid--5 ds-record-summary__details" aria-label="Details"><div class="ds-fact-grid__item"><dt>Registration ID<\/dt><dd class="fxp-figure">FXP-0A1B2C3D<\/dd><\/div>/);
  assert.match(html, /<dt>Email<\/dt><dd><svg[^>]*>[\s\S]*?<\/svg><span class="ds-fact-grid__empty">\u2014<\/span><\/dd>/, "an empty value shows a dash after its icon");
});

test("with nothing optional the card is the head alone: no actions group (so no phone bar), no note, no details row", () => {
  const html = renderToStaticMarkup(h(RecordSummary, { title: "Ana Player", titleAs: "h2", stickyActions: false, actions: h("span", null, "x") }));
  assert.match(html, /<h2 [^>]*class="ds-record-summary__title">Ana Player<\/h2>/);
  assert.match(html, /class="ds-record-summary__actions"/, "not sticky when asked");
  const bare = renderToStaticMarkup(h(RecordSummary, { title: "Ana Player" }));
  assert.doesNotMatch(bare, /__actions|__note|__details|__notices|__chips/);
});

test("the phone layout: under 640px the sticky actions are fixed to the bottom and the page keeps room for them; the grids are 1, 2 and 3 or 5 columns", () => {
  const phone = css.slice(css.indexOf("@media(max-width:639px){"));
  assert.match(phone, /\.ds-record-summary__actions--sticky\{position:fixed;right:0;bottom:0;left:0;z-index:30;/);
  assert.match(phone, /body:has\(\.ds-record-summary__actions--sticky\)\{padding-bottom:/);
  assert.match(css, /\.ds-fact-grid\{display:grid;grid-template-columns:minmax\(0,1fr\);/);
  assert.match(css, /@media\(min-width:640px\)\{\.ds-fact-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}\}/);
  assert.match(css, /@media\(min-width:1024px\)\{\.ds-fact-grid--3\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}\.ds-fact-grid--5\{grid-template-columns:repeat\(5,minmax\(0,1fr\)\)\}\}/);
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ""), /#[0-9a-fA-F]{3,8}\b/, "tokens only, no hex colours");
});

test("FactGrid stats, CardZone and the CardHeader count", () => {
  assert.match(renderToStaticMarkup(h(FactGrid, { fields: [{ label: "Verified", value: "€1.00" }], variant: "stats" })), /^<dl class="ds-fact-grid ds-fact-grid--3 ds-fact-grid--stats">/);
  const zone = renderToStaticMarkup(h(CardZone, { title: "Needs action" }, h("p", null, "card")));
  assert.match(zone, /^<section class="ds-card-zone" aria-labelledby="([^"]+)"><h2 id="\1" class="ds-card-zone__title">Needs action<\/h2><p>card<\/p><\/section>$/);
  assert.equal(renderToStaticMarkup(h(CardHeader, { title: "Payments" })), '<div class="ds-card-header"><h2 class="section-title">Payments</h2></div>', "unchanged without a count or badge");
  assert.equal(renderToStaticMarkup(h(CardHeader, { title: "Activity history", count: 4 })), '<div class="ds-card-header"><div class="ds-card-header__title"><h2 class="section-title">Activity history</h2><span class="ds-card-header__count">4</span></div></div>');
  assert.match(renderToStaticMarkup(h(CardHeader, { title: "Payments", badge: h("span", null, "Paid") }, h("button", null, "Edit"))), /<div class="ds-card-header__title"><h2 class="section-title">Payments<\/h2><span>Paid<\/span><\/div><div class="ds-card-header__actions"><button>Edit<\/button><\/div>/);
});
