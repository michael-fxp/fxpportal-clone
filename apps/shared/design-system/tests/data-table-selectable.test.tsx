import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RecordDataTable } from "../src/components/data-table";

type Row = { id: string; open: boolean };
const rows: Row[] = [{ id: "a", open: true }, { id: "b", open: false }, { id: "c", open: true }];
const render = (selected: string[], isRowSelectable?: (row: Row) => boolean) => renderToStaticMarkup(createElement(RecordDataTable<Row>, {
  label: "Rows", rows, rowKey: row => row.id, columns: [{ key: "id", header: "ID", render: row => row.id }], pageSize: 10, onPageSizeChange: () => undefined,
  selectable: true, selectedKeys: new Set(selected), onSelectionChange: () => undefined, isRowSelectable,
}));
const selectAll = (html: string) => /<input[^>]*aria-label="Select all rows on this page"[^>]*>/.exec(html)?.[0] ?? "";

test("isRowSelectable: unselectable rows get no checkbox, and select all counts only the selectable rows", () => {
  const html = render(["a", "c"], row => row.open);
  assert.match(html, /aria-label="Select row a"/);
  assert.doesNotMatch(html, /aria-label="Select row b"/, "no checkbox that does nothing");
  assert.match(html, /aria-label="Select row c"/);
  assert.match(selectAll(html), /checked=""/, "every selectable row is selected, so select all is checked and can clear the page");
  assert.doesNotMatch(selectAll(render(["a"], row => row.open)), /checked=""/);
  assert.match(selectAll(render([], () => false)), /disabled=""/, "nothing to select");
});

test("without isRowSelectable every row is selectable, as before", () => {
  const html = render(["a", "c"]);
  for (const id of ["a", "b", "c"]) assert.match(html, new RegExp(`aria-label="Select row ${id}"`));
  assert.doesNotMatch(selectAll(html), /checked=""/);
  assert.match(selectAll(render(["a", "b", "c"])), /checked=""/);
});
