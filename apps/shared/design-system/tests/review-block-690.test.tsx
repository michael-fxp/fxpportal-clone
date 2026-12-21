// Issue #690: the pieces of the Player Review page (ReviewBlock, ReviewColumns, ReviewFormFoot, PaymentRow, LockedRates, StatusLine) and what FactGrid and SectionNav gained for it. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as ds from "../src/components";
import { FactGrid } from "../src/components/record-summary";
import { LockedRates, PaymentRow, ReviewBlock, ReviewColumns, ReviewFormFoot, StatusLine } from "../src/components/review-block";
import { SectionNav } from "../src/components/section-nav";

const css = readFileSync(new URL("../src/styles/review-block.css", import.meta.url), "utf8");
const render = (node: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(node);

test("exported from the package index, and the stylesheet is imported", () => {
  for (const name of ["ReviewBlock", "ReviewColumns", "ReviewFormFoot", "PaymentRow", "LockedRates", "StatusLine"]) assert.ok(name in ds, name);
  assert.match(readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8"), /@import "\.\/review-block\.css";/);
});

test("ReviewBlock: a section named by its title, the status pill beside it, then the body; with no actions and no notice there is no foot", () => {
  const html = render(h(ReviewBlock, { id: "review-proofs", title: "Proofs & Payments", status: { label: "Needs action", tone: "warning" } }, h("p", null, "Body")));
  assert.match(html, /^<section id="review-proofs" class="form-card ds-review-block" aria-labelledby="([^"]+)"><header class="ds-review-block__head"><h2 id="\1" class="ds-review-block__title">Proofs &amp; Payments<\/h2><span class="fxp-status[^"]*">Needs action<\/span><\/header><div class="ds-review-block__body"><p>Body<\/p><\/div><\/section>$/);
  assert.doesNotMatch(html, /ds-review-block__foot/);
  assert.doesNotMatch(render(h(ReviewBlock, { title: "Logins" }, "x")), /fxp-status|id="review/, "no pill and no anchor without them");
  assert.match(render(h(ReviewBlock, { title: "Logins", headingLevel: 3 }, "x")), /<h3 id="[^"]+" class="ds-review-block__title">Logins<\/h3>/);
});

test("ReviewBlock: the actions sit bottom right and the notice under them, in one foot; a notice alone still gets the foot", () => {
  const both = render(h(ReviewBlock, { title: "Card link", actions: h("button", { type: "button" }, "Return to bank transfer"), notice: h("p", { role: "alert" }, "Saved") }, "x"));
  assert.match(both, /<div class="ds-review-block__foot"><div class="ds-review-block__actions"><button type="button">Return to bank transfer<\/button><\/div><p role="alert">Saved<\/p><\/div><\/section>$/, "actions first, the notice under them");
  assert.match(render(h(ReviewBlock, { title: "Card link", notice: h("p", null, "Saved") })), /<div class="ds-review-block__foot"><p>Saved<\/p><\/div>/);
  assert.match(css, /\.ds-review-block__actions\{[^}]*justify-content:flex-end/, "bottom right");
});

test("ReviewColumns: the start pane and the end pane, side by side from 900px", () => {
  assert.equal(render(h(ReviewColumns, { start: h("i", null, "a"), end: h("b", null, "b") })), '<div class="ds-review-columns"><div class="ds-review-columns__start"><i>a</i></div><div class="ds-review-columns__end"><b>b</b></div></div>');
  assert.match(css, /@media\(min-width:900px\)\{\.ds-review-columns\{grid-template-columns:minmax\(0,5fr\) minmax\(0,7fr\)\}\}/);
});

test("ReviewFormFoot: the note at the left, the buttons at the right, the notice under both, never beside the button", () => {
  const html = render(h(ReviewFormFoot, { note: "Locked quote due now: €2,500.00", notice: h("p", { role: "alert" }, "Saved") }, h("button", { type: "submit" }, "Funds Received")));
  assert.equal(html, '<div class="ds-review-form-foot"><div class="ds-review-form-foot__row"><p class="ds-review-form-foot__note">Locked quote due now: €2,500.00</p><div class="ds-review-form-foot__actions"><button type="submit">Funds Received</button></div></div><p role="alert">Saved</p></div>');
  assert.doesNotMatch(render(h(ReviewFormFoot, null, "x")), /__note|role="alert"/, "no note and no notice, none drawn");
});

test("PaymentRow: the title with its muted line, the method as a pill, the facts as label over value, the notes, then the actions", () => {
  const html = render(h(PaymentRow, { title: "First payment", meta: "Proof uploaded Dec 21 · Checked Dec 21", method: "Bank transfer", facts: [{ label: "Declared", value: "€2,500.00", figure: true }, { label: "Channel", value: "Airwallex" }], actions: h("button", { type: "button" }, "Open proof") }, h("p", null, "A note")));
  assert.match(html, /^<article class="ds-payment-row"><div class="ds-payment-row__head"><div class="ds-payment-row__heading"><p class="ds-payment-row__title">First payment<\/p><p class="ds-payment-row__meta">Proof uploaded Dec 21 · Checked Dec 21<\/p><\/div><span class="fxp-status[^"]*">Bank transfer<\/span><\/div>/);
  assert.match(html, /<dl class="ds-payment-row__facts"><div><dt>Declared<\/dt><dd class="fxp-figure">€2,500\.00<\/dd><\/div><div><dt>Channel<\/dt><dd>Airwallex<\/dd><\/div><\/dl><p>A note<\/p><div class="ds-payment-row__actions"><button type="button">Open proof<\/button><\/div><\/article>$/);
  const bare = render(h(PaymentRow, { title: "Player · welcome" }));
  assert.doesNotMatch(bare, /__meta|fxp-status|<dl|__actions/, "only what was given is drawn");
  assert.match(render(h(PaymentRow, { title: "Rejected", tone: "muted" })), /class="ds-payment-row ds-payment-row--muted"/, "a part that no longer counts is greyed");
});

test("LockedRates: the unit and the time and source over one cell per currency; no rates says so", () => {
  const html = render(h(LockedRates, { rates: [{ currency: "GBP", value: "0.84" }, { currency: "USD", value: "1.08", fixed: true }], meta: "Dec 21, 2026, 6:38 PM · Airwallex" }));
  assert.match(html, /<span>Locked rates<\/span> <span class="ds-locked-rates__unit">\(per 1 EUR\)<\/span><\/p><p class="ds-locked-rates__meta">Dec 21, 2026, 6:38 PM · Airwallex<\/p>/);
  assert.match(html, /<ul class="ds-locked-rates__list" aria-labelledby="([^"]+)"><li><span class="ds-locked-rates__code">GBP<\/span><strong class="fxp-figure">0\.84<\/strong><\/li><li><span class="ds-locked-rates__code">USD<\/span><strong class="fxp-figure">1\.08<\/strong><span class="ds-locked-rates__fixed">fixed<\/span><\/li><\/ul>/);
  assert.match(html, /<p id="([^"]+)" class="ds-locked-rates__title">/, "the list is named by the title");
  const empty = render(h(LockedRates, { rates: [] }));
  assert.match(empty, /<p class="ds-locked-rates__empty">EUR only<\/p>/);
  assert.doesNotMatch(empty, /<ul|__meta/);
  assert.match(render(h(LockedRates, { rates: [], emptyText: "No rates" })), />No rates</);
});

test("StatusLine: a status message with an icon; the words carry the meaning", () => {
  const html = render(h(StatusLine, null, "Saved · Funds received. The player is in."));
  assert.match(html, /^<p class="ds-status-line ds-status-line--success" role="status"><svg[^>]*>[\s\S]*<\/svg><span>Saved · Funds received\. The player is in\.<\/span><\/p>$/);
  assert.match(render(h(StatusLine, { tone: "neutral" }, "x")), /ds-status-line--neutral/);
});

test("FactGrid `hint`: one muted line under the value, in the same cell; `columns={2}` is a grid of its own", () => {
  const html = render(h(FactGrid, { columns: 2, fields: [{ label: "Offer expiry", value: "Wed, Dec 23, 2026 · 23:59", hint: "Asia/Nicosia" }, { label: "Country", value: "Cyprus" }] }));
  assert.match(html, /<dl class="ds-fact-grid ds-fact-grid--2">/);
  assert.match(html, /<dt>Offer expiry<\/dt><dd>Wed, Dec 23, 2026 · 23:59<span class="ds-fact-grid__hint">Asia\/Nicosia<\/span><\/dd>/);
  assert.doesNotMatch(html, /Cyprus<span/, "no hint, none drawn");
  // Two columns is the grid's own width from 640px (only 3 and 5 widen at 1024px), so the class needs no rule of its own.
  const rules = readFileSync(new URL("../src/styles/record-summary.css", import.meta.url), "utf8");
  assert.match(rules, /@media\(min-width:640px\)\{\.ds-fact-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}\}/);
  assert.doesNotMatch(rules, /\.ds-fact-grid--2\b/);
});

test("FactGrid `action.tone`: done is the neutral tile in green with the words, wait and act keep the gold tile", () => {
  const tile = (tone?: "act" | "wait" | "done") => render(h(FactGrid, { variant: "stats", fields: [{ label: "Paid in full", value: "€2,500.00" }], action: { label: "Next action", tone, content: "Paid in full. Nothing left to do here." } }));
  assert.match(tile("done"), /<div class="ds-fact-grid__item ds-fact-grid__item--action ds-fact-grid__item--done"><dt>Next action<\/dt><dd>Paid in full\. Nothing left to do here\.<\/dd>/);
  for (const tone of ["act", "wait", undefined] as const) assert.doesNotMatch(tile(tone), /--done/, String(tone));
});

test("SectionNav `count`: a figure after the label (the number of events under Activity); an item without one has none", () => {
  const html = render(h(SectionNav, { items: [{ id: "review-payment", label: "Payment" }, { id: "review-activity", label: "Activity", count: 14 }], label: "Sections" }));
  assert.match(html, /<a href="#review-payment" class="ds-section-nav__link" aria-current="location">Payment<\/a>/, "no count, nothing after the label");
  assert.match(html, /<a href="#review-activity" class="ds-section-nav__link">Activity<span class="ds-section-nav__count">14<\/span><\/a>/);
  assert.match(render(h(SectionNav, { items: [{ id: "a", label: "A", count: 0 }] })), /<span class="ds-section-nav__count">0<\/span>/, "a zero is a figure too");
});
