import assert from "node:assert/strict";
import test from "node:test";
import { readLarkWorkbook, larkStatus } from "../src/lib/lark-sheet";
import { applyRequest, buildPreview, confirmSummary, importContact, matchLarkRows, normalizeName } from "../src/lib/player-import";
import type { ExistingPlayer, ImportContact, LarkInput, PlayerStatus } from "../src/lib/player-import";
import { matchFieldDefs } from "../src/lib/players";
import { ACTIVE, COMPLETED, FIELDS, ONBOARDING, person } from "./player-import-fixtures";

/* The pure part of the import (plan 0083, PR A step 2), against fixtures shaped like the Lark sheet. Every name is made up. */
const defs = matchFieldDefs(FIELDS);
const contact = (id: string, first: string, last: string, options: Parameters<typeof person>[3] = {}): ImportContact => importContact(person(id, first, last, options), defs);
const sheet1 = [
  { contactId: "c-ana", firstName: "Ána", lastName: "Dé la Cruz" },
  { contactId: "c-ben", firstName: "Ben", lastName: "O'Neil" },
  { contactId: "c-cid1", firstName: "Cid", lastName: "Twin" }, { contactId: "c-cid2", firstName: "Cid", lastName: "Twin" },
  { contactId: "c-dan", firstName: "Dan Michael", lastName: "Long" },
  { contactId: "c-eve", firstName: "Eve", lastName: "Both" },
  { contactId: "c-gone", firstName: "Gus", lastName: "Gone" },
];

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

test("the seed preview: tab precedence, pre-selection, warnings, the panel and the counts", () => {
  const contacts = [
    contact("c-ana", "Ána", "Dé la Cruz", { tags: ONBOARDING }), contact("c-ben", "Ben", "O'Neil", { tags: ACTIVE, ps: "Pause" }), contact("c-cid1", "Cid", "Twin", { tags: ACTIVE }),
    contact("c-cid2", "Cid", "Twin", { tags: ACTIVE }), contact("c-dan", "Dan Michael", "Long", { tags: ACTIVE }), contact("c-eve", "Eve", "Both"), contact("c-fay", "Fay", "Fresh", { tags: COMPLETED }),
    contact("c-hal", "Hal", "Nolist"),
  ];
  const lark: LarkInput = { sheet1, rows: [
    { tab: "apc", name: "Ana de la Cruz", status: "active" }, { tab: "onboarding", name: "Ana de la Cruz", status: "onboarding", details: "Payment Status: FULL" },
    { tab: "apc", name: "Ben O'Neil", status: "paused" }, { tab: "apc", name: "Cid Twin", status: "active" }, { tab: "apc", name: "Dan Long", status: "completed" },
    { tab: "onboarding", name: "Eve Both", status: "onboarding" }, { tab: "apc", name: "Gus Gone", status: "active" }, { tab: "onboarding", name: "Nobody Known", status: "onboarding" },
  ] };
  const preview = buildPreview(contacts, [], lark), row = (id: string) => preview.rows.find(entry => entry.contactId === id)!;
  assert.equal(preview.seed, true);
  assert.deepEqual([row("c-ana").proposedStatus, row("c-ana").selected, row("c-ana").lark?.tab, row("c-ana").warnings], ["active", true, "apc", ["both_tabs", "lark_disagrees"]], "Active, Paused & Completed wins and is flagged");
  assert.deepEqual([row("c-ben").proposedStatus, row("c-ben").selected, row("c-ben").warnings], ["paused", true, []], "Lark and the GHL rule agree");
  assert.deepEqual([row("c-dan").action, row("c-dan").proposedStatus, row("c-dan").selected, row("c-dan").lark?.match], ["new", "completed", false, "possible"], "a possible match is proposed, not selected");
  assert.deepEqual([row("c-eve").action, row("c-eve").proposedStatus, row("c-eve").selected, row("c-eve").warnings], ["new", "onboarding", true, ["not_in_list", "lark_disagrees"]], "a Lark-matched contact in no list is pre-selected with its Lark status");
  assert.deepEqual([row("c-fay").action, row("c-fay").proposedStatus, row("c-fay").selected], ["new", "completed", true], "no Lark row: the GHL rule");
  assert.deepEqual([row("c-hal").action, row("c-hal").proposedStatus, row("c-hal").selected, row("c-hal").warnings], ["skip", null, false, ["not_in_list"]]);
  assert.deepEqual([row("c-cid1").lark, row("c-cid1").proposedStatus], [undefined, "active"], "an ambiguous Lark row applies to neither twin");
  assert.deepEqual(preview.unapplied.map(entry => [entry.name, entry.reason, entry.candidates.map(candidate => candidate.contactId)]), [
    ["Cid Twin", "ambiguous", ["c-cid1", "c-cid2"]], ["Gus Gone", "not_in_ghl", ["c-gone"]], ["Nobody Known", "none", []],
  ]);
  assert.equal(preview.unapplied[1].candidates[0].name, "Gus Gone", "a candidate GHL did not return is named from Sheet1");
  assert.deepEqual(preview.counts.matches, { apc: { exact: 3, possible: 1, ambiguous: 1, none: 0 }, onboarding: { exact: 2, possible: 0, ambiguous: 0, none: 1 } });
  assert.deepEqual(preview.counts.actions, { new: 7, refresh: 0, no_change: 0, skip: 1 });
  // Unmatched and ambiguous Lark rows never block Confirm: the request is built from the contact rows alone.
  const request = applyRequest(preview, new Map());
  assert.deepEqual(request.newRows.map(entry => `${entry.contactId}:${entry.status}`), ["c-ana:active", "c-ben:paused", "c-cid1:active", "c-cid2:active", "c-eve:onboarding", "c-fay:completed"]);
  assert.deepEqual(confirmSummary(preview, new Map([["c-fay", { selected: false, status: "completed" as PlayerStatus }]])), { added: 5, refreshed: 0, excluded: 3, syncWillAdd: 2, unapplied: 3 }, "excluded: Fay, Dan and Hal; the sync adds Fay and Dan");
});

test("two Lark rows of one tab on the same contact: one applies, the other is listed as matching a contact another row took, never dropped", () => {
  const contacts = [contact("c-ana", "Ána", "Dé la Cruz", { tags: ACTIVE }), contact("c-dan", "Dan Michael", "Long", { tags: ACTIVE })];
  const lark: LarkInput = { sheet1, rows: [
    { tab: "apc", name: "Dan Long", status: "paused" }, { tab: "apc", name: "Dan Michael Long", status: "completed" },
    { tab: "onboarding", name: "Ana de la Cruz", status: "onboarding" }, { tab: "onboarding", name: "ANA DE LA CRUZ", status: "active" },
  ] };
  const preview = buildPreview(contacts, [], lark), row = (id: string) => preview.rows.find(entry => entry.contactId === id)!;
  assert.deepEqual([row("c-dan").lark?.name, row("c-dan").lark?.match, row("c-dan").proposedStatus, row("c-dan").warnings.includes("both_tabs")], ["Dan Michael Long", "exact", "completed", false], "the exact match beats the possible one");
  assert.deepEqual([row("c-ana").lark?.name, row("c-ana").proposedStatus], ["Ana de la Cruz", "onboarding"], "between equals the first row stays");
  assert.deepEqual(preview.unapplied.map(entry => [entry.name, entry.reason, entry.candidates.map(candidate => candidate.contactId)]), [["ANA DE LA CRUZ", "duplicate", ["c-ana"]], ["Dan Long", "duplicate", ["c-dan"]]]);
  assert.equal(confirmSummary(preview, new Map()).unapplied, 2);
});

test("a later import: an existing player keeps its status and only refreshes; a skipped contact is included with the admin's status", () => {
  const ann = contact("c-ann", "Ann", "Kept", { tags: COMPLETED }), bo = contact("c-bo", "Bo", "Same", { tags: ACTIVE }), hal = contact("c-hal", "Hal", "Nolist");
  const existing: ExistingPlayer[] = [
    { contactId: "c-ann", firstName: "Ann", lastName: "Old", email: ann.email, status: "paused", listJson: ann.listJson, contactJson: JSON.stringify(ann.copy) },
    { contactId: "c-bo", firstName: "Bo", lastName: "Same", email: bo.email, status: "active", listJson: bo.listJson, contactJson: JSON.stringify(bo.copy) },
    { contactId: "c-left", firstName: "Lee", lastName: "Left", email: "lee@example.test", status: "onboarding", listJson: "{}", contactJson: "{}" },
  ];
  const preview = buildPreview([ann, bo, hal], existing), row = (id: string) => preview.rows.find(entry => entry.contactId === id)!;
  assert.equal(preview.seed, false);
  assert.equal(preview.counts.matches, undefined);
  assert.deepEqual([row("c-ann").action, row("c-ann").currentStatus, row("c-ann").proposedStatus, row("c-ann").selected], ["refresh", "paused", "paused", true], "status kept even though GHL says completed");
  assert.deepEqual([row("c-bo").action, row("c-bo").selected], ["no_change", false]);
  assert.deepEqual([row("c-left").action, row("c-left").warnings], ["no_change", ["not_in_ghl"]], "a D1 player GHL did not return stays, with a warning");
  const request = applyRequest(preview, new Map([["c-hal", { selected: true, status: "active" as PlayerStatus }], ["c-left", { selected: true, status: null }]]));
  assert.deepEqual(request, { seed: false, newRows: [{ contactId: "c-hal", status: "active" }], refreshIds: ["c-ann"] });
  assert.deepEqual(applyRequest(preview, new Map([["c-hal", { selected: true, status: null }]])).newRows, [], "a skipped row with no status sends nothing");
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

test("the Lark workbook: the needed columns only, header rows found, blank rows skipped, and what is missing named", () => {
  const sheets = {
    " sheet1 ": [["Contact Id", "First Name", "Last Name", "Email", "Tags"], ["c-1", "Ann", "One", "secret@example.test", "x"], ["", "No", "Id"]],
    "Active, Paused & Completed": [["Lark export"], ["Player Name", "Status", "Window"], ["Ann One", "Active", "Single"], ["", ""], ["Blank Status", ""], ["Odd Status", "Extended"]],
    Onboarding: [["Name", "Status", "Payment Status", "CV Status"], ["Bo Two", "Onboarding", "FULL", "Pending"]],
  };
  const read = readLarkWorkbook(sheets);
  assert.ok("lark" in read);
  assert.deepEqual(read.lark.sheet1, [{ contactId: "c-1", firstName: "Ann", lastName: "One" }], "no email or tags leave the browser");
  assert.deepEqual(read.lark.rows, [{ tab: "apc", name: "Ann One", status: "active", details: "Window: Single" }, { tab: "onboarding", name: "Bo Two", status: "onboarding", details: "Payment Status: FULL · CV Status: Pending" }]);
  assert.equal(read.ignored, 2, "a blank or unknown status gets no Lark status");
  assert.deepEqual(read.unknownStatuses, ["Extended"], "the unrecognised values are named; a blank one is not");
  const broken = readLarkWorkbook({ Sheet1: [["Contact Id", "First Name"]], Onboarding: [["Name", "Payment"]] });
  assert.deepEqual("missing" in broken && broken.missing, [
    'The tab "Sheet1" needs the columns Contact Id, First Name and Last Name.', 'The tab "Active, Paused & Completed" is missing.', 'The tab "Onboarding" needs a Player Name (or Name) column and a Status column.',
  ]);
  assert.deepEqual(["Active", "paused", "Completed", "Onboarding", "", "Extended"].map(larkStatus), ["active", "paused", "completed", "onboarding", null, null]);
});
