// Issue #505: StatBand stays a <dl> of counts; with onSelect on the items it is a named group of toggle buttons (aria-pressed on the selected one).
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StatBand } from "../src/components/widgets";

test("without onSelect: a description list, no buttons", () => {
  const html = renderToStaticMarkup(createElement(StatBand, { items: [{ label: "Activated", value: "2 of 5 finished" }] }));
  assert.match(html, /^<dl class="ds-stat-band"><div><dt>Activated<\/dt><dd>2 of 5 finished<\/dd><\/div><\/dl>$/);
  assert.doesNotMatch(html, /<button/);
});

test("with onSelect: a named group of buttons, only the selected one pressed, each named by its label and value", () => {
  const picked: string[] = [];
  const items = ["CV", "Video"].map((label, index) => ({ label, value: String(index + 3), selected: index === 1, onSelect: () => picked.push(label) }));
  const html = renderToStaticMarkup(createElement(StatBand, { items, label: "Readiness counts" }));
  assert.match(html, /^<div class="ds-stat-band ds-stat-band--select" role="group" aria-label="Readiness counts">/);
  assert.equal(html.match(/<button type="button"/g)?.length, 2);
  assert.match(html, /aria-pressed="false"><span class="ds-stat-band__label">CV<\/span><strong class="ds-stat-band__value">3<\/strong>/);
  assert.match(html, /aria-pressed="true"><span class="ds-stat-band__label">Video<\/span><strong class="ds-stat-band__value">4<\/strong>/);
  const band = StatBand({ items, label: "Readiness counts" }) as unknown as { props: { children: { props: { onClick: () => void } }[] } };
  band.props.children[0].props.onClick();
  assert.deepEqual(picked, ["CV"]);
});
