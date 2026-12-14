import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "xlsx";
import { readLarkWorkbook } from "../src/lib/lark-sheet";
import type { Grid } from "../src/lib/lark-sheet";
import { autoPick, contactName, formatValue, nameScore, rankCandidates, sheet1Row } from "../src/lib/seed-workbook-fill";
import type { Candidate } from "../src/lib/seed-workbook-fill";

/*
 * scripts/seed-workbook-fill.ts: the pure rules that fill a seed workbook whose Sheet1 export misses players. Names are matched like the seed (accents, case
 * and punctuation ignored); a pick is made without a person only for one strong match; the Sheet1 row has the export's format, so the seed's own column
 * check accepts it.
 */

test("nameScore: same name, first and last word, swapped words, a shorter form, no match", () => {
  assert.equal(nameScore("José Ángel Pérez Núñez", "Jose Angel Perez Nunez"), 3);
  assert.equal(nameScore("Alex Robert Smith", "Alex Smith"), 2);
  assert.equal(nameScore("Sam Jones", "Sam Taylor Jones"), 2);
  assert.equal(nameScore("Doe Jamie", "Jamie Doe"), 2);
  assert.equal(nameScore("Chris Lee", "Chris Lee United"), 1);
  assert.equal(nameScore("Pat Green", "Pat Brown"), 0);
  assert.equal(nameScore("", "Anyone"), 0);
});

const candidate = (id: string, name: string, type: string, tags = 0): Candidate => ({ id, name, type, tags });

test("rankCandidates: a strong customer match comes before a lead with the exact name; duplicates and non-matches are dropped", () => {
  const ranked = rankCandidates("Kim Park", [
    candidate("lead", "Kim Park", "lead"), candidate("customer", "Kim Min Park", "customer", 4), candidate("lead", "Kim Park", "lead"), candidate("other", "Lou Gray", "customer"),
  ]);
  assert.deepEqual(ranked.map(entry => entry.id), ["customer", "lead"]);
  assert.equal(autoPick(ranked)?.id, "customer");
});

test("autoPick: two contacts with the same score and type need a decision; so does a weak match; a lone lead is taken", () => {
  assert.equal(autoPick(rankCandidates("Dana White", [candidate("a", "Dana White", "customer", 4), candidate("b", "Dana White", "customer")])), null);
  assert.equal(autoPick(rankCandidates("Max Hill", [candidate("a", "Max Hill Jr", "lead", 4)])), null);
  assert.equal(autoPick(rankCandidates("Ray Moon", [candidate("a", "Ray Moon", "lead")]))?.id, "a");
  assert.equal(autoPick(rankCandidates("Lee Fox", [candidate("a", "Lee Fox", "customer", 2), candidate("b", "Lee Fox", "lead")]))?.id, "a");
  assert.equal(autoPick([]), null);
});

test("formatValue: lists, dates, numbers and text as the export writes them", () => {
  assert.equal(formatValue(["CB (3/4)", "RB (2)"], "MULTIPLE_OPTIONS"), "CB (3/4), RB (2)");
  assert.equal(formatValue("2026-07-31", "DATE"), "2026-07-31");
  assert.equal(formatValue(Date.UTC(2007, 5, 11), "DATE"), "2007-06-11");
  assert.equal(formatValue("599", "MONETORY"), 599);
  assert.equal(formatValue(" Australia ", "TEXT"), "Australia");
  assert.equal(formatValue(null, "TEXT"), "");
  assert.equal(formatValue("not a date", "DATE"), "not a date");
});

const fields = [
  { id: "f1", name: "Payment Status", dataType: "MULTIPLE_OPTIONS" }, { id: "f2", name: "Available Date", dataType: "DATE" },
  { id: "f3", name: "Weight (kg)", dataType: "NUMERICAL" }, { id: "f4", name: "Discord Username", dataType: "TEXT" },
];
const contact = {
  id: "aBcDeFgHiJkLmNoPqRsT", firstName: " Ari Bo ", lastName: "Yun", email: "player@example.com", phone: "+821000000000", dateOfBirth: "2001-03-04", country: "KR",
  tags: ["cv_form_submitted", "pro_pathway"], customFields: [{ id: "f1", value: ["Fully paid"] }, { id: "f2", value: "2026-11-16" }, { id: "f3", value: 73 }, { id: "zz", value: "unknown field" }],
};

test("sheet1Row: standard columns, custom fields by name in any case, an unknown header stays empty", () => {
  const headers = ["Contact Id", "First Name", "Last Name", "Phone", "Email", "payment status", "Available Date", "Weight (kg)", "Discord Username", "Date of Birth", "Tags", "Country", "Not In GHL", ""];
  assert.deepEqual(sheet1Row(headers, contact, fields), [
    "aBcDeFgHiJkLmNoPqRsT", "Ari Bo", "Yun", "821000000000", "player@example.com", "Fully paid", "2026-11-16", 73, "", "2001-03-04", "cv_form_submitted, pro_pathway", "South Korea", "", "",
  ]);
  assert.equal(contactName(contact), "Ari Bo Yun");
});

test("a filled row passes the seed's own column check (readLarkWorkbook) in the browser's read options", () => {
  const headers = ["Contact Id", "First Name", "Last Name", "Phone", "Email", "Payment Status", "Available Date", "Weight (kg)", "Date of Birth", "Tags"];
  const sheet1 = XLSX.utils.aoa_to_sheet([headers, sheet1Row(headers, contact, fields)]);
  const tab = (status: string) => XLSX.utils.aoa_to_sheet([["Status", "Player name"], [status, "Ari Bo Yun"]]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet1, "Sheet1");
  XLSX.utils.book_append_sheet(book, tab("Active"), "Active, Paused & Completed");
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Status", "Player name"]]), "Onboarding");
  const read = XLSX.read(XLSX.write(book, { type: "buffer", bookType: "xlsx" }), { type: "buffer", dense: true, cellDates: true });
  const sheets: Record<string, Grid> = Object.fromEntries(read.SheetNames.map(name => [name, XLSX.utils.sheet_to_json<unknown[]>(read.Sheets[name], { header: 1, defval: "", raw: false, rawNumbers: true, dateNF: "yyyy-mm-dd", blankrows: false })]));
  const result = readLarkWorkbook(sheets);
  assert.ok(!("missing" in result), "missing" in result ? result.missing.join("; ") : "");
  assert.equal(result.lark.sheet1[0].contactId, "aBcDeFgHiJkLmNoPqRsT");
  assert.equal(result.lark.sheet1[0].values["Available Date"], "2026-11-16");
});
