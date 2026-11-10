import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RecordDataTable } from "../src/components/data-table";

type Row = { id: string };
const render = (extra: Partial<ComponentProps<typeof RecordDataTable<Row>>> = {}) => renderToStaticMarkup(createElement(RecordDataTable<Row>, {
  label: "Runs", rows: [{ id: "a" }], rowKey: row => row.id, columns: [{ key: "id", header: "ID", render: row => row.id }], pageSize: 10, onPageSizeChange: () => undefined,
  page: 1, pages: 2, total: 12, onPageChange: () => undefined, ...extra,
}));

test("a read-only table with no tools, search or start content has no empty toolbar band; its pagination stays", () => {
  const html = render();
  assert.doesNotMatch(html, /ds-table-toolbar/);
  assert.match(html, /aria-label="Page 2"/);
});

test("the toolbar shows as soon as the table has something to put in it", () => {
  assert.match(render({ onSearchChange: () => undefined }), /ds-table-toolbar/);
  assert.match(render({ toolbarStart: "Tabs" }), /ds-table-toolbar/);
  assert.match(render({ onFilterClick: () => undefined }), /ds-table-toolbar/);
  assert.match(render({ selectable: true }), /ds-table-toolbar/);
});

test("one page has no pager (plan 0087); stackOnMobile adds the card list beside the table", () => {
  assert.doesNotMatch(render({ pages: 1, total: 1 }), /ds-table-pagination/);
  const stacked = render({ stackOnMobile: true });
  assert.match(stacked, /ds-data-table--stack/); assert.match(stacked, /<ul class="ds-table-cards"[^>]*><li class="ds-table-card"><dl><div><dt>ID<\/dt><dd>a<\/dd>/);
  assert.doesNotMatch(render(), /ds-table-cards/);
});

test("card mode states: loading is a status, an error has Try again", () => {
  assert.match(render({ stackOnMobile: true, loading: true }), /<li class="ds-table-card ds-table-card--state"><span role="status">Loading records/);
  assert.match(render({ stackOnMobile: true, error: "Down", onRetry: () => undefined }), /<li class="ds-table-card ds-table-card--state"><div role="alert">Down<button[^>]*>Try again/);
});

test("one page (plan 0087 final QA): no Page 1 of 1 and no rows-per-page choice while everything fits the smallest size; both come back when needed", () => {
  const one = render({ pages: 1, total: 1, pageSizeOptions: [25, 50, 100], pageSize: 25 });
  assert.doesNotMatch(one, /ds-table-pagination|Page 1 of 1|Rows per page|ds-table-size/);
  assert.match(one, /1 record</);
  assert.match(render({ pages: 1, total: 30, pageSizeOptions: [25, 50, 100], pageSize: 50 }), /Rows per page/, "30 rows at 50: the size can still go back to 25");
  assert.match(render({ pages: 1, total: 1, loading: true }), /Rows per page/, "kept while loading");
  const two = render({ pages: 2, total: 12 });
  assert.match(two, /Page 1 of 2/); assert.match(two, /Rows per page/);
});
