import assert from "node:assert/strict";
import test from "node:test";
import { readLarkWorkbook, larkStatus } from "../src/lib/lark-sheet";
import { buildPreview, confirmSummary, importContact, matchLarkRows, normalizeName, selectedIds, sheetContactCopy } from "../src/lib/player-import";
import type { LarkInput, PlayerStatus, SheetPerson } from "../src/lib/player-import";
import { matchFieldDefs } from "../src/lib/players";
import { cellValue, checkColumns, LINK_HEADERS, mapHeaders, parseSheetDate, parseSheetNumber, sheetValue } from "../src/lib/sheet-profile";
import { ACTIVE, FIELDS, person } from "./player-import-fixtures";

/* The pure part of the seed (plan 0083; issue #532), against fixtures shaped like the workbook. Every name is made up; emails are @example.test. */
const defs = matchFieldDefs(FIELDS);
const sheet1 = [
  { contactId: "c-ana", firstName: "Ána", lastName: "Dé la Cruz", values: {} },
  { contactId: "c-ben", firstName: "Ben", lastName: "O'Neil", values: {} },
  { contactId: "c-cid1", firstName: "Cid", lastName: "Twin", values: {} }, { contactId: "c-cid2", firstName: "Cid", lastName: "Twin", values: {} },
  { contactId: "c-dan", firstName: "Dan Michael", lastName: "Long", values: {} },
  { contactId: "c-eve", firstName: "Eve", lastName: "Both", values: {} },
  { contactId: "c-off", firstName: "Off", lastName: "Tabs", values: {} },
];
const people = new Map<string, SheetPerson>(sheet1.map(row => [row.contactId, { contactId: row.contactId, name: `${row.firstName} ${row.lastName}`, email: `${row.contactId}@example.test` }]));

test("names are normalised: accents, case, punctuation and extra spaces removed", () => {
  assert.equal(normalizeName("  Ána   DÉ-la  Cruz. "), "ana de la cruz");
  assert.equal(normalizeName("Ben O’Neil"), normalizeName("ben oneil"));
});

test("matching: exact, possible (first and last word only), ambiguous (twice in Sheet1) and none", () => {
  const rows: LarkInput["rows"] = [
    { tab: "apc", name: "ana de la cruz", status: "active" }, { tab: "apc", name: "BEN ONEIL", status: "paused" }, { tab: "apc", name: "Cid Twin", status: "completed" },
    { tab: "apc", name: "Dan Long", status: "active" }, { tab: "onboarding", name: "Nobody Known", status: "onboarding" },
  ];
  assert.deepEqual(matchLarkRows({ sheet1, rows }).map(found => [found.match, found.contactIds]), [
    ["exact", ["c-ana"]], ["exact", ["c-ben"]], ["ambiguous", ["c-cid1", "c-cid2"]], ["possible", ["c-dan"]], ["none", []],
  ]);
});

test("the seed preview: only tab rows, tab precedence (AC 6), VSL only, blank and unknown statuses, and Sheet1 contacts on no tab (AC 4, 5, 5a)", () => {
  const lark: LarkInput = { headers: [], sheet1, rows: [
    { tab: "apc", name: "Ana de la Cruz", status: "active" }, { tab: "onboarding", name: "Ana de la Cruz", status: "onboarding", details: "Payment Status: FULL" },
    { tab: "apc", name: "Ben O'Neil", status: "paused" }, { tab: "apc", name: "Cid Twin", status: "active" }, { tab: "apc", name: "Dan Long", status: "completed" },
    { tab: "onboarding", name: "Eve Both", status: "onboarding", vslOnly: true }, { tab: "onboarding", name: "Nobody Known", status: "onboarding" },
    { tab: "onboarding", name: "Blank Row", status: null }, { tab: "apc", name: "Odd Row", status: null, statusText: "Extended" },
  ] };
  const preview = buildPreview(lark, people, new Map()), row = (id: string) => preview.rows.find(entry => entry.contactId === id)!;
  assert.deepEqual(preview.rows.map(entry => entry.contactId), ["c-ana", "c-ben", "c-dan", "c-eve"], "only contacts a tab row resolved to; Off Tabs and the twins are not rows");
  assert.deepEqual([row("c-ana").status, row("c-ana").selected, row("c-ana").lark.tab, row("c-ana").bothTabs], ["active", true, "apc", true], "Active, Paused & Completed wins over Onboarding");
  assert.deepEqual([row("c-ben").status, row("c-ben").selected], ["paused", true]);
  assert.deepEqual([row("c-dan").status, row("c-dan").selected, row("c-dan").lark.match], ["completed", false, "possible"], "a possible match is listed unticked");
  assert.deepEqual([row("c-eve").status, row("c-eve").vslOnly, row("c-eve").selected], ["onboarding", true, true], "VSL only is Onboarding with the mark");
  assert.deepEqual(preview.unapplied.map(entry => [entry.name, entry.reason, entry.candidates.map(candidate => candidate.contactId)]), [
    ["Blank Row", "blank_status", []], ["Cid Twin", "ambiguous", ["c-cid1", "c-cid2"]], ["Nobody Known", "none", []], ["Odd Row", "unknown_status", []],
  ]);
  assert.equal(preview.unapplied.find(entry => entry.name === "Odd Row")?.statusText, "Extended");
  assert.deepEqual(preview.notOnTab.map(entry => entry.contactId), ["c-cid1", "c-cid2", "c-off"], "Sheet1 contacts no tab row resolved to are listed as not imported");
  assert.deepEqual(preview.counts.matches, { apc: { exact: 2, possible: 1, ambiguous: 1, none: 1 }, onboarding: { exact: 2, possible: 0, ambiguous: 0, none: 2 } }, "every named row counts, blank statuses included");
  assert.deepEqual([preview.counts.new, preview.counts.existing], [4, 0]);
  assert.deepEqual(selectedIds(preview, new Map()), ["c-ana", "c-ben", "c-eve"]);
  assert.deepEqual(selectedIds(preview, new Map([["c-dan", true], ["c-ben", false]])), ["c-ana", "c-dan", "c-eve"]);
  assert.deepEqual(confirmSummary(preview, new Map()), { added: 3, excluded: 1, unapplied: 4, notOnTab: 3 });
});

test("an existing D1 player is listed with its status and never written; two rows of one tab on a contact list the loser as a duplicate", () => {
  const lark: LarkInput = { headers: [], sheet1, rows: [
    { tab: "apc", name: "Dan Long", status: "paused" }, { tab: "apc", name: "Dan Michael Long", status: "completed" }, { tab: "onboarding", name: "Ana de la Cruz", status: "onboarding" },
  ] };
  const preview = buildPreview(lark, people, new Map<string, PlayerStatus>([["c-ana", "active"]])), row = (id: string) => preview.rows.find(entry => entry.contactId === id)!;
  assert.deepEqual([row("c-dan").lark.name, row("c-dan").lark.match, row("c-dan").status], ["Dan Michael Long", "exact", "completed"], "the exact match beats the possible one");
  assert.deepEqual([row("c-ana").currentStatus, row("c-ana").selected], ["active", false]);
  assert.deepEqual(selectedIds(preview, new Map([["c-ana", true]])), ["c-dan"], "an existing player cannot be ticked");
  assert.deepEqual(preview.unapplied.map(entry => [entry.name, entry.reason]), [["Dan Long", "duplicate"]]);
  assert.deepEqual([preview.counts.new, preview.counts.existing], [1, 1]);
});

test("column types: dates, numbers, links, emails, phones and contact IDs", () => {
  assert.deepEqual(["2025-01-05", "Jan 05 2025", "Jan 5th, 2025", "5 Jan 2025", "1/5/2025", "13/1/2025", "Jan 05 2025 10:00 AM", "Feb 30 2025", "Friday", "Payment Plan"].map(parseSheetDate),
    ["2025-01-05", "2025-01-05", "2025-01-05", "2025-01-05", "2025-01-05", "2025-01-13", "2025-01-05", null, null, null]);
  assert.deepEqual(["1,500.00", "$1500", "75 kg", "1.82", "182cm", "Paid"].map(parseSheetNumber), [1500, 1500, 75, 1.82, 182, null]);
  assert.deepEqual([sheetValue("email", "Ann@Example.test"), sheetValue("email", "639171234567"), sheetValue("phone", "+63 917 123 4567"), sheetValue("phone", "Smith")], ["ann@example.test", null, "+63 917 123 4567", null]);
  assert.deepEqual([sheetValue("id", "aBcD1234eFgH5678iJkL"), sheetValue("id", "17"), sheetValue("text", "ann@example.test"), sheetValue("text", "FULL")], ["aBcD1234eFgH5678iJkL", null, null, "FULL"]);
  assert.deepEqual([cellValue("CV Link", "N/A"), sheetValue("date", "-"), sheetValue("number", " ")], [undefined, undefined, undefined], "placeholders and blanks write nothing");
});

const SHEET1_HEADERS = ["Contact Id", "First Name", "Last Name", "Phone", "Email", "Payment Status", "Date of Birth", "Weight (kg)", "CV Link", "Program Status", "Tags", "Primary Position", "Shoe Size", "", ""];
const sheetRow = (id: string, first: string, last: string, extra: Partial<Record<string, string>> = {}) => {
  const values: Record<string, string> = { Phone: "+63 917 000 0000", Email: `${first.toLowerCase()}@example.test`, "Payment Status": "FULL", "Date of Birth": "Mar 04 2007", "Weight (kg)": "75", "CV Link": "https://cv.example.test/1", "Program Status": "", Tags: "pro_pathway, shortlist_completed", "Primary Position": "CB", "Shoe Size": "42", ...extra } as Record<string, string>;
  return [id, first, last, ...SHEET1_HEADERS.slice(3).map(header => values[header] ?? "")];
};

test("the workbook (AC 1): every Sheet1 column read and type checked, blank headers ignored, a misaligned export refused with each failing column named", () => {
  const sheets = {
    " sheet1 ": [SHEET1_HEADERS, sheetRow("aAnnOne000000000001", "Ann", "One"), ["", "No", "Id"]],
    "Active, Paused & Completed": [["Export"], ["Player Name", "Status", "Window"], ["Ann One", "Paused", "Single"], ["", ""], ["Blank Status", ""], ["Odd Status", "Extended"], ["", "Active"]],
    Onboarding: [["Name", "Status", "Payment Status", "CV Status"], ["Bo Two", "VSL only", "FULL", "Pending"]],
  };
  const read = readLarkWorkbook(sheets);
  assert.ok("lark" in read, JSON.stringify(read));
  assert.deepEqual(read.lark.headers, SHEET1_HEADERS.filter(Boolean), "blank trailing headers are ignored");
  assert.deepEqual(read.lark.sheet1.map(row => [row.contactId, row.firstName, row.values.Email, row.values["Payment Status"], "Contact Id" in row.values]), [["aAnnOne000000000001", "Ann", "ann@example.test", "FULL", false]]);
  assert.deepEqual(read.lark.rows, [
    { tab: "apc", name: "Ann One", status: "paused", details: "Window: Single" }, { tab: "apc", name: "Blank Status", status: null }, { tab: "apc", name: "Odd Status", status: null, statusText: "Extended" },
    { tab: "onboarding", name: "Bo Two", status: "onboarding", vslOnly: true, details: "Payment Status: FULL · CV Status: Pending" },
  ]);
  assert.equal(read.ignored, 1, "a status with no name cannot be listed by name");
  // The real export's fault: every value one column to the right of its header (row numbers under Contact Id, IDs under First Name, emails under Payment Status).
  const shifted = { "Active, Paused & Completed": sheets["Active, Paused & Completed"], Onboarding: sheets.Onboarding, Sheet1: [SHEET1_HEADERS, ["2", ...sheetRow("aAnnOne000000000001", "Ann", "One")], ["3", ...sheetRow("aBoTwo0000000000002", "Bo", "Two")]] };
  const refused = readLarkWorkbook(shifted);
  assert.ok("missing" in refused);
  for (const column of ["Contact Id", "Phone", "Email", "Payment Status", "Date of Birth", "Weight (kg)"]) assert.ok(refused.missing.some(line => line.startsWith(`Column "${column}"`)), `${column} is named`);
  assert.ok(!refused.missing.some(line => line.startsWith('Column "CV Link"')), "issue #542: a link column is text saved as typed and never refuses the file");
  assert.match(refused.missing.find(line => line.startsWith('Column "Payment Status"'))!, /should hold text, not an email address, but 2 values do not \(row 2, 3\)/);
  const broken = readLarkWorkbook({ Sheet1: [["Contact Id", "First Name"]], Onboarding: [["Name", "Payment"]] });
  assert.deepEqual("missing" in broken && broken.missing, [
    'The tab "Sheet1" needs the columns Contact Id, First Name and Last Name.', 'The tab "Active, Paused & Completed" is missing.', 'The tab "Onboarding" needs a Player Name (or Name) column and a Status column.',
  ]);
  assert.deepEqual(["Active", "paused", "Completed", "Onboarding", "VSL only", "", "Extended"].map(larkStatus),
    [{ status: "active" }, { status: "paused" }, { status: "completed" }, { status: "onboarding" }, { status: "onboarding", vslOnly: true }, null, null]);
  assert.deepEqual(checkColumns(["Email"], [{ values: { Email: "x" } }]).map(problem => [problem.header, problem.count]), [["Email", 1]], "the server runs the same check");
});

test("Sheet1 to D1 (AC 7): standard fields, custom fields by GHL field key, unmapped headers listed, the GHL rule over Tags and Program Status", () => {
  const fields = [...FIELDS, { id: "pps", name: "Payment Status", fieldKey: "contact.payment_status" }, { id: "wk", name: "Weight (kg)", fieldKey: "contact.weight_kg" }, { id: "cvl", name: "CV Link", fieldKey: "contact.cv_link" }];
  const headers = mapHeaders(SHEET1_HEADERS.filter(Boolean), fields);
  assert.deepEqual(headers.unmapped, [{ header: "Shoe Size", reason: "no_field" }]);
  assert.equal(headers.fields.get("Program Status"), "ps", "a field with no key is kept under its ID");
  const read = readLarkWorkbook({ Sheet1: [SHEET1_HEADERS, sheetRow("aAnnOne000000000001", "ann", "one", { "Program Status": "Pause" })], "Active, Paused & Completed": [["Name", "Status"]], Onboarding: [["Name", "Status"]] });
  assert.ok("lark" in read);
  const contact = sheetContactCopy(read.lark.sheet1[0], headers, fields, matchFieldDefs(fields), "customer");
  assert.deepEqual([contact.contactId, contact.name, contact.email, contact.ghlStatus], ["aAnnOne000000000001", "Ann One", "ann@example.test", "paused"], "Program Status Pause: the GHL rule's baseline");
  assert.deepEqual({ ...contact.copy, custom: undefined }, { id: "aAnnOne000000000001", type: "customer", firstName: "ann", lastName: "one", email: "ann@example.test", phone: "+63 917 000 0000", dateOfBirth: "2007-03-04", tags: ["pro_pathway", "shortlist_completed"], custom: undefined });
  assert.deepEqual(contact.copy.custom, { "contact.payment_status": "FULL", "contact.weight_kg": 75, "contact.cv_link": "https://cv.example.test/1", ps: "Pause", pp: "CB" });
  const list = JSON.parse(contact.listJson) as Record<string, unknown>;
  assert.deepEqual([list.dateOfBirth, list.positions, list.cvUrl], ["2007-03-04", ["CB"], "https://cv.example.test/1"], "the Players list reads the sheet's values");
});

test("the list snapshot is the Players row with the date of birth instead of the age", () => {
  const row = importContact({ ...person("c-1", "zoe", "kay", { tags: ACTIVE, position: "CB (3/4)" }), dateOfBirth: "2007-03-04T00:00:00Z" }, defs);
  assert.deepEqual([row.firstName, row.lastName, row.name, row.ghlStatus], ["zoe", "kay", "Zoe Kay", "active"]);
  const list = JSON.parse(row.listJson) as Record<string, unknown>;
  assert.equal(list.dateOfBirth, "2007-03-04");
  assert.equal("age" in list, false);
  assert.deepEqual(list.positions, ["CB"]);
  assert.equal(list.id, "c-1");
});

/* Issue #542: the 10 link columns are text, saved as typed. */
const LINK_COLUMNS = ["Video Highlight", "Transfermarkt Link", "Full Match Link", "CV Link", "Video Review Link", "Completed Video Link", "Video Resource Link",
  "Revisions Review Link", "Revisions Resource Link", "Revision Completed Link"];

test("issue #542 AC 1 to 3: every link column saved as typed, never refused, placeholders still empty", () => {
  assert.deepEqual([...LINK_HEADERS].sort(), LINK_COLUMNS.map(header => header.toLowerCase()).sort(), "the 10 link columns");
  const fields = LINK_COLUMNS.map((name, index) => ({ id: `l${index}`, fieldKey: `contact.link_${index}`, name }));
  const headers = mapHeaders(["Contact Id", "First Name", "Last Name", ...LINK_COLUMNS], fields);
  assert.equal(headers.unmapped.length, 0);
  const cases: [string, string | undefined][] = [
    ["sent by email", "sent by email"], // AC 1: no link, not refused, stored exactly
    ["youtu.be/abc ; www.veo.co/x", "youtu.be/abc ; www.veo.co/x"], // AC 2: no https:// added, no joining
    ["Half 1 youtu.be/a  and half 2 https://youtu.be/b", "Half 1 youtu.be/a  and half 2 https://youtu.be/b"], // inner spaces kept
    ["coach@example.test", "coach@example.test"], // an email in a link column is not refused either
    ["  https://example.test/x  ", "https://example.test/x"], // outer spaces only are trimmed
    ["N/A", undefined], ["none", undefined], ["-", undefined], ["—", undefined], ["", undefined], // AC 3
  ];
  for (const header of LINK_COLUMNS) {
    for (const [raw, stored] of cases) {
      assert.equal(cellValue(header, raw), stored, `${header}: ${JSON.stringify(raw)}`);
      assert.deepEqual(checkColumns([header], [{ row: 2, values: { [header]: raw } }]), [], `${header}: ${JSON.stringify(raw)} is not refused`);
    }
  }
  // Through the workbook reader and the contact copy, as the import writes it: a line break and a double space in a link cell are kept.
  const values = ["sent by email", "youtu.be/abc ; www.veo.co/x", "N/A", "none", "-", "—", "Half 1 youtu.be/a\nand half 2  https://youtu.be/b", "drive.google.com/file/d/1", "www.transfermarkt.com/p", "vimeo.com/9"];
  const read = readLarkWorkbook({ Sheet1: [["Contact Id", "First Name", "Last Name", ...LINK_COLUMNS], ["aAnnOne000000000001", "Ann", "One", ...values]], "Active, Paused & Completed": [["Name", "Status"]], Onboarding: [["Name", "Status"]] });
  assert.ok("lark" in read, JSON.stringify(read));
  const contact = sheetContactCopy(read.lark.sheet1[0], headers, fields, matchFieldDefs(fields), "customer");
  assert.deepEqual(contact.copy.custom, {
    "contact.link_0": "sent by email", "contact.link_1": "youtu.be/abc ; www.veo.co/x", "contact.link_6": "Half 1 youtu.be/a\nand half 2  https://youtu.be/b",
    "contact.link_7": "drive.google.com/file/d/1", "contact.link_8": "www.transfermarkt.com/p", "contact.link_9": "vimeo.com/9",
  });
});
