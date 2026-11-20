// Markup checks for ShowMore. Run with `pnpm test` in this package. Measuring overflow needs a browser; the server render is the closed state with no toggle yet.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ShowMore } from "../src/components/show-more";

test("closed: all the content is in the DOM, cut to the given lines, with no toggle until a browser measures an overflow", () => {
  const html = renderToStaticMarkup(h(ShowMore, { lines: 3 }, "A long note"));
  assert.match(html, /^<div class="ds-show-more" data-state="closed">/);
  assert.ok(html.includes("--ds-show-more-lines:3") && html.includes("A long note"));
  assert.ok(!html.includes("<button"));
});

test("open: no line limit and a Show less button that controls the content", () => {
  const html = renderToStaticMarkup(h(ShowMore, { defaultOpen: true }, "A long note"));
  assert.match(html, /data-state="open"/);
  assert.ok(!html.includes("--ds-show-more-lines"));
  const button = html.match(/<button type="button" class="ds-show-more__toggle" aria-expanded="true" aria-controls="([^"]+)"/);
  assert.ok(button, html);
  assert.ok(html.includes(`id="${button[1]}"`) && html.includes("Show less"));
});

test("the styles clamp by line height, fade the cut, and use the focus token", () => {
  const css = readFileSync(new URL("../src/styles/show-more.css", import.meta.url), "utf8");
  assert.match(css, /max-height:calc\(var\(--ds-show-more-lines,4\) \* 1lh\)/);
  assert.match(css, /mask-image:linear-gradient/);
  assert.match(css, /\.ds-show-more__toggle:focus-visible\{outline:2px solid var\(--focus\)/);
  assert.match(readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8"), /@import "\.\/show-more\.css";/);
});
