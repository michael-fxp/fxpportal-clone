// Issue #153 (plan 0115 PR B and C): position chips, the columns picker trigger, the selectable card list, skeleton rows, row checkbox names and Dropdown aria-labelledby.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PositionChips } from "../src/components/position-chips";
import { ColumnPicker } from "../src/components/column-picker";
import { SelectableCardList } from "../src/components/selectable-card-list";
import { RecordDataTable, TablePagination } from "../src/components/data-table";
import { Dropdown, listNaming } from "../src/components/dropdown";
import { PromptModal } from "../src/components/modal";
import { readFileSync } from "node:fs";

test("PositionChips: main solid and secondary muted, each named; an unknown split is all muted; no positions renders nothing", () => {
  const html = renderToStaticMarkup(createElement(PositionChips, { primary: ["CM"], secondary: ["ST", "CM"], names: { CM: "Central midfielder" } }));
  assert.match(html, /^<ul class="ds-position-chips" aria-label="Positions">/);
  assert.match(html, /ds-position-chip--main" title="Central midfielder">CM<span class="sr-only">, main<\/span>/);
  assert.equal(html.match(/<li/g)?.length, 2, "a code in both lists is shown once, as main");
  const unknown = renderToStaticMarkup(createElement(PositionChips, { primary: ["CM"], secondary: ["ST"], unknown: true }));
  assert.doesNotMatch(unknown, /--main|sr-only/);
  assert.match(unknown, /aria-label="Positions, main position not known"/);
  assert.equal(renderToStaticMarkup(createElement(PositionChips, {})), "");
});

test("ColumnPicker: a Columns button that counts the hidden columns (the list opens in a popover)", () => {
  const options = [{ key: "name", label: "Player", fixed: true }, { key: "age", label: "Age" }, { key: "level", label: "Level" }];
  const html = renderToStaticMarkup(createElement(ColumnPicker<string>, { options, value: ["name", "age"], onChange: () => undefined }));
  assert.match(html, /<button[^>]*type="button"[^>]*>.*Columns.*aria-label=", 1 hidden">1</);
  assert.doesNotMatch(renderToStaticMarkup(createElement(ColumnPicker<string>, { options, value: ["name", "age", "level"], onChange: () => undefined })), /, \d+ hidden/);
});

type Item = { id: string; name: string };
const items: Item[] = [{ id: "a", name: "Ada Lovelace" }, { id: "b", name: "Bea Two" }];
const list = (patch: object) => renderToStaticMarkup(createElement(SelectableCardList<Item>, { label: "Players", items, itemKey: item => item.id, itemName: item => item.name, renderCard: item => item.name, ...patch }));

test("SelectableCardList: a checkbox per card named by the item; selected cards are marked; skeleton, error and empty states", () => {
  const html = list({ selected: new Set(["b"]), onToggle: () => undefined });
  assert.match(html, /aria-label="Select Ada Lovelace"/);
  assert.match(html, /data-selected="true"><input type="checkbox" class="ds-card-list__check" aria-label="Select Bea Two" checked=""/);
  assert.doesNotMatch(list({}), /type="checkbox"/, "no checkbox without onToggle");
  const loading = list({ loading: true, skeleton: 3 });
  assert.equal(loading.match(/ds-card-list__card--skeleton/g)?.length, 3);
  assert.match(loading, /role="status">Loading…</);
  assert.match(list({ error: "Could not load.", onRetry: () => undefined }), /role="alert">Could not load.<button[^>]*>Try again/);
  assert.match(list({ items: [], emptyMessage: "No players in this list." }), /No players in this list./);
});

const table = (patch: object) => renderToStaticMarkup(createElement(RecordDataTable<Item>, {
  label: "Players", rows: items, rowKey: item => item.id, columns: [{ key: "name", header: "Player", render: item => item.name }, { key: "x", header: "X", render: () => "x" }],
  pageSize: 20, onPageSizeChange: () => undefined, ...patch,
}));

test("RecordDataTable: rowName names each row checkbox; skeleton rows while loading keep the status text", () => {
  assert.match(table({ selectable: true, rowName: (item: Item) => item.name }), /aria-label="Select Ada Lovelace"/);
  assert.match(table({ selectable: true }), /aria-label="Select row a"/, "without rowName, as before");
  const loading = table({ loading: true, skeletonRows: 4, selectable: true });
  assert.equal(loading.match(/class="ds-table-skeleton"/g)?.length, 4);
  assert.equal(loading.match(/role="status">Loading records…</g)?.length, 1);
  assert.doesNotMatch(loading, /Ada Lovelace/);
  assert.match(table({ loading: true }), /class="ds-table-state"><span role="status">Loading records…/, "without skeletonRows: one cell, as before");
});

test("TablePagination: the same pager and footer as the table, for a list that is not a table", () => {
  const html = renderToStaticMarkup(createElement(TablePagination, { label: "Players", page: 2, pages: 3, total: 45, shown: 20, onPageChange: () => undefined, pageSize: 20, onPageSizeChange: () => undefined, recordNoun: ["player", "players"] }));
  assert.match(html, /aria-label="Players pagination"/);
  assert.match(html, /Showing 21–40 of 45 players/);
});

test("Dropdown: aria-labelledby names the trigger by the outside label, then the chosen option", () => {
  const html = renderToStaticMarkup(createElement(Dropdown, { "aria-labelledby": "age-label", id: "age", options: [{ value: "", label: "Any age" }], value: "" }));
  assert.match(html, /aria-labelledby="age-label age-summary"/);
  assert.doesNotMatch(html, /aria-label="Select an option"/);
});

// Issue #153 PR C: the open list of a Dropdown named only by aria-labelledby takes that name, not "Options"; the PromptModal stays closed until opened.

test("Dropdown list naming: the field's label, else aria-labelledby, else aria-label or name, else Options", () => {
  assert.deepEqual(listNaming("field-label", "outside", "Age"), { "aria-labelledby": "field-label" });
  assert.deepEqual(listNaming(undefined, "players-sort-label", undefined), { "aria-labelledby": "players-sort-label" });
  assert.deepEqual(listNaming(undefined, undefined, "Age"), { "aria-label": "Age" });
  assert.deepEqual(listNaming(undefined, undefined, undefined), { "aria-label": "Options" });
  assert.match(readFileSync(new URL("../src/components/dropdown.tsx", import.meta.url), "utf8"), /\{\.\.\.listNaming\(labelId, aria\["aria-labelledby"\]/, "SelectContent uses it");
});

test("PromptModal renders nothing while closed and has a story", () => {
  assert.equal(renderToStaticMarkup(createElement(PromptModal, { open: false, title: "Rename view", label: "View name", maxLength: 60, confirmLabel: "Rename", onSubmit: () => undefined, onClose: () => undefined })), "");
  assert.match(readFileSync(new URL("../src/stories/overlays.stories.tsx", import.meta.url), "utf8"), /name: "PromptModal"/);
});
