// SearchField `collapsible`: on narrow screens the navbar shows only a search icon button that opens the field.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SearchField } from "../src/components/search-field";

const render = (props: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(SearchField, { value: "", onChange: () => {}, label: "Go to page", ...props }));

test("collapsible adds an icon button named like the field, closed at first", () => {
  const html = render({ collapsible: true });
  assert.match(html, /data-collapsible=""/);
  assert.doesNotMatch(html, /data-open/);
  assert.match(html, /<button type="button" class="search-field__toggle app-icon-button" aria-label="Go to page" aria-expanded="false">/);
  assert.match(html, /<input[^>]*type="search"/, "the field stays in the page for the shortcut and wide screens");
});

test("without collapsible there is no toggle", () => {
  const html = render();
  assert.doesNotMatch(html, /search-field__toggle|data-collapsible/);
});

test("the CSS hides the toggle by default and shows only it at the navbar breakpoint", () => {
  const css = fs.readFileSync(new URL("../src/styles/search.css", import.meta.url), "utf8");
  assert.match(css, /\.search-field \.search-field__toggle\{display:none\}/);
  assert.match(css, /@media\(max-width:700px\)\{[^@]*\.search-field\[data-collapsible\]:not\(\[data-open\]\)>:not\(\.search-field__toggle\)\{display:none\}/);
});

test("maxLength limits the input, and a field without it has no limit (issue #642)", () => {
  assert.match(render({ maxLength: 100 }), /<input[^>]*maxLength="100"/);
  assert.doesNotMatch(render(), /maxLength/);
});
