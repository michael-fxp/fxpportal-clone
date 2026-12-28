import assert from "node:assert/strict";
import { rangeLabel } from "../src/lib/levels";
import { playerLevelLabel, readQueueFilters } from "../src/lib/opportunity-request-queue";
import { requestPreview, requestQueuePage } from "../src/server/opportunity-request-queue";
import { seedContactId, seedEmail } from "../src/server/payment-flow-seed";
import { anonymisePlayer } from "../src/server/privacy";
import { countD1Calls } from "./d1-calls";
import { ADMIN, AT, FIT, NOW, PLAYERS, hoursAgo, quietly, withWorld } from "./opportunity-requests-862-world";
import type { World } from "./opportunity-requests-862-world";

/*
 * Issue #862 with #844: the Player requests list and preview show the level as a range when the player has one, by the rule Player Detail and the Players list use
 * (`effectiveRange`), and judge it by its upper end, as matching does. The roles ask for Semi Pro. All people are made up.
 */
const setLevel = (w: World, contactId: string, level: string, levelFrom?: string) => w.run("UPDATE player_contacts SET list_json = ? WHERE contact_id = ?", JSON.stringify({ level, ...(levelFrom ? { levelFrom } : {}) }), contactId);
const saveRange = (w: World, contactId: string, from: string, to: string) => w.run("INSERT INTO player_level_ranges(contact_id, level_from, level_to, updated_at, updated_by) VALUES (?,?,?,?,'admin-1')", contactId, from, to, AT);
/** A migrated player with a login link and a request. */
async function add(w: World, id: string, level: string, levelFrom?: string) {
  await w.run("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES (?1,?1,?2,'player','active',1)", id, `${id}@example.test`);
  await w.run("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at,migrated_live_at,ghl_status) VALUES (?,'','',?,'active','import','t','t',?,'active')", `c-${id}`, `${id}@example.test`, AT);
  await w.run("INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES (?,?,'admin')", id, `c-${id}`);
  await setLevel(w, `c-${id}`, level, levelFrom); await w.ask(`r-${id}`, id);
}
/** What staff read in the list and in the preview: the label and the verdict. Both must agree. */
async function shown(w: World, id: string) {
  const row = (await w.list()).rows.find(item => item.id === id)!, preview = (await w.preview(id))!;
  assert.deepEqual(preview.fit, row.fit, `${id}: the preview shows what the list shows`);
  return [playerLevelLabel(row.fit), row.fit.levelState];
}

withWorld("a saved range shows as From to To in the list and the preview, a player without one shows the single tier; the verdict is the upper end's", async w => {
  await add(w, "at", "Semi Pro"); await saveRange(w, "c-at", "Entry Semi Pro", "Semi Pro");
  await add(w, "below", "Entry Semi Pro"); await saveRange(w, "c-below", "Amateur", "Entry Semi Pro");
  await add(w, "above", "High Semi Pro"); await saveRange(w, "c-above", "Amateur", "High Semi Pro");
  await add(w, "same", "Semi Pro"); await saveRange(w, "c-same", "Semi Pro", "Semi Pro");
  await add(w, "single", "Semi Pro"); await add(w, "low", "Amateur"); await add(w, "none", "");
  const all = Object.fromEntries(await Promise.all(["at", "below", "above", "same", "single", "low", "none"].map(async id => [id, await shown(w, `r-${id}`)] as const)));
  assert.deepEqual(all, {
    at: ["Entry Semi Pro to Semi Pro", "ok"], below: ["Amateur to Entry Semi Pro", "off"], above: ["Amateur to High Semi Pro", "ok"], same: ["Semi Pro", "ok"],
    single: ["Semi Pro", "ok"], low: ["Amateur", "off"], none: ["No level", "unknown"],
  });
});

withWorld("the range in use is Player Detail's: a saved one only while it ends at the player's tier, then the one GHL's text names; a plan's tier counts as the end too", async w => {
  await add(w, "moved", "High Semi Pro"); await saveRange(w, "c-moved", "Amateur", "Semi Pro");
  await add(w, "text", "Semi Pro", "Amateur");
  await add(w, "both", "Semi Pro", "Amateur"); await saveRange(w, "c-both", "Entry Semi Pro", "Semi Pro");
  await add(w, "odd", "Semi Pro"); await saveRange(w, "c-odd", "no tier", "Semi Pro");
  // A new-flow player whose contact has no level: the plan says Semi Pro.
  await w.run("UPDATE player_contacts SET email = ? WHERE contact_id = ?", seedEmail(PLAYERS.fit), seedContactId(PLAYERS.fit)); await saveRange(w, seedContactId(PLAYERS.fit), "Entry Semi Pro", "Semi Pro"); await w.ask("r-plan", FIT);
  assert.deepEqual(await shown(w, "r-moved"), ["High Semi Pro", "ok"], "GHL changed the level later: nobody chose a range that ends there");
  assert.deepEqual(await shown(w, "r-text"), ["Amateur to Semi Pro", "ok"]);
  assert.deepEqual(await shown(w, "r-both"), ["Entry Semi Pro to Semi Pro", "ok"], "the admin's range comes first");
  assert.deepEqual(await shown(w, "r-odd"), ["Semi Pro", "ok"], "a row that is no range counts as none");
  assert.deepEqual(await shown(w, "r-plan"), ["Entry Semi Pro to Semi Pro", "ok"]);
});

withWorld("a sibling's range never shows: neither with the player's own contact, nor when no contact is proven theirs", async w => {
  await add(w, "sib", "Semi Pro"); await saveRange(w, "c-sib", "Amateur", "Semi Pro");
  await add(w, "own", "Semi Pro");
  await w.run("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('solo','Solo','solo@example.test','player','active',1)"); await w.ask("r-solo", "solo");
  for (const id of ["own", "solo"]) await w.run(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,submitted_by_email,player_account_id)
    VALUES (?1,?2,?2,?2,?3,'c-sib','{}','[]','approved','closer@example.test',?4)`, `s-${id}`, hoursAgo(5), `${id}@example.test`, id);
  assert.deepEqual([await shown(w, "r-own"), await shown(w, "r-solo")], [["Semi Pro", "ok"], ["No level", "unknown"]]);
});

withWorld("an anonymised player shows no range and no level, though the saved range and the copy's stay stored", async w => {
  await add(w, "gone", "Semi Pro", "Amateur"); await saveRange(w, "c-gone", "Entry Semi Pro", "Semi Pro");
  assert.deepEqual(await shown(w, "r-gone"), ["Entry Semi Pro to Semi Pro", "ok"]);
  await w.run("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('del-1', 'gone', 'open', ?)", AT);
  await quietly(() => anonymisePlayer({ database: w.database, files: { list: async () => ({ objects: [], truncated: false }), delete: async () => undefined } as never, now: () => NOW }, "del-1", ADMIN));
  assert.equal(await w.count("SELECT COUNT(*) n FROM player_level_ranges WHERE contact_id = 'c-gone'"), 1, "the row is still there, so the read must leave it out");
  assert.deepEqual(await shown(w, "r-gone"), ["No level", "unknown"]);
  assert.doesNotMatch(JSON.stringify([(await w.list()).rows[0].fit, (await w.preview("r-gone"))!.fit]), /Entry Semi Pro|Amateur/);
});

withWorld("the ranges of a page cost no read per row: 12 players with a range take as many reads as 1, and the preview writes nothing", async w => {
  const reads = async () => { const { database, calls } = countD1Calls(w.database), page = await requestQueuePage({ ...w.deps, database }, readQueueFilters(new URLSearchParams("size=100"))); return { calls: calls.length, page }; };
  const ranged = async (id: string) => { await add(w, id, "Semi Pro"); await saveRange(w, `c-${id}`, "Amateur", "Semi Pro"); };
  await ranged("p-0"); const one = await reads();
  for (let index = 1; index < 12; index++) await ranged(`p-${index}`);
  const many = await reads();
  assert.deepEqual([one.page.rows.length, many.page.rows.length, many.calls], [1, 12, one.calls]);
  assert.ok(many.page.rows.every(row => row.fit.range && rangeLabel(row.fit.range) === "Amateur to Semi Pro"));
  const { database, calls } = countD1Calls(w.database);
  await requestPreview({ ...w.deps, database, hostedCv: async () => false }, "r-p-0");
  assert.deepEqual(calls.filter(call => !/^(first|all) \s*(SELECT|WITH)\b/.test(call)), []);
});
