// Issue #540 (PRD #535, decision 7): PanelTabs with `lazy` renders only the chosen panel's content (the others mount when their tab opens), and a tab count can stream in
// (`countSlot`) inside a pill that holds its place. Markup checks (no DOM here).
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PanelTabs, Skeleton } from "../src/components";

const panels = [
  { value: "first", label: "First", content: h("p", null, "first content") },
  { value: "second", label: "Second", content: h("p", null, "second content"), countSlot: h(Skeleton, { width: "1.2em", height: 10 }) },
  { value: "third", label: "Third", content: h("p", null, "third content"), count: 4, countLabel: "4 items" },
];
const html = (props: Partial<Parameters<typeof PanelTabs>[0]> = {}) => renderToStaticMarkup(h(PanelTabs, { panels, ...props }));

test("without lazy, every panel is rendered and only the chosen one is shown", () => {
  const markup = html();
  for (const text of ["first content", "second content", "third content"]) assert.match(markup, new RegExp(text));
  assert.equal(markup.match(/role="tabpanel"[^>]* hidden=""/g)?.length, 2);
});

test("with lazy, only the chosen panel's content is rendered; every tab and panel frame stays", () => {
  const markup = html({ lazy: true, initial: "second" });
  assert.match(markup, /second content/);
  assert.doesNotMatch(markup, /first content|third content/);
  assert.equal(markup.match(/role="tab"/g)?.length, 3);
  assert.equal(markup.match(/role="tabpanel"/g)?.length, 3);
});

test("with lazy and no known tab chosen, the first panel renders", () => {
  const markup = html({ lazy: true, initial: "nope" });
  assert.match(markup, /first content/);
  assert.doesNotMatch(markup, /second content|third content/);
});

test("countSlot: the streamed count sits in a pill screen readers read with the label; count keeps its own aria-label", () => {
  const markup = html();
  assert.match(markup, /Second<span class="tab__count tab__count--slot"><span aria-hidden="true" class="ds-skeleton-shape"/);
  assert.doesNotMatch(markup, /aria-label="Second/);
  assert.match(markup, /aria-label="Third, 4 items"[^>]*>Third<span class="tab__count" aria-hidden="true">4<\/span>/);
  assert.match(html({ panels: [{ value: "a", label: "A", content: null, countSlot: 7 }] }), />A<span class="tab__count tab__count--slot">7<\/span>/);
});

test("controlled (issue #862): the page's `active` tab is shown, also over `initial`", () => {
  const second = html({ lazy: true, active: "second", onChange: () => undefined });
  assert.match(second, /second content/);
  assert.doesNotMatch(second, /first content/);
  assert.match(second, /aria-selected="true"[^>]*>Second/);
  assert.match(html({ lazy: true, initial: "first", active: "third", onChange: () => undefined }), /third content/);
});
