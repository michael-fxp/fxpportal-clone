// Markup checks for TextareaField's `bare` mode (plan 0047). Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FormField, TextareaField } from "../src/components/field";

test("bare renders a plain block: no .field box, the textarea carries the border class, the counter follows it", () => {
  const html = renderToStaticMarkup(createElement(TextareaField, { bare: true, name: "notes", maxLength: 1000, defaultValue: "abc" }));
  assert.match(html, /^<div class="textarea-bare"><textarea class="textarea-bare__box" rows="1" maxLength="1000" name="notes">abc<\/textarea><span class="counter">3\/1000<\/span><\/div>$/);
  assert.doesNotMatch(html, /class="field|<label/);
});

test("bare without maxLength has no counter, and keeps invalid, state and className", () => {
  const html = renderToStaticMarkup(createElement(TextareaField, { bare: true, invalid: true, state: "focus", className: "wide" }));
  assert.equal(html, '<div class="textarea-bare wide"><textarea class="textarea-bare__box is-focus" rows="1" aria-invalid="true"></textarea></div>');
});

test("bare passes the id of FormField to the textarea so its label focuses it", () => {
  const html = renderToStaticMarkup(createElement(FormField, { label: "Note" }, createElement(TextareaField, { bare: true, maxLength: 10 })));
  const id = /<label for="([^"]+)">Note<\/label>/.exec(html)?.[1];
  assert.ok(id);
  assert.match(html, new RegExp(`<textarea[^>]* id="${id}"`));
});

test("the default mode keeps the .field label box with the counter inside", () => {
  const html = renderToStaticMarkup(createElement(TextareaField, { maxLength: 200, defaultValue: "hi", invalid: true }));
  assert.equal(html, '<label class="field textarea-wrap is-error"><textarea rows="1" maxLength="200" aria-invalid="true">hi</textarea><span class="counter">2/200</span></label>');
});
