// #485: the table's scroll box is a positioned container, so absolutely positioned content inside it
// (the sr-only "Actions" header label of a RecordDataTable with rowActions) is clipped by the box and
// does not widen the page. Plain CSS read (no browser here).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RecordDataTable } from "../src/components/data-table";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/styles");
const read = (file: string) => fs.readFileSync(path.join(dir, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rules = (css: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(match => [match[1].trim(), match[2]] as const);

test(".ds-table-scroll declares position:relative and keeps its own sideways scroll", () => {
  const found = rules(read("admin.css")).filter(([sel]) => sel === ".ds-table-scroll");
  assert.equal(found.length, 1, "one base .ds-table-scroll rule");
  assert.match(found[0][1], /(^|;)position:relative(;|$)/);
  assert.match(found[0][1], /(^|;)overflow-x:auto(;|$)/);
});

test("no other stylesheet resets .ds-table-scroll to static positioning", () => {
  for (const file of fs.readdirSync(dir).filter(name => name.endsWith(".css"))) {
    for (const [sel, body] of rules(read(file))) {
      if (sel.includes(".ds-table-scroll")) assert.doesNotMatch(body, /position:static/, `${file}: ${sel}`);
    }
  }
});

test("the hidden Actions header label sits inside the scroll box, with its markup unchanged", () => {
  type Row = { id: string };
  const html = renderToStaticMarkup(createElement(RecordDataTable<Row>, {
    label: "Bank", rows: [{ id: "a" }], rowKey: row => row.id, columns: [{ key: "id", header: "ID", render: row => row.id }],
    pageSize: 10, onPageSizeChange: () => undefined, page: 1, pages: 1, total: 1, onPageChange: () => undefined, rowActions: () => "Edit",
  }));
  const box = html.indexOf('class="ds-table-scroll"');
  const label = html.indexOf('<th scope="col" class="ds-table-actions"><span class="sr-only">Actions</span></th>');
  assert.ok(box >= 0 && label > box, "the Actions label renders inside .ds-table-scroll");
  assert.ok(html.indexOf("</table>", label) < html.indexOf("</div>", label), "the table closes before the scroll box does");
});
