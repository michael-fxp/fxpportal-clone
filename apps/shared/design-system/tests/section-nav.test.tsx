// Issue #656: SectionNav, the sticky links to the sections of one page. Run with `pnpm test` in this package.
// No browser here: which section is current for a set of positions (the pure part the scroll handler uses), the markup, and the CSS that makes it stick are checked.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as ds from "../src/components";
import { SectionNav, currentSection } from "../src/components/section-nav";

const items = [{ id: "review-payment", label: "Payment" }, { id: "review-player", label: "Player" }, { id: "review-activity", label: "Activity" }];

test("exported from the package index, and the stylesheet is imported", () => {
  for (const name of ["SectionNav", "currentSection"]) assert.ok(name in ds, name);
  assert.match(readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8"), /@import "\.\/section-nav\.css";/);
});

test("currentSection: the last section whose top has passed the line; the first before any has", () => {
  const tops = (...values: number[]) => values.map((top, at) => ({ id: items[at]!.id, top }));
  assert.equal(currentSection(tops(400, 900, 1500), 300), "review-payment", "nothing has passed the line yet: the first");
  assert.equal(currentSection(tops(-200, 250, 900), 300), "review-player");
  assert.equal(currentSection(tops(-1200, -600, 100), 300), "review-activity");
  assert.equal(currentSection(tops(0, 300, 301), 300), "review-player", "a top exactly on the line has passed it");
  assert.equal(currentSection([], 300), undefined, "no sections, no current one");
  assert.equal(currentSection([{ id: "a", top: Infinity }, { id: "b", top: Infinity }], 300), "a", "sections not on the page (no element) never become current");
});

test("the markup: a labelled nav of anchor links to the section ids, the first marked as the current location", () => {
  const html = renderToStaticMarkup(h(SectionNav, { items, label: "Sections" }));
  assert.match(html, /^<nav class="ds-section-nav" aria-label="Sections">/);
  assert.equal(html.match(/<a /g)?.length, 3);
  assert.match(html, /<a href="#review-payment" class="ds-section-nav__link" aria-current="location">Payment<\/a><a href="#review-player" class="ds-section-nav__link">Player<\/a><a href="#review-activity" class="ds-section-nav__link">Activity<\/a>/);
  assert.match(renderToStaticMarkup(h(SectionNav, { items })), /aria-label="On this page"/, "a default label");
});

test("the effect follows the ids, not the array: a new `items` array with the same ids does not rebind the scroll listeners; the click focuses the section", () => {
  const source = readFileSync(new URL("../src/components/section-nav.tsx", import.meta.url), "utf8");
  assert.match(source, /const ids = items\.map\(item => item\.id\)\.join\(" "\);/);
  assert.match(source, /\}, \[ids\]\);/, "the effect depends on the joined ids");
  assert.doesNotMatch(source, /\}, \[items\]\);/);
  assert.match(source, /focusRegion\(target\)/, "focus goes to the section after the scroll");
});

test("the stylesheet: sticks to the top, scrolls sideways when the links do not fit, marks the current link by more than colour, and frees the app shell's overflow so sticky works", () => {
  const css = readFileSync(new URL("../src/styles/section-nav.css", import.meta.url), "utf8");
  assert.match(css, /\.ds-section-nav\{position:sticky;top:var\(--ds-section-nav-top,0\)[^}]*overflow-x:auto/);
  assert.match(css, /\.ds-section-nav__link\[aria-current\]\{border-bottom-color:[^;]+;color:var\(--ink\);font-weight:600\}/, "the current link is underlined and heavier, not only a different colour");
  assert.match(css, /\.ds-section-nav__link:focus-visible\{outline:2px solid var\(--focus\)/);
  assert.match(css, /\.app-content:has\(\.ds-section-nav\)\{overflow:clip\}/);
  assert.match(css, /background:var\(--canvas\)/, "the page's own colour behind the sticky links, not an undefined variable");
  assert.doesNotMatch(css, /var\(--bg[,)]/);
  assert.match(css, /:root\{--ds-section-nav-offset:56px\}/, "the one scroll offset");
  assert.match(css, /\.ds-card-zone\[id\]\{scroll-margin-top:var\(--ds-section-nav-offset\)\}/);
  assert.match(css, /\.app-content:has\(\.ds-section-nav\) \[id\]\[tabindex="-1"\]:focus\{outline:none\}/, "no ring around a whole section that took focus by script");
});
