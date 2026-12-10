import assert from "node:assert/strict";
import test from "node:test";
import { applyRequest, buildPreview, importContact } from "../src/lib/player-import";
import type { PlayerStatus } from "../src/lib/player-import";
import { matchFieldDefs, playerList } from "../src/lib/players";
import type { PlayerTab } from "../src/lib/players";
import { applyImport } from "../src/server/player-import";
import type { AccountDeps } from "../src/server/player-accounts";
import { planGhlStatus, runSync } from "../src/server/player-sync";
import { configFor, count, fakeGhl, FIELDS, ghlFetch, importWorld, person, statuses } from "./player-import-fixtures";
import type { FakeGhl } from "./player-import-fixtures";

/*
 * Issue #526 (epic #500): ONE case-insensitive GHL status rule for the seed and the sync, pinned row by row; the sync creates an invited account with no email for each
 * player it adds (the seed's code path, #486); an existing player's status never moves only because the matching got looser (decision 5). Every contact is made up.
 */
const defs = matchFieldDefs(FIELDS);

/** The PRD table, one row each, in the order the checks run. `ps` is the Program Status. */
const TABLE: { row: string; tags: string[]; ps: string; status: PlayerTab | null }[] = [
  { row: "tag program_completed", tags: ["program_completed"], ps: "", status: "completed" },
  { row: "Program Status = Pause", tags: ["pro_pathway"], ps: "Pause", status: "paused" },
  { row: "no pro_pathway tag", tags: ["shortlist_completed"], ps: "", status: null },
  { row: "pro_pathway + shortlist_completed", tags: ["pro_pathway", "shortlist_completed"], ps: "", status: "active" },
  { row: "pro_pathway, Program Status empty", tags: ["pro_pathway"], ps: "", status: "onboarding" },
  { row: "pro_pathway with another Program Status", tags: ["pro_pathway"], ps: "Extended", status: null },
];

test("the rule: every row of the table, in order, first match wins", () => {
  for (const entry of TABLE) assert.equal(playerList(entry.tags, entry.ps), entry.status, entry.row);
  assert.equal(playerList(["program_completed", "pro_pathway"], "Pause"), "completed", "Completed is checked before Paused");
  assert.equal(playerList([], "Pause"), "paused", "Paused is checked before pro_pathway");
  assert.equal(playerList(["pro_pathway", "shortlist_completed"], "Pause"), "paused", "Paused is checked before Active");
});

test("decision 1: pro_pathway + shortlist_completed + another Program Status (Extended) is Active", () => {
  assert.equal(playerList(["pro_pathway", "shortlist_completed"], "Extended"), "active");
  assert.equal(playerList(["pro_pathway", "shortlist_completed"], " extended "), "active");
});

test("case and spaces: Pause or Paused in any case is Paused; tags in any case count", () => {
  for (const ps of ["Pause", "Paused", "pause", "paused", "PAUSE", "PAUSED", "  Paused  "]) assert.equal(playerList(["pro_pathway"], ps), "paused", ps);
  assert.equal(playerList(["Program_Completed"], ""), "completed");
  assert.equal(playerList(["PROGRAM_COMPLETED"], ""), "completed");
  assert.equal(playerList(["PRO_PATHWAY"], ""), "onboarding");
  assert.equal(playerList([" Pro_Pathway ", "Shortlist_Completed"], ""), "active");
  assert.equal(playerList(["pro_pathway"], "Pauses"), null, "only Pause and Paused, not any word that starts so");
  assert.equal(playerList(["pro_pathway"], "   "), "onboarding", "a blank Program Status is empty");
});

/** One GHL contact per table row, plus the case variants, as `person` fixtures. */
const ROW_CONTACTS = [
  person("c-row1", "Cora", "Completed", { tags: ["program_completed"] }),
  person("c-row2", "Paula", "Pause", { tags: ["pro_pathway"], ps: "Pause" }),
  person("c-row3", "Nora", "Nopath", { tags: ["shortlist_completed"] }),
  person("c-row4", "Ari", "Active", { tags: ["pro_pathway", "shortlist_completed"] }),
  person("c-row5", "Oli", "Onboarding", { tags: ["pro_pathway"] }),
  person("c-row6", "Eli", "Extended", { tags: ["pro_pathway"], ps: "Extended" }),
  person("c-ovl", "Ovi", "Overlap", { tags: ["pro_pathway", "shortlist_completed"], ps: "Extended" }),
  person("c-cap1", "Pia", "Paused", { tags: ["pro_pathway"], ps: "Paused" }),
  person("c-cap2", "Pim", "Lower", { tags: ["pro_pathway"], ps: "pause" }),
  person("c-cap3", "Pat", "Upper", { tags: ["pro_pathway"], ps: "PAUSE" }),
  person("c-cap4", "Cal", "Mixed", { tags: ["Program_Completed"] }),
  person("c-cap5", "Pru", "Upper", { tags: ["PRO_PATHWAY"] }),
];
const EXPECTED: Record<string, PlayerTab | null> = {
  "c-row1": "completed", "c-row2": "paused", "c-row3": null, "c-row4": "active", "c-row5": "onboarding", "c-row6": null,
  "c-ovl": "active", "c-cap1": "paused", "c-cap2": "paused", "c-cap3": "paused", "c-cap4": "completed", "c-cap5": "onboarding",
};

test("seed preview (criteria 1 to 5): a contact with no Lark row gets the table's status and is ticked; a skipped one is unticked with 'not in list' and an admin may still pick a status", () => {
  const contacts = ROW_CONTACTS.map(contact => importContact(contact, defs));
  const preview = buildPreview(contacts, [], { sheet1: [], rows: [] }), row = (id: string) => preview.rows.find(entry => entry.contactId === id)!;
  assert.equal(preview.seed, true);
  for (const [id, status] of Object.entries(EXPECTED)) {
    const entry = row(id);
    assert.equal(entry.ghlStatus, status, `${id}: GHL rule`);
    assert.equal(entry.proposedStatus, status, `${id}: proposed`);
    assert.equal(entry.selected, status !== null, `${id}: ticked only with a status`);
    assert.equal(entry.warnings.includes("not_in_list"), status === null, `${id}: 'not in list' only when skipped`);
    assert.equal(entry.action, status === null ? "skip" : "new", id);
  }
  // Criterion 5: an admin picks Onboarding for the Extended contact; the rest of the request is the ticked rows.
  const request = applyRequest(preview, new Map([["c-row6", { selected: true, status: "onboarding" as PlayerStatus }]]));
  assert.deepEqual(Object.fromEntries(request.newRows.map(entry => [entry.contactId, entry.status])), {
    "c-row1": "completed", "c-row2": "paused", "c-row4": "active", "c-row5": "onboarding", "c-row6": "onboarding",
    "c-ovl": "active", "c-cap1": "paused", "c-cap2": "paused", "c-cap3": "paused", "c-cap4": "completed", "c-cap5": "onboarding",
  });
});

let ghl: FakeGhl = fakeGhl();
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = ((input: unknown, init?: RequestInit) => ghlFetch(ghl)(input as string, init)) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

/** Account settings as production has them, and no mailer at all: the type has no place for one (issue #486). */
const accountDeps = (database: D1Database): AccountDeps => ({ database, environment: "production", testRecipients: ["delivered@resend.dev"] });
const sync = (database: D1Database, accounts?: AccountDeps) => runSync(database, "cron", async () => configFor(ghl), accounts);
const accountOf = (database: D1Database, contactId: string) => database.prepare(`SELECT a.id, a.email, a.role, a.status, a.password_hash, a.must_change_password, p.created_by
  FROM player_account_contacts p JOIN account a ON a.id = p.account_id WHERE p.contact_id = ?`).bind(contactId).first<Record<string, unknown>>();

test("sync (criteria 1, 3, 4, 6): adds every listed contact with the same rule as the seed, case variants included; each added player gets an invited account and no email; a second run creates nothing", async () => {
  const { proxy, database } = await importWorld();
  try {
    // The seed adds nobody: every contact is unticked, so the sync adds all the listed ones (decision 4: "including players an admin unticked at seed").
    ghl = fakeGhl(ROW_CONTACTS);
    await applyImport(configFor(ghl), database, { id: "admin-1" }, { seed: true, newRows: [], refreshIds: [] }, accountDeps(database));
    const run = await sync(database, accountDeps(database));
    assert.equal(run.status, "done");
    const listed = Object.fromEntries(Object.entries(EXPECTED).filter(([, status]) => status !== null));
    assert.deepEqual(await statuses(database), Object.fromEntries(Object.entries(listed).sort(([a], [b]) => a.localeCompare(b))), "the sync adds with the seed's rule");
    assert.equal(run.added, Object.keys(listed).length);
    for (const id of Object.keys(listed)) {
      const account = await accountOf(database, id);
      assert.deepEqual([account?.email, account?.role, account?.status, account?.password_hash, account?.must_change_password, account?.created_by],
        [`${id}@example.test`, "player", "invited", null, 0, "sync"], `${id}: a password-less invited account`);
    }
    assert.equal(await count(database, "invitations"), 0, "no invitation, so no email");
    assert.equal(await count(database, "account WHERE role = 'player'"), Object.keys(listed).length);
    // Idempotent: a rerun adds nobody and creates no second account.
    const again = await sync(database, accountDeps(database));
    assert.deepEqual([again.status, again.added], ["done", 0]);
    assert.equal(await count(database, "account WHERE role = 'player'"), Object.keys(listed).length);
    assert.equal(await count(database, "player_account_contacts"), Object.keys(listed).length);
  } finally { await proxy.dispose(); }
});

test("sync accounts follow the seed's email rule: no, invalid or shared email gets none; an email that already has an account is never duplicated", async () => {
  const { proxy, database } = await importWorld();
  try {
    ghl = fakeGhl([]);
    await applyImport(configFor(ghl), database, { id: "admin-1" }, { seed: true, newRows: [], refreshIds: [] });
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('p-old','Old Login','taken@example.test','player','active',1)").run();
    const onb = ["pro_pathway"];
    ghl.contacts = [
      person("c-ok", "Okay", "Email", { tags: onb }), person("c-none", "No", "Email", { tags: onb, email: "" }), person("c-bad", "Bad", "Email", { tags: onb, email: "not-an-email" }),
      person("c-sh1", "Shared", "One", { tags: onb, email: "shared@example.test" }), person("c-sh2", "Shared", "Two", { tags: onb, email: "shared@example.test" }),
      person("c-taken", "Taken", "Email", { tags: onb, email: "TAKEN@example.test" }),
    ];
    assert.equal((await sync(database, accountDeps(database))).added, 6);
    assert.ok(await accountOf(database, "c-ok"));
    for (const id of ["c-none", "c-bad", "c-sh1", "c-sh2", "c-taken"]) assert.equal(await accountOf(database, id), null, id);
    assert.equal(await count(database, "account WHERE lower(email) = 'taken@example.test'"), 1, "the existing account is not duplicated");
    const old = await database.prepare("SELECT status, role FROM account WHERE id = 'p-old'").first<Record<string, unknown>>();
    assert.deepEqual([old?.status, old?.role], ["active", "player"], "and not changed");
    assert.equal(await count(database, "invitations"), 0);
  } finally { await proxy.dispose(); }
});

test("sync without account settings adds players and makes no account (Create accounts finishes it)", async () => {
  const { proxy, database } = await importWorld();
  try {
    ghl = fakeGhl([]);
    await applyImport(configFor(ghl), database, { id: "admin-1" }, { seed: true, newRows: [], refreshIds: [] });
    ghl.contacts = [person("c-ok", "Okay", "Email", { tags: ["pro_pathway"] })];
    assert.equal((await sync(database)).added, 1);
    assert.equal(await count(database, "player_account_contacts"), 0);
  } finally { await proxy.dispose(); }
});

test("planGhlStatus (decision 5): an unmarked row (before migration 0106) is recorded and marked once, never copied; a marked row copies every GHL change", () => {
  const row = (status: PlayerTab, seen: PlayerTab | null, marked: boolean) => ({ contactId: "c", status, seen, newFlow: false, marked });
  assert.deepEqual(planGhlStatus(row("active", "active", false), "paused"), { contactId: "c", from: "active", seen: "active", ghl: "paused", change: false }, "unmarked: recorded only");
  assert.equal(planGhlStatus(row("active", "active", false), "active")?.change, false, "unmarked and equal: still recorded, so it gets the marker");
  assert.equal(planGhlStatus(row("active", "active", true), "paused")?.change, true, "marked: a GHL change is copied");
  assert.equal(planGhlStatus(row("active", "active", true), "active"), null, "marked and unchanged: nothing");
  assert.equal(planGhlStatus(row("active", null, true), "paused")?.change, true, "marked, GHL no list → Paused: a change (QA fix 2)");
  assert.equal(planGhlStatus(row("active", null, true), "active")?.change, false, "marked, GHL no list → the admin's pick: recorded, nothing to change");
  assert.equal(planGhlStatus(row("active", null, true), null), null, "marked, still in no list: nothing");
  assert.equal(planGhlStatus(row("paused", "paused", true), null)?.change, false, "GHL now no list: recorded only, the status stays");
  assert.equal(planGhlStatus(row("active", null, false), null)?.change, false, "unmarked, no list: recorded so it gets the marker");
});

test("migration 0106: every row added by the seed, the sync or import by email is marked", async () => {
  const { proxy, database } = await importWorld();
  try {
    ghl = fakeGhl([person("c-seed", "Sid", "Seed", { tags: ["pro_pathway"] })]);
    await applyImport(configFor(ghl), database, { id: "admin-1" }, { seed: true, newRows: [{ contactId: "c-seed", status: "onboarding" }], refreshIds: [] });
    ghl.contacts.push(person("c-sync", "Syd", "Sync", { tags: ["pro_pathway"] }));
    await sync(database);
    await database.prepare("INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at) VALUES ('c-other','O','P','o@example.test','onboarding','{}','x','t','t')").run();
    const rules = (await database.prepare("SELECT contact_id, ghl_status_rule FROM player_contacts ORDER BY contact_id").all<{ contact_id: string; ghl_status_rule: number | null }>()).results;
    assert.deepEqual(rules, [{ contact_id: "c-other", ghl_status_rule: 1 }, { contact_id: "c-seed", ghl_status_rule: 1 }, { contact_id: "c-sync", ghl_status_rule: 1 }]);
  } finally { await proxy.dispose(); }
});

test("sync (criterion 7): a row from before this release whose value changes only by the new matching keeps its status on its first sync and gets the marker; a real change after that applies; an exact Pause still works", async () => {
  const { proxy, database } = await importWorld();
  try {
    ghl = fakeGhl([person("c-ex", "Exi", "Sting", { tags: ["pro_pathway", "shortlist_completed"], ps: "Paused" }), person("c-cap", "Cap", "Sting", { tags: ["PRO_PATHWAY"] }),
      person("c-pau", "Pau", "Exact", { tags: ["pro_pathway", "shortlist_completed"] })]);
    await applyImport(configFor(ghl), database, { id: "admin-1" }, { seed: true, newRows: [{ contactId: "c-ex", status: "active" }, { contactId: "c-cap", status: "onboarding" }, { contactId: "c-pau", status: "active" }], refreshIds: [] });
    // As the code before #526 left them: Exi Active ("Paused" was not "Pause"), Cap not in a list ("PRO_PATHWAY" was not "pro_pathway"); no marker.
    await database.prepare("UPDATE player_contacts SET ghl_status = CASE contact_id WHEN 'c-cap' THEN NULL ELSE 'active' END, ghl_status_rule = NULL").run();
    const seen = async () => Object.fromEntries((await database.prepare("SELECT contact_id, ghl_status, ghl_status_rule FROM player_contacts ORDER BY contact_id").all<{ contact_id: string; ghl_status: string | null; ghl_status_rule: number | null }>()).results.map(row => [row.contact_id, `${row.ghl_status}/${row.ghl_status_rule}`]));
    assert.equal((await sync(database)).status, "done");
    assert.deepEqual(await statuses(database), { "c-cap": "onboarding", "c-ex": "active", "c-pau": "active" }, "first sync: no status moves");
    assert.deepEqual(await seen(), { "c-cap": "onboarding/1", "c-ex": "paused/1", "c-pau": "active/1" }, "the #526 value is recorded and marked");
    assert.equal(await count(database, "player_status_events"), 0);
    assert.equal((await sync(database)).status, "done");
    assert.deepEqual(await statuses(database), { "c-cap": "onboarding", "c-ex": "active", "c-pau": "active" }, "a second run changes nothing");
    // Real GHL changes now apply: Exi completed, Pau paused with the exact "Pause", Cap's tag in other capitals (the same status).
    ghl.contacts = [person("c-ex", "Exi", "Sting", { tags: ["pro_pathway", "Program_Completed"] }), person("c-cap", "Cap", "Sting", { tags: ["Pro_Pathway"] }),
      person("c-pau", "Pau", "Exact", { tags: ["pro_pathway", "shortlist_completed"], ps: "Pause" })];
    assert.equal((await sync(database)).status, "done");
    assert.deepEqual(await statuses(database), { "c-cap": "onboarding", "c-ex": "completed", "c-pau": "paused" });
    assert.equal(await count(database, "player_status_events"), 2);
  } finally { await proxy.dispose(); }
});
