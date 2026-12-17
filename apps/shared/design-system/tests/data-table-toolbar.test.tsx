import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RecordDataTable, TablePagination } from "../src/components/data-table";
import { DataTable } from "../src/components/feedback";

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

test("DataTable bordered adds fxp-table-wrap--bordered; plain DataTable omits it", () => {
  const plain = renderToStaticMarkup(createElement(DataTable, null, createElement("tbody")));
  assert.match(plain, /^<div class="fxp-table-wrap"><table class="fxp-table">/);
  const bordered = renderToStaticMarkup(createElement(DataTable, { bordered: true, className: "custom-table" }, createElement("tbody")));
  assert.match(bordered, /^<div class="fxp-table-wrap fxp-table-wrap--bordered custom-table"><table class="fxp-table">/);
});

test("TablePagination compact variant always renders the summary, page button and Rows selector in one bar", () => {
  const single = renderToStaticMarkup(createElement(TablePagination, {
    variant: "compact", label: "Price lists", page: 1, pages: 1, total: 6, shown: 6, pageSize: 10, pageSizeOptions: [10, 20, 50],
    recordNoun: ["row", "rows"], onPageChange: () => undefined, onPageSizeChange: () => undefined,
  }));
  assert.match(single, /ds-table-footer ds-table-footer--compact/);
  assert.match(single, /Showing 1–6 of 6 rows/);
  assert.match(single, /aria-label="Price lists pagination"/);
  assert.match(single, /aria-label="Page 1" aria-current="page"/);
  assert.doesNotMatch(single, /Previous page|Next page/);
  assert.match(single, /<span>Rows<\/span>/);
  const multi = renderToStaticMarkup(createElement(TablePagination, {
    variant: "compact", label: "Price lists", page: 2, pages: 3, total: 24, shown: 10, pageSize: 10, pageSizeOptions: [10, 20, 50],
    recordNoun: ["row", "rows"], onPageChange: () => undefined, onPageSizeChange: () => undefined,
  }));
  assert.match(multi, /Showing 11–20 of 24 rows/);
  assert.match(multi, /Previous page/); assert.match(multi, /Next page/);
  assert.match(multi, /aria-label="Page 2" aria-current="page"/);
  const empty = renderToStaticMarkup(createElement(TablePagination, {
    variant: "compact", label: "Price lists", page: 1, pages: 1, total: 0, shown: 0, pageSize: 10, pageSizeOptions: [10, 20, 50],
    recordNoun: ["row", "rows"], onPageChange: () => undefined, onPageSizeChange: () => undefined,
  }));
  assert.match(empty, /Showing 0 of 0 rows/);
});

test("the rows-per-page menu fits its numbers on one line beside the checkmark (10, 20, 25, 50, 100 never wrap mid-digit)", () => {
  const source = readFileSync(new URL("../src/components/data-table.tsx", import.meta.url), "utf8");
  assert.equal(source.match(/aria-label=\{`\$\{label\} rows per page`\}[^\n]*menuClassName="ds-table-size__menu"/g)?.length, 2, "both the compact and the full footer pass the menu class");
  const css = readFileSync(new URL("../src/styles/admin.css", import.meta.url), "utf8");
  const menu = css.match(/\.fxp-dropdown__menu\.ds-table-size__menu\{([^}]*)\}/)?.[1] ?? "";
  assert.match(menu, /width:auto/); assert.match(menu, /min-width:var\(--radix-select-trigger-width\)/);
  const option = css.match(/\.ds-table-size__menu \.fxp-dropdown__option\{([^}]*)\}/)?.[1] ?? "";
  for (const rule of ["white-space:nowrap", "overflow-wrap:normal", "font-variant-numeric:tabular-nums", "min-height:36px", "padding:6px 12px", "font-size:13px"]) assert.ok(option.includes(rule), rule);
});

test("searchMaxLength limits the search box of the table (issue #642)", () => {
  assert.match(render({ onSearchChange: () => undefined, searchMaxLength: 100 }), /<input[^>]*maxLength="100"/);
  assert.doesNotMatch(render({ onSearchChange: () => undefined }), /maxLength/);
});
