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

test("inside a FormField the default mode drops its outer box, so the textarea has one border and the counter sits below", async () => {
  const { readFileSync } = await import("node:fs");
  const html = renderToStaticMarkup(createElement(FormField, { label: "What is missing" }, createElement(TextareaField, { maxLength: 1000 })));
  assert.match(html, /<div class="wizard-field"><label[^>]*>What is missing<\/label><label class="field textarea-wrap">/, "the .field box is a direct child of .wizard-field");
  const css = readFileSync(new URL("../src/styles/onboarding.css", import.meta.url), "utf8");
  assert.ok(css.includes(".wizard-field>.field.textarea-wrap,.wizard-field>.field.textarea-wrap:is(:hover,:focus-within,.is-hover,.is-focus,.is-error){padding:0;border:0;border-radius:0;background:transparent;box-shadow:none}"));
  assert.ok(css.includes(".wizard-field>.field.textarea-wrap>.counter{margin-top:6px"));
});

test("the counter follows a controlled value set without typing (plan 0087 chips)", () => {
  assert.match(renderToStaticMarkup(createElement(TextareaField, { value: "abc", maxLength: 10, onChange: () => undefined })), />3\/10</);
});

test("softMax (issue #365): counts the trimmed text as \"n / max\", never blocks typing, and marks a count over the target", () => {
  const under = renderToStaticMarkup(createElement(TextareaField, { name: "aboutMe", softMax: 400, value: "  abc  ", onChange: () => undefined }));
  assert.match(under, /<span class="counter">3 \/ 400<\/span>/);
  assert.doesNotMatch(under, /maxLength|maxlength/, "no hard limit unless maxLength is set");
  const over = renderToStaticMarkup(createElement(TextareaField, { name: "aboutMe", softMax: 400, maxLength: 3000, value: "x".repeat(401), onChange: () => undefined }));
  assert.match(over, /<span class="counter is-over">401 \/ 400<\/span>/);
  assert.match(over, /maxLength="3000"/);
});

test("FormField labelAside aligns right-hand metadata (such as a character counter) on the label row without wrapping when omitted", () => {
  const withAside = renderToStaticMarkup(createElement(FormField, { label: "Letter opening", required: true, labelAside: "0/1200" }, createElement(TextareaField, { bare: true, counter: false, maxLength: 1200 })));
  assert.match(withAside, /<div class="wizard-field__head"><label[^>]*>Letter opening \*<\/label><span class="wizard-field__aside">0\/1200<\/span><\/div>/);
  assert.doesNotMatch(withAside, /class="counter"/);
  const plain = renderToStaticMarkup(createElement(FormField, { label: "Note" }, createElement(TextareaField, { bare: true, maxLength: 10 })));
  assert.doesNotMatch(plain, /wizard-field__head|wizard-field__aside/);
});
