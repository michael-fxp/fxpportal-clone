// Markup checks for StartChoice (issue #235). Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StartChoice } from "../src/components/start-choice";

const options = [{ value: "upload", title: "Upload my CV", description: "We fill in what we can read.", icon: "upload" as const }, { value: "blank", title: "Start blank" }];

test("the choice is a labelled group of non-submitting buttons, one per option", () => {
  const html = renderToStaticMarkup(h(StartChoice, { label: "How to start your CV", options, onChoose: () => undefined }));
  assert.match(html, /^<div role="group" aria-label="How to start your CV" class="ds-start-choice">/);
  assert.equal(html.match(/<button type="button" class="ds-start-choice__option"/g)?.length, 2);
  assert.match(html, /Upload my CV<\/span><span class="ds-start-choice__description">We fill in what we can read\.<\/span>/);
});

test("an option's icon is the design-system Phosphor icon, hidden from screen readers; no icon renders no icon box", () => {
  const html = renderToStaticMarkup(h(StartChoice, { label: "Start", options, onChoose: () => undefined }));
  assert.equal(html.match(/ds-start-choice__icon/g)?.length, 1);
  assert.match(html, /<span class="ds-start-choice__icon"><svg[^>]*aria-hidden="true"/);
});

test("a disabled option is a disabled button", () => {
  const html = renderToStaticMarkup(h(StartChoice, { label: "Start", options: [{ ...options[1], disabled: true }], onChoose: () => undefined }));
  assert.match(html, /<button type="button" class="ds-start-choice__option" disabled="">/);
});
