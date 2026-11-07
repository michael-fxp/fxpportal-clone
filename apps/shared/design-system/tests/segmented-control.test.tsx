// The segmented control's thumb follows the chosen option and is left out when nothing is chosen.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SegmentedControl } from "../src/components/controls";

const options = [{ value: "a", label: "Option 1" }, { value: "b", label: "Option 2" }, { value: "c", label: "Option 3" }] as const;
const render = (value: "a" | "b" | "c" | "", disabled = false) => renderToStaticMarkup(createElement(SegmentedControl<"a" | "b" | "c">, { label: "Choice", options, value, disabled, onChange: () => undefined }));

test("the thumb is positioned on the chosen option and only that option is pressed", () => {
  const html = render("b");
  assert.match(html, /--segments:3/);
  assert.match(html, /--selected:1/);
  assert.match(html, /class="ds-segmented__thumb"/);
  assert.equal(html.match(/aria-pressed="true"/g)?.length, 1);
  assert.match(html, /aria-pressed="true"[^>]*>Option 2</);
});

test("no thumb is drawn when nothing is chosen", () => {
  const html = render("");
  assert.doesNotMatch(html, /ds-segmented__thumb/);
  assert.doesNotMatch(html, /aria-pressed="true"/);
});

test("a disabled control dims the thumb and disables every option", () => {
  const html = render("a", true);
  assert.match(html, /class="ds-segmented__thumb" data-disabled="true"/);
  assert.equal(html.match(/<button[^>]* disabled=""/g)?.length, options.length);
});
