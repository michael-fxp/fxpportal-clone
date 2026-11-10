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
