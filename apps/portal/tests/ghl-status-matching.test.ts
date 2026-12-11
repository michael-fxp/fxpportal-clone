import assert from "node:assert/strict";
import test from "node:test";
import { playerList } from "../src/lib/players";
import type { PlayerTab } from "../src/lib/players";
import type { AccountDeps } from "../src/server/player-accounts";
import { planGhlStatus, runSync } from "../src/server/player-sync";
import { configFor, count, fakeGhl, ghlFetch, importWorld, person, statuses, seedPlayers } from "./player-import-fixtures";
import type { FakeGhl } from "./player-import-fixtures";

/*
 * Issue #526 (epic #500): ONE case-insensitive GHL status rule for the seed's baseline and the sync, pinned row by row; an existing player's status never moves only
 * because the matching got looser (decision 5). Issue #532: the sync never adds a player. Every contact is made up.
 */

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

let ghl: FakeGhl = fakeGhl();
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = ((input: unknown, init?: RequestInit) => ghlFetch(ghl)(input as string, init)) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

/** Account settings as production has them, and no mailer at all: the type has no place for one (issue #486). */
const accountDeps = (database: D1Database): AccountDeps => ({ database, environment: "production", testRecipients: ["delivered@resend.dev"] });
const sync = (database: D1Database) => runSync(database, "cron", async () => configFor(ghl));

test("issue #532 (AC 8): the sync never adds a contact, whatever the GHL rule says, and makes no account; the seed's players are refreshed", async () => {
  const { proxy, database } = await importWorld();
  try {
    ghl = fakeGhl(ROW_CONTACTS);
    await seedPlayers(configFor(ghl), database, { id: "admin-1" }, [{ contactId: "c-row4", status: "active" }], accountDeps(database));
    const run = await sync(database);
    assert.deepEqual([run.status, run.added, run.seen, run.skipped], ["done", 0, ROW_CONTACTS.length, ROW_CONTACTS.length - 1]);
    assert.deepEqual(await statuses(database), { "c-row4": "active" }, "every listed contact GHL returned stays out");
    assert.equal(await count(database, "account WHERE role = 'player'"), 1, "only the seeded player has an account");
    assert.equal(await count(database, "invitations"), 0);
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

test("migration 0106: every row added by the seed or another path is marked", async () => {
  const { proxy, database } = await importWorld();
  try {
    ghl = fakeGhl([person("c-seed", "Sid", "Seed", { tags: ["pro_pathway"] })]);
    await seedPlayers(configFor(ghl), database, { id: "admin-1" }, [{ contactId: "c-seed", status: "onboarding" }]);
    await database.prepare("INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at) VALUES ('c-other','O','P','o@example.test','onboarding','{}','x','t','t')").run();
    const rules = (await database.prepare("SELECT contact_id, ghl_status_rule FROM player_contacts ORDER BY contact_id").all<{ contact_id: string; ghl_status_rule: number | null }>()).results;
    assert.deepEqual(rules, [{ contact_id: "c-other", ghl_status_rule: 1 }, { contact_id: "c-seed", ghl_status_rule: 1 }]);
  } finally { await proxy.dispose(); }
});

test("sync (criterion 7): a row from before this release whose value changes only by the new matching keeps its status on its first sync and gets the marker; a real change after that applies; an exact Pause still works", async () => {
  const { proxy, database } = await importWorld();
  try {
    ghl = fakeGhl([person("c-ex", "Exi", "Sting", { tags: ["pro_pathway", "shortlist_completed"], ps: "Paused" }), person("c-cap", "Cap", "Sting", { tags: ["PRO_PATHWAY"] }),
      person("c-pau", "Pau", "Exact", { tags: ["pro_pathway", "shortlist_completed"] })]);
    await seedPlayers(configFor(ghl), database, { id: "admin-1" }, [{ contactId: "c-ex", status: "active" }, { contactId: "c-cap", status: "onboarding" }, { contactId: "c-pau", status: "active" }]);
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
