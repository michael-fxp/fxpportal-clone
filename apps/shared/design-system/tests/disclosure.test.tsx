// Issue #656: Disclosure, the row that opens in place. Run with `pnpm test` in this package.
// No browser here: the markup of a closed and an open row, the controlled state, the notice under the row and the modal variant are checked; pressing the row is in the portal's
// DOM test (approval-review-dom-656) and the folding at each width is in the PR's QA evidence.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as ds from "../src/components";
import { Disclosure } from "../src/components/disclosure";

const form = h("form", { "aria-label": "Set a date" }, h("input", { name: "date" }), h("button", { type: "submit" }, "Save"));

test("exported from the package index, and the stylesheet is imported", () => {
  assert.ok("Disclosure" in ds);
  assert.match(readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8"), /@import "\.\/disclosure\.css";/);
});

test("closed by default: a heading with one button that says aria-expanded false, the title and the summary, and an empty hidden panel (no field, no tab stop, no form; Radix adds aria-controls once mounted)", () => {
  const html = renderToStaticMarkup(h(Disclosure, { title: "Set a new offer expiry", summary: "Open an expired offer again" }, form));
  assert.match(html, /^<section class="ds-disclosure" data-state="closed"><h3 class="ds-disclosure__heading"><button type="button" aria-expanded="false" data-state="closed" class="ds-disclosure__trigger">/);
  assert.match(html, /<span class="ds-disclosure__title">Set a new offer expiry<\/span><span class="ds-disclosure__summary">Open an expired offer again<\/span><svg[^>]*class="ds-disclosure__caret"[^>]*aria-hidden="true"/);
  assert.match(html, /<div data-state="closed" id="[^"]+" hidden="" class="ds-disclosure__panel"><\/div>/);
  assert.doesNotMatch(html, /<form|<input|Save/, "a closed form adds nothing to the page");
});

test("open: aria-expanded true and the panel holds the form; the heading level and the id are the caller's", () => {
  const html = renderToStaticMarkup(h(Disclosure, { title: "Invoices", headingLevel: 2, id: "invoices", defaultOpen: true }, form));
  assert.match(html, /^<section class="ds-disclosure" id="invoices" data-state="open"><h2 class="ds-disclosure__heading"><button[^>]*aria-expanded="true"/);
  assert.match(html, /<div data-state="open" id="[^"]+" class="ds-disclosure__panel"><form aria-label="Set a date">/);
  assert.doesNotMatch(html, /ds-disclosure__summary/, "no summary span without a summary");
});

test("controlled: `open` wins over `defaultOpen`, so a button elsewhere on the page can open the row", () => {
  assert.match(renderToStaticMarkup(h(Disclosure, { title: "T", open: true, defaultOpen: false }, form)), /aria-expanded="true"/);
  assert.match(renderToStaticMarkup(h(Disclosure, { title: "T", open: false, defaultOpen: true }, form)), /aria-expanded="false"/);
});

test("the notice sits under the row, open or closed, so a result stays under the row that caused it", () => {
  for (const defaultOpen of [false, true]) {
    const html = renderToStaticMarkup(h(Disclosure, { title: "T", defaultOpen, notice: h("p", { role: "status" }, "Saved") }, form));
    const at = (part: string) => html.indexOf(part);
    assert.ok(at("ds-disclosure__heading") < at('class="ds-disclosure__notice"') && at('class="ds-disclosure__notice"') < at("ds-disclosure__panel"), `the notice is between the row and the panel (open: ${defaultOpen})`);
    assert.ok(html.includes('<div class="ds-disclosure__notice"><p role="status">Saved</p></div>'));
  }
  assert.doesNotMatch(renderToStaticMarkup(h(Disclosure, { title: "T" }, form)), /ds-disclosure__notice/, "no notice, no wrapper");
});

test("modal presentation: the same row says it opens a dialog, shows an arrow, is its own variant, and renders no dialog until it is pressed", () => {
  const closed = renderToStaticMarkup(h(Disclosure, { title: "Change plan", summary: "Program, payment option or amounts", presentation: "modal" }, form));
  assert.match(closed, /^<section class="ds-disclosure ds-disclosure--modal" data-state="closed">/);
  assert.match(closed, /<button type="button" class="ds-disclosure__trigger" aria-haspopup="dialog" aria-expanded="false">/);
  assert.match(closed, /<svg[^>]*class="ds-disclosure__caret"/, "an arrow, not the chevron");
  assert.doesNotMatch(closed, /<form|role="dialog"/, "no dialog, no form while closed");
  const open = renderToStaticMarkup(h(Disclosure, { title: "Change plan", presentation: "modal", open: true, modalDescription: "Pick the new plan" }, form));
  assert.match(open, /data-state="open"/);
  assert.match(open, /aria-expanded="true"/);
});

test("two variants behind one name: `modalTitle` and `modalDescription` are for the modal only, the inline row refuses them by type", () => {
  // @ts-expect-error an inline row has no dialog, so it takes no dialog title
  h(Disclosure, { title: "T", modalTitle: "Not here" }, form);
  // @ts-expect-error nor a dialog description
  h(Disclosure, { title: "T", presentation: "inline", modalDescription: "Not here" }, form);
  assert.doesNotMatch(renderToStaticMarkup(h(Disclosure, { title: "T" }, form)), /ds-disclosure--modal|aria-haspopup/, "the inline row is not the dialog row");
});

test("the stylesheet: a rule line between stacked rows, a 48px row with a focus ring, a caret that turns only on the inline row and only where motion is allowed, and no summary under 480px", () => {
  const css = readFileSync(new URL("../src/styles/disclosure.css", import.meta.url), "utf8");
  assert.match(css, /\.ds-disclosure\+\.ds-disclosure\{border-top:var\(--ds-rule\)\}/);
  assert.match(css, /\.ds-disclosure__trigger\{[^}]*min-height:48px/);
  assert.match(css, /\.ds-disclosure__trigger:focus-visible\{outline:2px solid var\(--focus\)/);
  assert.match(css, /@media\(prefers-reduced-motion:no-preference\)\{\.ds-disclosure__caret\{transition:transform/);
  assert.match(css, /\.ds-disclosure:not\(\.ds-disclosure--modal\)\[data-state="open"\] \.ds-disclosure__caret\{transform:rotate\(180deg\)\}/, "the modal row's arrow does not turn when its dialog is open");
  assert.doesNotMatch(css, /(^|\n)\.ds-disclosure\[data-state="open"\] \.ds-disclosure__caret/);
  const phone = css.slice(css.indexOf("@media(max-width:480px)"));
  assert.match(phone, /\.ds-disclosure__summary\{position:absolute;width:1px;height:1px;[^}]*clip:rect\(0 0 0 0\)/, "on a phone the summary leaves the layout but stays for a screen reader");
  assert.doesNotMatch(phone, /display:none/);
});
