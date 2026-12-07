// Issue #473: RecordDataTable renderSubRow (a declined opportunity's reason under its row), the compact footer and the FactStrip / EmptyPanel pieces.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RecordDataTable } from "../src/components/data-table";
import { EmptyPanel, FactStrip } from "../src/components/fact-strip";

type Row = { id: string; reason: string | null };
const rows: Row[] = [{ id: "a", reason: "Outside our leagues" }, { id: "b", reason: null }];
const render = (extra: Partial<ComponentProps<typeof RecordDataTable<Row>>> = {}) => renderToStaticMarkup(createElement(RecordDataTable<Row>, {
  label: "Submissions", rows, rowKey: row => row.id, columns: [{ key: "id", header: "ID", render: row => row.id }, { key: "x", header: "X", render: () => "x" }],
  pageSize: 10, onPageSizeChange: () => undefined, page: 1, pages: 1, total: 2, onPageChange: () => undefined, ...extra,
}));

test("renderSubRow adds a full-width row right under its row, only where it returns something", () => {
  const html = render({ renderSubRow: row => row.reason && `Reason: ${row.reason}` });
  assert.equal(html.match(/class="ds-table-subrow"/g)?.length, 1, "b returns null: no sub-row");
  assert.match(html, /<tr data-has-subrow="true"><td>a<\/td><td>x<\/td><\/tr><tr class="ds-table-subrow"><td colSpan="2"><div class="ds-table-subrow__body">Reason: Outside our leagues<\/div><\/td><\/tr><tr><td>b<\/td>/);
});

test("the sub-row spans the checkbox and actions columns too", () => {
  const html = render({ renderSubRow: row => row.reason, selectable: true, rowActions: () => "Edit" });
  assert.match(html, /<tr class="ds-table-subrow"><td colSpan="4">/);
});

test("the sub-row follows its row through paging (it is rendered from the rows given) and sits in the row's card on phones", () => {
  const second = render({ rows: [rows[0]!], page: 2, pages: 2, total: 11, renderSubRow: row => row.reason });
  assert.match(second, /Outside our leagues/);
  assert.doesNotMatch(render({ rows: [rows[1]!], renderSubRow: row => row.reason }), /ds-table-subrow/);
  const cards = render({ stackOnMobile: true, renderSubRow: row => row.reason });
  assert.match(cards, /<li class="ds-table-card"><dl>.*?<\/dl><div class="ds-table-card__sub">Outside our leagues<\/div><\/li>/);
});

test("without renderSubRow the rows are as before", () => {
  const html = render();
  assert.doesNotMatch(html, /ds-table-subrow|data-has-subrow/);
});

test("paginationVariant compact renders the one-bar footer under the table", () => {
  const html = render({ paginationVariant: "compact", recordNoun: ["opportunity", "opportunities"] });
  assert.match(html, /ds-table-footer ds-table-footer--compact/);
  assert.match(html, /Showing 1–2 of 2 opportunities/);
  assert.match(html, /aria-label="Page 1" aria-current="page"/, "page 1 shows even on one page");
  assert.doesNotMatch(render(), /ds-table-footer--compact/);
});

test("the sub-row joins its row: no rule between them, tokens only, no hover band", () => {
  const css = readFileSync(new URL("../src/styles/admin.css", import.meta.url), "utf8");
  assert.match(css, /tr\[data-has-subrow=true\] td\{border-bottom-color:transparent!important\}/);
  assert.match(css, /\.ds-table-subrow__body,\.ds-table-card__sub\{[^}]*background:var\(--surface-subtle\);color:var\(--text-secondary\)/);
});

test("FactStrip is a description list of label and value pairs; figure lines numbers up", () => {
  const html = renderToStaticMarkup(createElement(FactStrip, { "aria-label": "Player facts", facts: [{ label: "Position", value: "Striker" }, { label: "Age", value: 20, figure: true }] }));
  assert.equal(html, '<dl class="ds-fact-strip" aria-label="Player facts"><div class="ds-fact-strip__item"><dt>Position</dt><dd>Striker</dd></div><div class="ds-fact-strip__item"><dt>Age</dt><dd class="fxp-figure">20</dd></div></dl>');
});

test("EmptyPanel shows an icon, a title and a muted line", () => {
  const html = renderToStaticMarkup(createElement(EmptyPanel, { icon: "file-dashed", title: "CV unavailable" }, "Not ready yet."));
  assert.match(html, /^<div class="ds-empty-panel"><svg[^>]*aria-hidden="true"/);
  assert.match(html, /<p class="ds-empty-panel__title">CV unavailable<\/p><p class="ds-empty-panel__text">Not ready yet.<\/p>/);
});
