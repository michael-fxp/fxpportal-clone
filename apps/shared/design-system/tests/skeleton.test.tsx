// Issue #536 (PRD #535, decision 4): the Skeleton placeholder's variants, fixed sizes (no layout shift) and accessibility.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Skeleton } from "../src/components/skeleton";
import * as ds from "../src";

// ds-allow-hardcode:start (the expected markup of fixed sizes, not styling)
const html = (props: Parameters<typeof Skeleton>[0]) => renderToStaticMarkup(createElement(Skeleton, props));
const shapes = (markup: string) => markup.match(/class="ds-skeleton-shape"/g)?.length ?? 0;

test("Skeleton is exported from the package", () => {
  assert.equal(ds.Skeleton, Skeleton);
});

test("block: a box with the given size, 96 px high by default, hidden from assistive technology", () => {
  assert.equal(html({}), '<span aria-hidden="true" class="ds-skeleton-shape" data-variant="block" style="height:96px"></span>');
  assert.equal(html({ width: "50%", height: 200 }), '<span aria-hidden="true" class="ds-skeleton-shape" data-variant="block" style="width:50%;height:200px"></span>');
});

test("circle: as wide as it is high (40 px by default)", () => {
  assert.equal(html({ variant: "circle" }), '<span aria-hidden="true" class="ds-skeleton-shape" data-variant="circle" style="width:40px;height:40px"></span>');
  assert.match(html({ variant: "circle", size: 28 }), /style="width:28px;height:28px"/);
});

test("line: one line by default; with several the last is the short one", () => {
  assert.equal(shapes(html({ variant: "line" })), 1);
  assert.doesNotMatch(html({ variant: "line" }), /data-short/);
  const three = html({ variant: "line", lines: 3, height: 14, width: 240 });
  assert.equal(shapes(three), 3);
  assert.equal(three.match(/data-short/g)?.length, 1);
  assert.match(three, /^<span aria-hidden="true" class="ds-skeleton-lines" data-variant="line" style="width:240px">/);
  assert.match(three, /<span class="ds-skeleton-shape" data-short="" style="height:14px"><\/span><\/span>$/);
});

test("table-rows: rows of cells at a fixed row height (5 rows of 4 by default)", () => {
  const table = html({ variant: "table-rows" });
  assert.equal(table.match(/class="ds-skeleton-table__row"/g)?.length, 5);
  assert.equal(shapes(table), 20);
  const custom = html({ variant: "table-rows", rows: 2, columns: 6, rowHeight: 64 });
  assert.equal(custom.match(/class="ds-skeleton-table__row"/g)?.length, 2);
  assert.equal(shapes(custom), 12);
  assert.match(custom, /style="--ds-skeleton-columns:6;--ds-skeleton-row:64px"/);
});

test("counts are whole numbers from 1 to 50, so a bad value cannot render thousands of nodes", () => {
  assert.equal(shapes(html({ variant: "line", lines: 0 })), 1);
  assert.equal(shapes(html({ variant: "line", lines: Number.NaN })), 1);
  assert.equal(shapes(html({ variant: "line", lines: 2.7 })), 2);
  assert.equal(html({ variant: "table-rows", rows: 10_000, columns: 1 }).match(/class="ds-skeleton-table__row"/g)?.length, 50);
});

test("a label makes the placeholder one polite status with the label as hidden text", () => {
  const block = html({ label: "Loading players", height: 40 });
  assert.equal(block, '<span role="status" aria-live="polite" class="ds-skeleton-shape" data-variant="block" style="height:40px"><span class="ds-skeleton-label">Loading players</span></span>');
  const table = html({ variant: "table-rows", rows: 1, label: "Loading players" });
  assert.match(table, /^<div role="status" aria-live="polite" class="ds-skeleton-table"/);
  assert.doesNotMatch(table, /aria-hidden/);
  assert.doesNotMatch(block + table, /aria-busy/, "the live region is never busy, so its label is announced (the consumer's container owns aria-busy)");
});

test("className is added after the base class", () => {
  assert.match(html({ variant: "circle", className: "nav-badge" }), /class="ds-skeleton-shape nav-badge"/);
});

test("the stylesheet is in the package styles, stops the shimmer for reduced motion, and does not restyle the older .ds-skeleton cells", () => {
  const css = readFileSync(new URL("../src/styles/skeleton.css", import.meta.url), "utf8");
  assert.match(readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8"), /@import "\.\/skeleton\.css";/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)\{\.ds-skeleton-shape\{animation:none\}\}/);
  assert.doesNotMatch(css, /\.ds-skeleton[{[:]/, "no rule for the bare .ds-skeleton class (data tables use it)");
});
// ds-allow-hardcode:end
