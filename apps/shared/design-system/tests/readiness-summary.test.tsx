// Issue #250: the staff ReadinessSummary. Markup checks (server render) and its CSS read as text: staff theme tokens only, so light and dark follow the page.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReadinessSummary } from "../src/components/readiness";
import type { ReadinessRowItem } from "../src/components/readiness";

Object.assign(globalThis, { React });

const ROWS: ReadinessRowItem[] = [
  { key: "payment", label: "Agreement and payment", points: 40, state: "done" },
  { key: "details", label: "Player details", points: 20, state: "done" },
  { key: "cv", label: "Your CV", points: 20, state: "team" },
  { key: "video", label: "Highlights video", points: 20, state: "todo" },
];

test("the score ring with its label, one row per item with points and a state chip, and only the facts that have a value", () => {
  const html = renderToStaticMarkup(h(ReadinessSummary, { score: 60, caption: "Window ready", items: ROWS, facts: [{ label: "Onboard by", value: "Fri 27 Nov" }, { label: "Live since", value: "" }] }));
  assert.match(html, /^<section class="ds-readiness-summary" aria-label="Window ready">/);
  assert.match(html, /class="ds-ring ds-ring--score ds-readiness-summary__ring" role="img" aria-label="Window ready, 60 of 100"/);
  assert.match(html, /<span class="ds-ring__number">60<\/span><span class="ds-ring__caption">Window ready<\/span>/);
  const rows = [...html.matchAll(/<li class="ds-readiness-summary__row" data-state="(\w+)">([^]*?)<\/li>/g)];
  assert.deepEqual(rows.map(row => row[1]), ["done", "done", "team", "todo"]);
  assert.match(rows[0][2], /<svg[^]*<\/svg><\/span><span class="ds-readiness-summary__label">Agreement and payment<\/span><span class="ds-readiness-summary__points">\+40<span class="sr-only"> points<\/span><\/span>/);
  assert.match(rows[0][2], /fxp-status--success">Done</);
  assert.match(rows[2][2], /fxp-status--info">With the team</);
  assert.match(rows[3][2], /fxp-status--neutral">To do</);
  assert.doesNotMatch(rows[3][2], /<svg/, "an open row has no tick");
  assert.match(html, /<dl class="ds-readiness-summary__facts"><div><dt>Onboard by<\/dt><dd>Fri 27 Nov<\/dd><\/div><\/dl>/);
  assert.doesNotMatch(html, /Live since/, "an empty fact is left out");
});

test("no facts: no list; the page may name the states its own way", () => {
  const html = renderToStaticMarkup(h(ReadinessSummary, { score: 0, caption: "Window ready", items: ROWS.slice(3), stateText: { todo: "Player's turn" } }));
  assert.doesNotMatch(html, /<dl/);
  assert.match(html, />Player&#x27;s turn</);
});

test("its CSS uses the staff theme tokens only (no fixed colours), and stacks below 560px", () => {
  const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/styles/readiness.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const own = [...css.matchAll(/([^{}]*\.ds-readiness-summary[^{}]*)\{([^{}]*)\}/g)];
  assert.ok(own.length > 10);
  // ds-allow-hardcode: the pattern below looks for fixed colours; it is not one.
  for (const [, selector, body] of own) assert.doesNotMatch(body, /#[0-9a-fA-F]{3,8}\b|rgb\(/, selector);
  assert.match(css, /@media \(max-width:559px\)\{\.ds-readiness-summary\{grid-template-columns:minmax\(0,1fr\)/);
});
