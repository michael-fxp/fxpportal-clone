import assert from "node:assert/strict";
import test from "node:test";
import { localTableRows } from "../src/hooks/use-local-table";
import { BANK_DEFAULT_FILTERS, BANK_FILTERS, BANK_SORTS, bankSearchText } from "../src/lib/opportunity-bank";
import type { BankRow } from "../src/lib/opportunity-bank";

/** Issue #462: `use-local-table` takes several named filters and a sort, as the Opportunity Bank needs; the older single filter still works. */
type Row = { id: string; name: string; group: string; size: number };
const ROWS: Row[] = [
  { id: "a", name: "Alpha", group: "x", size: 3 }, { id: "b", name: "Bravo", group: "y", size: 1 }, { id: "c", name: "Charlie", group: "x", size: 2 }, { id: "d", name: "Delta", group: "x", size: 1 },
];
const text = (row: Row) => row.name;
const filters = { group: (row: Row, value: string) => row.group === value, small: (row: Row, value: string) => value === "yes" ? row.size < 3 : row.size >= 3 };
const sorts = { size: (a: Row, b: Row) => a.size - b.size, name: (a: Row, b: Row) => a.name.localeCompare(b.name) };
const ids = (rows: Row[]) => rows.map(row => row.id).join("");

test("several filters combine (AND); an empty value passes every row; search runs with them", () => {
  assert.equal(ids(localTableRows(ROWS, { text })), "abcd");
  assert.equal(ids(localTableRows(ROWS, { text, filters, values: { group: "x" } })), "acd");
  assert.equal(ids(localTableRows(ROWS, { text, filters, values: { group: "x", small: "yes" } })), "cd");
  assert.equal(ids(localTableRows(ROWS, { text, filters, values: { group: "", small: "no" } })), "a");
  assert.equal(ids(localTableRows(ROWS, { text, filters, values: { group: "x" }, search: "ha" })), "ac", "Alpha and Charlie");
  assert.equal(ids(localTableRows(ROWS, { text, filters, values: { unknown: "x" } })), "abcd", "a value with no filter is ignored");
  assert.equal(ids(localTableRows(ROWS, { text, filter: "y", matches: (row, value) => row.group === value })), "b", "the single filter still works");
});

test("sorting is ascending or descending and stable; no sort or an unknown key keeps the order", () => {
  assert.equal(ids(localTableRows(ROWS, { text, sorts, sort: { key: "size", direction: "asc" } })), "bdca", "ties (b, d) keep their order");
  assert.equal(ids(localTableRows(ROWS, { text, sorts, sort: { key: "size", direction: "desc" } })), "acbd", "ties keep their order descending too");
  assert.equal(ids(localTableRows(ROWS, { text, sorts, sort: { key: "name", direction: "desc" } })), "dcba");
  assert.equal(ids(localTableRows(ROWS, { text, sorts, sort: { key: "nope", direction: "asc" } })), "abcd");
  assert.equal(ids(localTableRows(ROWS, { text, filters, values: { group: "x" }, sorts, sort: { key: "size", direction: "asc" } })), "dca", "filter then sort");
});

const bank = (patch: Partial<BankRow>): BankRow => ({
  id: "r", country: "SE", region: "target_nordics", league: "Ettan", positions: ["ST"], passportRule: "Open", passportGroup: "open_non_eu", pay: "SEK 1", perks: null, requirements: null,
  timing: null, archived: false, ...patch,
});
test("the Opportunity Bank's filters: Status defaults to Active, Any position passes every position, region, group and country match", () => {
  const rows = [
    bank({ id: "se" }), bank({ id: "au", country: "AU", region: "target_australia_new_zealand", positions: [], passportGroup: "locals_only", league: "NPL", pay: "AUD 800/match" }),
    bank({ id: "cz", country: "CZ", region: "target_central_eastern_europe", positions: ["GK"], archived: true, requirements: "Tall keeper" }),
  ];
  const run = (values: Record<string, string>, search = "") => localTableRows(rows, { text: bankSearchText, filters: BANK_FILTERS, values: { ...BANK_DEFAULT_FILTERS, ...values }, search }).map(row => row.id);
  assert.deepEqual(run({}), ["se", "au"], "Active by default");
  assert.deepEqual(run({ status: "archived" }), ["cz"]);
  assert.deepEqual(run({ status: "all" }), ["se", "au", "cz"]);
  assert.deepEqual(run({ position: "GK", status: "all" }), ["au", "cz"], "Any position passes GK");
  assert.deepEqual(run({ region: "target_australia_new_zealand" }), ["au"]);
  assert.deepEqual(run({ passportGroup: "locals_only" }), ["au"]);
  assert.deepEqual(run({ country: "SE" }), ["se"]);
  assert.deepEqual(run({ status: "all" }, "tall keeper"), ["cz"], "search reads requirements");
  assert.deepEqual(run({}, "australia"), ["au"], "search reads the country name");
  assert.deepEqual(run({}, "new zealand"), ["au"], "search reads the region label");
  assert.deepEqual(run({}, "locals only"), ["au"], "search reads the passport group label");
  const sorted = (key: keyof typeof BANK_SORTS, direction: "asc" | "desc") => localTableRows(rows, { text: bankSearchText, sorts: BANK_SORTS, sort: { key, direction } }).map(row => row.id);
  assert.deepEqual(sorted("country", "asc"), ["au", "cz", "se"], "Australia, Czech Republic, Sweden");
  assert.deepEqual(sorted("region", "desc"), ["se", "cz", "au"], "Nordics, Central and Eastern Europe, Australia and New Zealand");
  assert.deepEqual(sorted("league", "asc"), ["se", "cz", "au"], "Ettan (twice, kept in order), NPL");
});
