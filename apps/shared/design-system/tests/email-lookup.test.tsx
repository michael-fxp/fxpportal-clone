// EmailLookupField markup and the arrow-key stepping. Run with `pnpm test` in this package (uses the local tsx).
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EmailLookupField, stepActive } from "../src/components/email-lookup-field";

const matches = [{ id: "c1", name: "Jane Doe", email: "jane.doe@example.com" }];
const field = (props: Partial<Parameters<typeof EmailLookupField>[0]> = {}) =>
  renderToStaticMarkup(createElement(EmailLookupField, { value: "jane@example.com", onChange: () => undefined, matches, onSelectMatch: () => undefined, ...props }));

test("email lookup: a combobox with the form's id, email type and the aria attributes it was given", () => {
  const html = field({ id: "player-email", "aria-invalid": true, "aria-describedby": "player-email-help", required: true });
  assert.match(html, /<input[^>]*id="player-email"/);
  assert.match(html, /<input[^>]*type="email"/);
  assert.match(html, /<input[^>]*role="combobox"/);
  assert.match(html, /<input[^>]*aria-expanded="false"/, "closed until the field has focus");
  assert.match(html, /<input[^>]*aria-controls="player-email-matches"/);
  assert.match(html, /<input[^>]*aria-invalid="true"/);
  assert.match(html, /<input[^>]*aria-describedby="player-email-help"/);
  assert.match(html, /<input[^>]*required/);
});

test("email lookup: type text makes a name field that looks contacts up the same way, with the browser's autocomplete off", () => {
  const html = field({ type: "text", id: "first-name", name: "firstName" });
  assert.match(html, /<input[^>]*type="text"/);
  assert.match(html, /<input[^>]*autoComplete="off"/);
  assert.match(html, /<input[^>]*role="combobox"/);
  assert.match(html, /<input[^>]*aria-controls="first-name-matches"/);
  assert.match(field({ type: "text", autoComplete: "given-name" }), /<input[^>]*autoComplete="given-name"/, "the caller can still name the autofill purpose");
  assert.match(field(), /<input[^>]*autoComplete="email"/, "an email field keeps the email autofill");
});

test("email lookup: the list is not rendered until the field is focused, so the markup has no options", () => {
  const html = field();
  assert.doesNotMatch(html, /role="listbox"/);
  assert.doesNotMatch(html, /Jane Doe/, "matches are not in the markup until the list opens");
});

test("email lookup: the value is shown and the wrapper carries the class", () => {
  const html = field({ value: "jane@example.com", className: "wide" });
  assert.match(html, /value="jane@example.com"/);
  assert.match(html, /class="email-lookup wide"/);
});

test("stepActive moves down and up, wrapping at both ends, and ignores other keys", () => {
  assert.equal(stepActive(-1, "ArrowDown", 3), 0, "the first arrow press lands on the first row");
  assert.equal(stepActive(0, "ArrowDown", 3), 1);
  assert.equal(stepActive(2, "ArrowDown", 3), 0, "wraps to the top");
  assert.equal(stepActive(-1, "ArrowUp", 3), 2, "wraps to the bottom from nothing selected");
  assert.equal(stepActive(0, "ArrowUp", 3), 2, "wraps to the bottom from the top");
  assert.equal(stepActive(1, "ArrowUp", 3), 0);
  assert.equal(stepActive(0, "Enter", 3), undefined, "other keys are not handled here");
  assert.equal(stepActive(0, "ArrowDown", 0), undefined, "an empty list has no rows to step to");
});
