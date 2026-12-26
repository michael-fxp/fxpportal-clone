import assert from "node:assert/strict";
import test from "node:test";
import { AUTO_REVERT_MS, automaticStage, automaticStageTitle, stageNoticeTitle } from "../src/lib/player-stage";
import { describeRow } from "../src/lib/activity-log";
import { playerActivity } from "../src/server/activity-log";
import { applyAutomaticStage, readPlayerStage, runStageJobs, setPlayerStage } from "../src/server/player-stage";
import { changeRequestStatus, fitContext, requestOpportunity } from "../src/server/opportunity-requests";
import { answerResponse, markClubResponded } from "../src/server/opportunity-responses";
import { runScheduledJobs } from "../src/server/scheduled-jobs";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";

/*
 * Issue #273: the status moves with real events. Sent to club lifts a player below stage 2 to 2; a club response lifts a player below 3 to 3; an automatic stage 3 with no club
 * discussion for 30 days returns to 2 (never lower); stages 4 and 5 and a stage staff set by hand are never moved down; every automatic change is logged once as automatic with
 * its cause; re-running the jobs changes nothing.
 */
const NOW = Date.parse("2026-11-25T10:00:00Z"), HOUR = 3_600_000, DAY = 24 * HOUR, ZONE = "Europe/London";
const ADMIN = { id: "admin-1", role: "admin", status: "active", mustChangePassword: false };
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error, info = console.log; console.error = () => undefined; console.log = () => undefined; try { return await work(); } finally { console.error = error; console.log = info; } };

/** "fit": live and fully paid. "split": live, a split plan not fully paid (stages 2 to 5 refused). */
const PLAYERS = { fit: "funds_received", split: "funds_received_split" } as const satisfies Record<string, SeedState>;
async function seeded() {
  const opened = await openPortalDb(), { database } = opened, at = "2026-11-18T02:00:00Z";
  await seedTestPriceList(database);
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await run(seedSettingsSql("2026-11-01T00:00:00Z"));
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES (?,?,?,?,?,1)").bind(ADMIN.id, "Lore", "lore@example.test", "admin", "active").run();
  for (const [key, state] of Object.entries(PLAYERS)) {
    await run(seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-27" }));
    const submission = seedSubmissionId(state);
    await database.prepare("UPDATE payment_plans SET playing_level = 'Semi Pro', offer_zone = ?, profile_json = ? WHERE submission_id = ?")
      .bind(ZONE, JSON.stringify({ dateOfBirth: "2005-03-01", passports: "Brazil", positions: ["ST"] }), submission).run();
    await database.prepare(`INSERT INTO payment_plan_extras(submission_id, profile_live_at, club_outreach_started_at) VALUES (?, ?, ?)
      ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at, club_outreach_started_at = excluded.club_outreach_started_at`)
      .bind(submission, at, key === "fit" ? at : null).run();
  }
  let opportunities = 0;
  const account = (key: keyof typeof PLAYERS) => `seed-pay-${PLAYERS[key]}`;
  const deps = (ms: number) => ({ database, now: () => ms });
  /** A new open opportunity and the player's request for it; returns the request id. */
  const requestFor = async (key: keyof typeof PLAYERS) => {
    const id = `opp-${++opportunities}`;
    await database.prepare(`INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, created_at, updated_at, division, positions_json, status)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,'open')`).bind(id, "SE", "Semi Pro", "ST", "trial", "2026-11-24", "any", at, at, "Division 2", JSON.stringify(["ST"])).run();
    const context = await fitContext(database, account(key), { positions: [], passports: [] }, ZONE, NOW);
    const made = await requestOpportunity({ database, zone: ZONE, now: () => NOW }, account(key), context, { opportunityId: id, confirmed: true });
    assert.ok(made.ok, "the request is made");
    return made.id;
  };
  const stage = async (key: keyof typeof PLAYERS) => (await readPlayerStage(database, account(key), at)).stage;
  const history = async (key: keyof typeof PLAYERS) => (await database.prepare("SELECT stage, set_by, cause FROM player_stage_history WHERE account_id = ? ORDER BY set_at, rowid")
    .bind(account(key)).all<{ stage: number; set_by: string | null; cause: string | null }>()).results.map(row => [row.stage, row.set_by, row.cause]);
  const stageEvents = async (key: keyof typeof PLAYERS) => (await database.prepare("SELECT actor_user_id, detail_json FROM plan_events WHERE submission_id = ? AND kind = 'player_stage_set' ORDER BY at, rowid")
    .bind(seedSubmissionId(PLAYERS[key])).all<{ actor_user_id: string | null; detail_json: string }>()).results.map(row => ({ actor: row.actor_user_id, ...(JSON.parse(row.detail_json) as Record<string, unknown>) }));
  const stageNotices = async (key: keyof typeof PLAYERS) => (await database.prepare("SELECT title FROM notifications WHERE account_id = ? AND kind = 'player_stage' ORDER BY created_at, rowid")
    .bind(account(key)).all<{ title: string }>()).results.map(row => row.title);
  const staffSets = (key: keyof typeof PLAYERS, value: number, ms: number) => setPlayerStage(deps(ms), ADMIN, seedContactId(PLAYERS[key]), value);
  return { ...opened, database, account, deps, requestFor, stage, history, stageEvents, stageNotices, staffSets };
}

test("rules: raises go up only (sent to club to 2, club response to 3); the revert takes an automatic 3 to 2 only; 4 and 5 never move", () => {
  const auto = (stage: 1 | 2 | 3 | 4 | 5, automatic = true) => ({ stage, automatic });
  assert.deepEqual([1, 2, 3, 4, 5].map(stage => automaticStage(auto(stage as 1), "sent_to_club")), [2, null, null, null, null]);
  assert.deepEqual([1, 2, 3, 4, 5].map(stage => automaticStage(auto(stage as 1), "club_responded")), [3, 3, null, null, null]);
  assert.deepEqual([1, 2, 3, 4, 5].map(stage => automaticStage(auto(stage as 1), "discussion_lapsed")), [null, null, 2, null, null], "only 3 reverts; the floor is 2");
  assert.equal(automaticStage(auto(3, false), "discussion_lapsed"), null, "a stage 3 staff set stays");
  assert.equal(automaticStageTitle(3, "club_responded"), "Stage set automatically to In discussions: club responded");
  assert.equal(automaticStageTitle(2, "sent_to_club"), "Stage set automatically to Actively being presented: request sent to club");
  assert.equal(automaticStageTitle(2, "discussion_lapsed"), "Stage set automatically to Actively being presented: no club discussion for 30 days");
  const row = { id: "stage-1", at: "2026-11-25T10:00:00.000Z", source: "stage" as const, kind: "stage_3", type: "status" as const, contactId: "c1", playerName: null, submissionId: null,
    refId: null, actorId: null, actorName: null, actorRole: null };
  assert.deepEqual([describeRow({ ...row, detail: { stage: 3, cause: "club_responded" } }).title, describeRow({ ...row, detail: { stage: 3, cause: "club_responded" } }).actor],
    ["Stage set automatically to In discussions: club responded", "System"]);
  assert.equal(describeRow({ ...row, detail: { stage: 3, cause: null } }).title, "Stage set: In discussions", "a staff change reads as before");
});

test("sent to club lifts the player to stage 2 and a club response to stage 3, each logged once as automatic with its cause; again changes nothing", async () => {
  const s = await seeded();
  try {
    const first = await s.requestFor("fit");
    assert.equal(await s.stage("fit"), 1);
    assert.ok((await changeRequestStatus(s.deps(NOW), ADMIN, first, "sent_to_club")).ok);
    assert.equal(await s.stage("fit"), 2, "sent to club: Actively being presented");
    assert.ok((await quietly(() => markClubResponded(s.deps(NOW + HOUR), ADMIN, first))).ok);
    assert.equal(await s.stage("fit"), 3, "club responded: In discussions");
    // A second request sent to the club, and the same response again: no change.
    const second = await s.requestFor("fit");
    assert.ok((await changeRequestStatus(s.deps(NOW + 2 * HOUR), ADMIN, second, "sent_to_club")).ok);
    assert.ok((await quietly(() => markClubResponded(s.deps(NOW + 3 * HOUR), ADMIN, first))).ok);
    assert.equal(await s.stage("fit"), 3);
    assert.deepEqual(await s.history("fit"), [[2, null, "sent_to_club"], [3, null, "club_responded"]]);
    assert.deepEqual((await s.stageEvents("fit")).map(event => [event.actor, event.from, event.to, event.automatic, event.cause]), [[null, 1, 2, true, "sent_to_club"], [null, 2, 3, true, "club_responded"]]);
    assert.deepEqual(await s.stageNotices("fit"), [stageNoticeTitle(2), stageNoticeTitle(3)]);
    const log = (await playerActivity(s.database, seedContactId(PLAYERS.fit), [seedSubmissionId(PLAYERS.fit)])).filter(entry => entry.title.startsWith("Stage"));
    assert.deepEqual(log.map(entry => [entry.title, entry.actor]), [
      ["Stage set automatically to In discussions: club responded", "System"],
      ["Stage set automatically to Actively being presented: request sent to club", "System"],
    ], "each automatic change once, newest first");
  } finally { await s.proxy.dispose(); }
});

test("ceiling and overrides: staff stages 4 and 5 are never moved by events; staff can move back and a later event lifts again; a plan not fully paid never moves", async () => {
  const s = await seeded();
  try {
    const first = await s.requestFor("fit");
    assert.ok((await s.staffSets("fit", 4, NOW)).ok);
    assert.ok((await changeRequestStatus(s.deps(NOW + HOUR), ADMIN, first, "sent_to_club")).ok);
    assert.ok((await quietly(() => markClubResponded(s.deps(NOW + 2 * HOUR), ADMIN, first))).ok);
    assert.equal(await s.stage("fit"), 4, "Offer stage stays");
    assert.ok((await s.staffSets("fit", 5, NOW + 3 * HOUR)).ok);
    assert.equal(await applyAutomaticStage(s.deps(NOW + 4 * HOUR), s.account("fit"), "club_responded"), null);
    assert.equal(await s.stage("fit"), 5, "Signed stays");
    // Staff win: back to 1 by hand, then a new real event lifts the player again.
    assert.ok((await s.staffSets("fit", 1, NOW + 5 * HOUR)).ok);
    const second = await s.requestFor("fit");
    assert.ok((await changeRequestStatus(s.deps(NOW + 6 * HOUR), ADMIN, second, "sent_to_club")).ok);
    assert.equal(await s.stage("fit"), 2);
    assert.deepEqual((await s.history("fit")).map(row => [row[0], row[2]]), [[4, null], [5, null], [1, null], [2, "sent_to_club"]]);

    // Issue #598: a plan not fully paid cannot request or be sent to a club any more, so this request is one made before the rule (inserted by hand); the stage still never moves.
    const split = "request-before-598", splitAt = new Date(NOW).toISOString();
    await s.database.prepare("INSERT INTO opportunity_requests(id, opportunity_id, account_id, status, created_at, status_at, status_by) VALUES (?, 'opp-1', ?, 'requested', ?, ?, ?)").bind(split, s.account("split"), splitAt, splitAt, s.account("split")).run();
    assert.equal((await changeRequestStatus(s.deps(NOW), ADMIN, split, "sent_to_club")).ok, false, "refused: the plan is not fully paid");
    await s.database.prepare("UPDATE opportunity_requests SET status = 'sent_to_club' WHERE id = ?").bind(split).run();
    assert.ok((await quietly(() => markClubResponded(s.deps(NOW + HOUR), ADMIN, split))).ok);
    assert.equal(await s.stage("split"), 1, "a split plan not fully paid stays at Profile live");
    assert.deepEqual(await s.history("split"), []);
  } finally { await s.proxy.dispose(); }
});

test("revert: an automatic stage 3 returns to 2 after 30 days with no club discussion, once; an open Interested discussion holds it; never below 2; idempotent", async () => {
  const s = await seeded();
  try {
    const id = await s.requestFor("fit");
    assert.ok((await changeRequestStatus(s.deps(NOW), ADMIN, id, "sent_to_club")).ok);
    assert.ok((await quietly(() => markClubResponded(s.deps(NOW), ADMIN, id))).ok);
    assert.ok((await answerResponse(s.deps(NOW + HOUR), s.account("fit"), id, { answer: "interested" })).ok);
    const jobs = (ms: number) => quietly(() => runStageJobs(s.deps(ms)));
    assert.deepEqual(await jobs(NOW + 60 * DAY), { stagesReverted: 0 }, "an open Interested discussion holds stage 3");
    // Staff close the request: the discussion ends; the 30 days count from the close.
    const closedAt = NOW + 61 * DAY;
    assert.ok((await changeRequestStatus(s.deps(closedAt), ADMIN, id, "closed")).ok);
    assert.deepEqual(await jobs(closedAt + AUTO_REVERT_MS - HOUR), { stagesReverted: 0 }, "29 days and 23 hours");
    assert.equal(await s.stage("fit"), 3);
    assert.deepEqual(await jobs(closedAt + AUTO_REVERT_MS), { stagesReverted: 1 });
    assert.equal(await s.stage("fit"), 2);
    // Idempotent and floored: re-running, even much later, changes nothing.
    assert.deepEqual(await jobs(closedAt + AUTO_REVERT_MS), { stagesReverted: 0 });
    assert.deepEqual(await jobs(closedAt + 10 * AUTO_REVERT_MS), { stagesReverted: 0 });
    assert.equal(await s.stage("fit"), 2, "never below 2");
    assert.deepEqual(await s.history("fit"), [[2, null, "sent_to_club"], [3, null, "club_responded"], [2, null, "discussion_lapsed"]]);
    const log = (await playerActivity(s.database, seedContactId(PLAYERS.fit), [seedSubmissionId(PLAYERS.fit)])).filter(entry => entry.title.startsWith("Stage"));
    assert.equal(log[0].title, "Stage set automatically to Actively being presented: no club discussion for 30 days");
    assert.equal(log.length, 3, "three changes, three entries");
  } finally { await s.proxy.dispose(); }
});

test("revert: a response nobody answered counts from its expiry; a stage 3 staff set by hand never reverts; the cron runs the revert in its own catch", async () => {
  const s = await seeded();
  try {
    const id = await s.requestFor("fit");
    assert.ok((await changeRequestStatus(s.deps(NOW), ADMIN, id, "sent_to_club")).ok);
    assert.ok((await quietly(() => markClubResponded(s.deps(NOW), ADMIN, id))).ok);
    const flow = (ms: number): FlowDeps => ({ database: s.database, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: "http://localhost:3000", zone: ZONE, now: () => ms });
    // The cron at the deadline marks the response expired (no answer); 30 days after that, stage 3 returns to 2.
    const expired = NOW + 2 * DAY; // the reply window is 48 hours (R3.1 spec 6.9)
    const first = await quietly(() => runScheduledJobs(flow(expired)));
    assert.equal(first.stagesReverted, 0);
    assert.equal((await quietly(() => runScheduledJobs(flow(expired + AUTO_REVERT_MS - HOUR)))).stagesReverted, 0);
    assert.equal((await quietly(() => runScheduledJobs(flow(expired + AUTO_REVERT_MS)))).stagesReverted, 1);
    assert.equal((await quietly(() => runScheduledJobs(flow(expired + AUTO_REVERT_MS)))).stagesReverted, 0, "re-running changes nothing");
    assert.equal(await s.stage("fit"), 2);

    // Staff set stage 3 by hand: theirs, never reverted.
    assert.ok((await s.staffSets("fit", 3, expired + AUTO_REVERT_MS + HOUR)).ok);
    assert.equal((await quietly(() => runScheduledJobs(flow(expired + 5 * AUTO_REVERT_MS)))).stagesReverted, 0);
    assert.equal(await s.stage("fit"), 3);

    // A broken stage table: the stage job fails alone; the rest of the cron still answers.
    await s.database.prepare("ALTER TABLE player_stages RENAME TO player_stages_gone").run();
    const after = await quietly(() => runScheduledJobs(flow(expired + 6 * AUTO_REVERT_MS)));
    assert.ok("reminders" in after && "messageEmails" in after && "responseReminders" in after);
    assert.equal("stagesReverted" in after, false);
  } finally { await s.proxy.dispose(); }
});
