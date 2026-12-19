// Figures in the monospace system stack are opt-in: other uses of the shared components keep their markup.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DecisionHistory } from "../src/components/decision-history";
import { Figure, FigureText } from "../src/components/figure";
import { ReviewSections } from "../src/components/review-sections";

const html = (node: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(node);
const styles = (file: string) => fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/styles", file), "utf8");

test("a figure is the one class, with the mono token and equal-width digits", () => {
  assert.equal(html(createElement(Figure, null, "USD 500")), '<span class="fxp-figure">USD 500</span>');
  assert.match(styles("base.css"), /\.fxp-figure\{font-family:var\(--font-mono\);font-variant-numeric:tabular-nums\}/);
  assert.match(styles("onboarding.css"), /--font-mono:"Geist Mono","Geist Mono Fallback",ui-monospace,SFMono-Regular,Menlo,monospace/);
});

test("FigureText marks only the listed parts, longest first, as literal text; with none listed it is plain", () => {
  assert.equal(html(createElement(FigureText, { text: "Agent 500 · USD 500 · Nov 6, 2026", figures: ["USD 500", "Nov 6, 2026"] })), 'Agent 500 · <span class="fxp-figure">USD 500</span> · <span class="fxp-figure">Nov 6, 2026</span>');
  assert.equal(html(createElement(FigureText, { text: "USD 1,500 to USD 1,500.50", figures: ["USD 1,500", "USD 1,500.50"] })), '<span class="fxp-figure">USD 1,500</span> to <span class="fxp-figure">USD 1,500.50</span>');
  assert.equal(html(createElement(FigureText, { text: "Paid (1.5)", figures: ["(1.5)"] })), 'Paid <span class="fxp-figure">(1.5)</span>');
  assert.equal(html(createElement(FigureText, { text: "USD 500" })), "USD 500");
});

test("DecisionHistory and ReviewSections show figures only when asked", () => {
  const item = { id: "1", title: "Payment of USD 500 verified", meta: "Ana · Nov 6, 2026" };
  assert.doesNotMatch(html(createElement(DecisionHistory, { items: [item] })), /fxp-figure/);
  const marked = html(createElement(DecisionHistory, { items: [{ ...item, figures: ["USD 500", "Nov 6, 2026"] }] }));
  assert.match(marked, /<strong>Payment of <span class="fxp-figure">USD 500<\/span> verified<\/strong>/);
  assert.match(marked, /Ana · <span class="fxp-figure">Nov 6, 2026<\/span>/);
  const rows = html(createElement(ReviewSections, { sections: [{ title: "T", rows: [{ label: "Plain", value: "1" }, { label: "Phone", value: "+1202", figure: true }, { label: "Blank", value: "", figure: true }] }] }));
  assert.match(rows, /<dd>1<\/dd>/);
  assert.match(rows, /<dd class="fxp-figure">\+1202<\/dd>/);
  assert.match(rows, /<dd class="is-empty">Not given<\/dd>/);
});
