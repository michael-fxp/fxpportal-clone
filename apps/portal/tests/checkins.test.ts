import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CHECKIN_QUESTIONS, DUE_TITLE, FINAL_LINE, GUARANTEE_LINE, MISSED_LINE, MISSED_TITLE, checkinState, cycleDecision, isEngaged, isFlagged, missedRun, missesInRow, nextCycleOn, readAnswers, readHold,
} from "../src/lib/checkins";
import { checkinMail } from "../src/server/checkins";
import {
  addHold, adminCheckins, answerCheckin, checkinOneThing, completeFromCheckins, endHold, listCheckins, playerCheckinRoute, runCheckinJobs, sendFinalNotice, staffCheckinRoute,
} from "../src/server/checkins";
import { runScheduledJobs } from "../src/server/scheduled-jobs";
import { activityPage } from "../src/server/activity-log";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import type { Mail } from "../src/lib/approval-notice";
import { PaidHomeView } from "../src/components/paid-home";
import type { PaidHome } from "../src/server/paid-home";
import { CheckinFormView } from "../src/components/checkin-form";
import { CheckinsView } from "../src/components/checkins-page";
import type { CheckinRow } from "../src/server/checkins";
import { openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";

/*
 * Issue #265, issue #597 (R3 4.6): the bi-weekly check-in. Schedule (live + the interval setting, 14 days; not live, paused or completed: none), the engaged and hold skips, the miss after 3 days
 * with exactly one reminder, the answer (late too) resetting the count, the flag and the final notice, Mark complete, idempotent cron runs, the mail guard, can() on the routes
 * and the activity log. Fake mailer only.
 */
Object.assign(globalThis, { React });
const DAY = 86_400_000, ZONE = "Europe/London", ORIGIN = "http://localhost:3000";
const at = (day: string, time = "10:00:00") => Date.parse(`${day}T${time}Z`);
const ADMIN = { id: "admin-1", role: "admin", status: "active", mustChangePassword: false, hubs: [] as string[] };
const RECRUITER = { id: "staff-r", role: "staff", status: "active", mustChangePassword: false, hubs: ["recruitment"] };
const CREATIVE = { id: "staff-c", role: "staff", status: "active", mustChangePassword: false, hubs: ["creatives"] };
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };
const post = (path: string, body?: unknown, method = "POST") =>
  new Request(`${ORIGIN}${path}`, { method, headers: { origin: ORIGIN, host: "localhost:3000", "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const GOOD = { games: 2, minutes: "150", news: " New clip on YouTube ", needs: "" };

/** "a" and "b": live new-flow players (live on 1 Nov); "idle": not live. */
const PLAYERS = { a: "funds_received", b: "funds_received_split", idle: "proof_uploaded" } as const satisfies Record<string, SeedState>;
type Key = keyof typeof PLAYERS;

async function seeded(environment: FlowDeps["environment"] = "production") {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await seedTestPriceList(database);
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await run(seedSettingsSql("2026-10-01T00:00:00Z"));
  for (const user of [ADMIN, RECRUITER, CREATIVE]) await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES (?,?,?,?,?,1)").bind(user.id, user.id, `${user.id}@example.test`, user.role, "active").run();
  for (const [key, state] of Object.entries(PLAYERS)) {
    await run(seedPlayerSql(state, { passwordHash: "hash", now: "2026-10-20T00:00:00Z", offerExpiresOn: "2026-10-27" }));
    await database.prepare("INSERT OR REPLACE INTO player_contacts (contact_id, first_name, last_name, email, status, added_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)")
      .bind(seedContactId(state), key.toUpperCase(), "Player", `${key}@example.test`, "active", ADMIN.id, "2026-10-20T00:00:00Z", "2026-10-20T00:00:00Z").run();
    if (key !== "idle") await database.prepare("INSERT INTO payment_plan_extras(submission_id, profile_live_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at")
      .bind(seedSubmissionId(state), "2026-11-01T09:00:00Z").run();
  }
  let clock = at("2026-11-15");
  const flow: FlowDeps = { database, mailer: async mail => { sent.push(mail); }, environment, testRecipients: [], baseUrl: ORIGIN, zone: ZONE, now: () => clock };
  const account = (key: Key) => `seed-pay-${PLAYERS[key]}`;
  const cycles = async (key: Key) => (await database.prepare("SELECT cycle_on, outcome, sent_at, reminded_at FROM checkins WHERE account_id = ? ORDER BY cycle_on").bind(account(key))
    .all<{ cycle_on: string; outcome: string; sent_at: string | null; reminded_at: string | null }>()).results;
  const notices = async (key: Key) => (await database.prepare("SELECT kind, title FROM notifications WHERE account_id = ? AND kind LIKE 'checkin%' ORDER BY created_at, rowid").bind(account(key))
    .all<{ kind: string; title: string }>()).results;
  const mailsTo = (key: Key) => sent.filter(mail => mail.to === `pay-${PLAYERS[key].replaceAll("_", "-")}@example.test`);
  const opportunity = async () => {
    await database.prepare(`INSERT OR IGNORE INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, created_at, updated_at, division, positions_json, status)
      VALUES ('opp-1','SE','Semi pro','ST','trial','2026-12-01','any','2026-11-01T00:00:00Z','2026-11-01T00:00:00Z','Division 2','["ST"]','open')`).run();
  };
  const request = async (key: Key, createdAt: string) => {
    await opportunity();
    await database.prepare("INSERT INTO opportunity_requests(id, opportunity_id, account_id, created_at, status_at) VALUES (?,?,?,?,?)").bind(`req-${key}-${createdAt}`, "opp-1", account(key), createdAt, createdAt).run();
  };
  return { ...opened, database, sent, flow, account, cycles, notices, mailsTo, request, setClock: (ms: number) => { clock = ms; } };
}

test("rules: the clock, the skips, misses in a row, the flag, the answers and the hold", () => {
  assert.equal(nextCycleOn("2026-11-01", null, 14), "2026-11-15");
  assert.equal(nextCycleOn("2026-11-01", "2026-11-20", 14), "2026-12-04");
  assert.equal(nextCycleOn("2026-11-01", "2026-11-20", 7), "2026-11-27", "the interval is a setting");
  assert.deepEqual(missedRun([{ id: "c3", outcome: "missed" as const }, { id: "c2", outcome: "skipped_hold" as const }, { id: "c1", outcome: "missed" as const }, { id: "c0", outcome: "answered" as const }]).map(cycle => cycle.id), ["c3", "c1"]);
  assert.equal(cycleDecision({ onHold: true, engaged: true }), "skipped_hold");
  assert.equal(cycleDecision({ onHold: false, engaged: true }), "skipped_engaged");
  assert.equal(cycleDecision({ onHold: false, engaged: false }), "open");
  const now = at("2026-11-30");
  assert.equal(isEngaged({ lastMessageAt: new Date(now - 13 * DAY).toISOString(), lastRequestAt: null }, now), true);
  assert.equal(isEngaged({ lastMessageAt: new Date(now - 15 * DAY).toISOString(), lastRequestAt: null }, now), false);
  assert.equal(isEngaged({ lastMessageAt: null, lastRequestAt: new Date(now - DAY).toISOString() }, now), true);
  assert.equal(missesInRow(["missed", "skipped_hold", "missed", "answered", "missed"]), 2, "a hold skip neither counts nor resets");
  assert.equal(missesInRow(["open", "missed", "skipped_engaged", "missed"]), 1, "an engaged skip resets");
  assert.equal(isFlagged(["missed", "missed"], null, now), true);
  assert.equal(isFlagged(["missed", "missed"], new Date(now - 29 * DAY).toISOString(), now), false, "a request in 30 days clears the flag");
  assert.equal(isFlagged(["missed", "answered", "missed"], null, now), false);
  assert.equal(checkinState({ contactStatus: "active", paused: false, flagged: true, finalNoticeAt: null, lastMissAt: "2026-11-18T10:00:00Z", onHold: false, newest: "missed" }), "final_notice_due");
  assert.equal(checkinState({ contactStatus: "active", paused: false, flagged: true, finalNoticeAt: "2026-11-19T10:00:00Z", lastMissAt: "2026-11-18T10:00:00Z", onHold: false, newest: "missed" }), "final_notice_sent");
  assert.equal(checkinState({ contactStatus: "completed", paused: false, flagged: true, finalNoticeAt: null, lastMissAt: null, onHold: false, newest: "missed" }), "completed");
  assert.equal(checkinState({ contactStatus: "active", paused: false, flagged: false, finalNoticeAt: null, lastMissAt: null, onHold: true, newest: "answered" }), "on_hold");
  assert.deepEqual(readAnswers(GOOD), { ok: true, answers: { games: 2, minutes: 150, news: "New clip on YouTube", needs: "" } });
  const bad = readAnswers({ games: -1, minutes: "", news: "x".repeat(1001), needs: 5 });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.deepEqual(Object.keys(bad.errors).sort(), ["games", "minutes", "needs", "news"]);
  assert.equal(readAnswers({ games: 2.5, minutes: 10 }).ok, false, "whole numbers only");
  assert.equal(readAnswers({ games: 999, minutes: 10 }).ok, false, "games over the max");
  assert.equal(CHECKIN_QUESTIONS.length, 4);
  assert.equal(readHold({ startsOn: "2026-11-20", endsOn: "2026-11-19", reason: "Injury" }, "2026-11-15").ok, false);
  assert.equal(readHold({ startsOn: "2026-11-01", endsOn: "2026-11-10", reason: "Injury" }, "2026-11-15").ok, false, "an end in the past");
  assert.equal(readHold({ startsOn: "2026-11-15", endsOn: "2026-11-30", reason: " " }, "2026-11-15").ok, false, "a reason is required");
  assert.equal(readHold({ startsOn: "2026-02-30", endsOn: "2026-03-30", reason: "x" }, "2026-01-15").ok, false, "a date that does not exist");
  assert.equal(readHold({ startsOn: "2026-11-15", endsOn: "2026-11-30", reason: "Injury" }, "2026-11-15").ok, true);
});

test("schedule and idempotency: live + 14 days, one notice and one email from two runs at once; not live, paused and completed players get none", async () => {
  const s = await seeded();
  try {
    s.setClock(at("2026-11-14", "22:00:00"));
    assert.equal((await runCheckinJobs(s.flow)).checkinsSent, 0, "13 days after going live");
    s.setClock(at("2026-11-15"));
    const [first, second] = await Promise.all([runCheckinJobs(s.flow), runCheckinJobs(s.flow)]);
    assert.equal(first.checkinsSent + second.checkinsSent, 2, "a and b, once each");
    assert.equal((await runCheckinJobs(s.flow)).checkinsSent, 0, "a third run sends nothing");
    assert.deepEqual((await s.cycles("a")).map(row => [row.cycle_on, row.outcome]), [["2026-11-15", "open"]]);
    assert.deepEqual(await s.notices("a"), [{ kind: "checkin_due", title: DUE_TITLE }]);
    assert.equal(s.mailsTo("a").length, 1);
    assert.match(s.mailsTo("a")[0].text, /\/player\/check-in/);
    assert.deepEqual(await s.cycles("idle"), [], "not live");
    assert.deepEqual(await checkinOneThing(s.database, s.account("a")), { title: DUE_TITLE, action: { label: "Send check-in", href: "/player/check-in" } });

    // b answers; then b is paused (open pause) and a's contact is completed: the next cycle (29 Nov) skips both.
    assert.deepEqual(await answerCheckin(s.flow, s.account("b"), GOOD), { ok: true });
    await s.database.prepare("INSERT INTO player_pause (id, contact_id, reason, started_at, actor_user_id) VALUES ('p1', ?, 'Injury', '2026-11-20T00:00:00Z', ?)").bind(seedContactId(PLAYERS.b), ADMIN.id).run();
    await s.database.prepare("UPDATE player_contacts SET status = 'completed' WHERE contact_id = ?").bind(seedContactId(PLAYERS.a)).run();
    s.setClock(at("2026-11-29"));
    const later = await runCheckinJobs(s.flow);
    assert.equal(later.checkinsSent, 0);
    assert.equal((await s.cycles("a")).length, 1);
    assert.equal((await s.cycles("a"))[0].outcome, "skipped_hold", "a check-in left open by a completed player is not a miss");
    assert.equal((await s.cycles("b")).length, 1, "a paused player gets no new cycle");

    // Unpaused: the next run sends b's second cycle, 14 days after the first.
    await s.database.prepare("UPDATE player_pause SET resumed_at = '2026-11-29T09:00:00Z' WHERE id = 'p1'").run();
    assert.equal((await runCheckinJobs(s.flow)).checkinsSent, 1);
    assert.deepEqual((await s.cycles("b")).map(row => row.cycle_on), ["2026-11-15", "2026-11-29"]);

    // runScheduledJobs runs the check-ins with the other jobs.
    s.setClock(at("2026-12-13"));
    const all = await quietly(() => runScheduledJobs(s.flow));
    assert.equal((all as Record<string, number>).checkinsSent, 1, "b's third cycle");
  } finally { await s.proxy.dispose(); }
});

test("engaged and hold skips: a message or request in 14 days skips the cycle (answered); a hold skips it (not a miss); neither sends", async () => {
  const s = await seeded();
  try {
    await s.database.prepare("INSERT INTO message_threads (player_account_id, created_at, last_message_at, last_player_message_at) VALUES (?,?,?,?)")
      .bind(s.account("a"), "2026-11-10T00:00:00Z", "2026-11-10T00:00:00Z", "2026-11-10T00:00:00Z").run();
    assert.deepEqual(await addHold(s.flow, ADMIN, s.account("b"), { startsOn: "2026-11-14", endsOn: "2026-11-20", reason: "Agreed: exams" }), { ok: true });
    const counts = await runCheckinJobs(s.flow);
    assert.deepEqual([counts.checkinsSent, counts.checkinsSkipped], [0, 2]);
    assert.equal((await s.cycles("a"))[0].outcome, "skipped_engaged");
    assert.equal((await s.cycles("b"))[0].outcome, "skipped_hold");
    assert.equal(s.sent.length, 0);
    const rows = await listCheckins(s.flow);
    assert.equal(rows.find(row => row.accountId === s.account("b"))?.state, "on_hold");
    assert.equal(rows.find(row => row.accountId === s.account("a"))?.state, "answered", "an engaged skip counts as answered");

    // Ending the hold early: the event and the hold's end are stored; a second end is refused.
    const holdId = (await s.database.prepare("SELECT id FROM checkin_holds").first<{ id: string }>())!.id;
    assert.deepEqual(await endHold(s.flow, ADMIN, s.account("b"), { holdId }), { ok: true });
    assert.equal((await endHold(s.flow, ADMIN, s.account("b"), { holdId })).ok, false);
    // An opportunity request also counts as engaged.
    await s.request("b", "2026-11-25T00:00:00Z");
    s.setClock(at("2026-11-29"));
    await runCheckinJobs(s.flow);
    assert.deepEqual((await s.cycles("b")).map(row => row.outcome), ["skipped_hold", "skipped_engaged"]);
  } finally { await s.proxy.dispose(); }
});

test("miss, one reminder, late answer, the flag, final notice once, Mark complete and the activity log", async () => {
  const s = await seeded();
  try {
    await runCheckinJobs(s.flow);
    s.setClock(at("2026-11-18", "09:59:00"));
    assert.equal((await runCheckinJobs(s.flow)).checkinsMissed, 0, "under 3 days");
    s.setClock(at("2026-11-18"));
    const [one, two] = await Promise.all([runCheckinJobs(s.flow), runCheckinJobs(s.flow)]);
    assert.equal(one.checkinReminders + two.checkinReminders, 2, "one reminder each for a and b");
    assert.equal((await runCheckinJobs(s.flow)).checkinReminders, 0);
    assert.deepEqual((await s.notices("a")).map(row => row.title), [DUE_TITLE, MISSED_TITLE]);
    assert.equal(s.mailsTo("a").length, 2);
    assert.ok(s.mailsTo("a")[1].text.includes(MISSED_LINE) && !/may affect your program status/.test(s.mailsTo("a")[1].text), "R3 6.7: the missed email has the new body and not the old warning");
    const missed = await checkinOneThing(s.database, s.account("a"));
    assert.equal(missed?.alert, MISSED_LINE, "the Home line turns red after a miss");

    // b answers late: answered, the count is back to 0. A second answer is refused.
    assert.deepEqual(await answerCheckin(s.flow, s.account("b"), GOOD), { ok: true });
    assert.equal((await answerCheckin(s.flow, s.account("b"), GOOD)).ok, false);
    assert.equal((await answerCheckin(s.flow, s.account("b"), { games: "x" })).ok, false);
    assert.equal((await listCheckins(s.flow)).find(row => row.accountId === s.account("b"))?.misses, 0);

    // a misses the second cycle too. The second check-in fell due while the first was missed, so the final notice went with it (once, by itself); two misses in a row flag the player.
    s.setClock(at("2026-11-29"));
    await runCheckinJobs(s.flow);
    assert.equal(s.mailsTo("a").length, 3, "due, missed, then the final notice instead of a second due email");
    assert.match(s.mailsTo("a")[2].text, /you missed your last check-in\./);
    assert.ok(s.mailsTo("a")[2].text.includes(FINAL_LINE) && !s.mailsTo("a")[2].text.includes(GUARANTEE_LINE), "R3 6.8: the final body; the guarantee line is off by default");
    assert.equal(s.mailsTo("b").length, 3, "b answered the first one late: its second check-in is a plain due email, not a final notice");
    assert.ok(!s.mailsTo("b")[2].text.includes(FINAL_LINE));
    const finals = () => s.mailsTo("a").filter(mail => mail.text.includes(FINAL_LINE)).length;
    assert.equal(await s.database.prepare("SELECT count(*) AS n FROM admin_flags").first<{ n: number }>().then(row => row!.n), 0, "one miss is no flag");
    s.setClock(at("2026-12-02"));
    await runCheckinJobs(s.flow);
    await runCheckinJobs(s.flow);
    let a = (await listCheckins(s.flow)).find(row => row.accountId === s.account("a"))!;
    assert.deepEqual([a.misses, a.flagged, a.state], [2, true, "final_notice_sent"]);
    const flags = (await s.database.prepare("SELECT kind, account_id, details_json FROM admin_flags").all<{ kind: string; account_id: string; details_json: string }>()).results;
    assert.deepEqual(flags.map(flag => [flag.kind, flag.account_id]), [["checkins_missed_two", s.account("a")]], "one flag for a, once");
    assert.equal((await s.database.prepare("SELECT status FROM account WHERE id = ?").bind(s.account("a")).first<{ status: string }>())?.status, "active", "nothing changes on the player's account");
    assert.equal(finals(), 1, "no second final notice");

    // The staff click is only a fallback: with the automatic notice already sent for this streak it sends nothing.
    const before = s.sent.length;
    assert.equal((await sendFinalNotice(s.flow, RECRUITER, s.account("a"))).ok, false, "already sent automatically");
    assert.equal(s.sent.length, before);
    // Had it not gone (no email on file, say), the click works once.
    await s.database.prepare("DELETE FROM checkin_final_notices").run();
    a = (await listCheckins(s.flow)).find(row => row.accountId === s.account("a"))!;
    assert.equal(a.state, "final_notice_due");

    // Only a flagged player; once.
    assert.equal((await sendFinalNotice(s.flow, RECRUITER, s.account("b"))).ok, false, "b is not flagged");
    const mails = s.sent.length;
    const [x, y] = await Promise.all([sendFinalNotice(s.flow, RECRUITER, s.account("a")), sendFinalNotice(s.flow, RECRUITER, s.account("a"))]);
    assert.equal([x, y].filter(result => result.ok).length, 1, "a double click sends once");
    assert.equal(s.sent.length, mails + 1);
    assert.equal((await s.database.prepare("SELECT sent_by, email_status FROM checkin_final_notices").first<{ sent_by: string; email_status: string }>())?.sent_by, RECRUITER.id);
    a = (await listCheckins(s.flow)).find(row => row.accountId === s.account("a"))!;
    assert.equal(a.state, "final_notice_sent");

    // A request in the last 30 days clears the flag.
    await s.request("a", "2026-12-02T12:00:00Z");
    assert.equal((await listCheckins(s.flow)).find(row => row.accountId === s.account("a"))?.flagged, false);

    // Mark complete: the Players transition, logged with the actor.
    assert.deepEqual(await quietly(() => completeFromCheckins(s.flow, RECRUITER, s.account("a"))), { ok: true });
    assert.equal((await s.database.prepare("SELECT status FROM player_contacts WHERE contact_id = ?").bind(seedContactId(PLAYERS.a)).first<{ status: string }>())?.status, "completed");
    assert.equal((await listCheckins(s.flow)).find(row => row.accountId === s.account("a"))?.state, "completed");
    assert.equal((await completeFromCheckins(s.flow, RECRUITER, s.account("a"))).ok, false, "already completed");

    // The player page card and the activity log.
    const card = await adminCheckins(s.flow, seedContactId(PLAYERS.b));
    assert.equal(card?.cycles.find(cycle => cycle.outcome === "answered")?.answers?.minutes, 150);
    const log = await activityPage(s.database, { page: 1, size: 100 }, ZONE);
    const titles = log.entries.map(entry => `${entry.title} | ${entry.actor}`);
    for (const expected of ["Check-in sent | System", "Check-in missed | System", "Check-in reminder sent | System", "Check-in answered (late) | Player",
      "Check-in final notice sent | System", "Check-in final notice sent | staff-r", "Marked complete from Check-ins | staff-r"]) assert.ok(titles.includes(expected), `${expected} in ${titles.join("; ")}`);
  } finally { await s.proxy.dispose(); }
});

test("mail guard and no mailer: outside production a non-test address gets the notice but no email; without a mailer the cron sends nothing", async () => {
  const s = await seeded("staging");
  try {
    const counts = await quietly(() => runCheckinJobs(s.flow));
    assert.deepEqual([counts.checkinsSent, counts.checkinEmails], [2, 0]);
    assert.equal(s.sent.length, 0);
    assert.equal((await s.notices("a")).length, 1);
    const none = await runCheckinJobs({ ...s.flow, mailer: undefined, now: () => at("2026-11-29") });
    assert.equal(none.checkinsSent, 0);
  } finally { await s.proxy.dispose(); }
});

test("can(): the player route is players only; staff routes are admin and Recruitment only", async () => {
  const s = await seeded();
  try {
    await runCheckinJobs(s.flow);
    const player = { id: s.account("a"), role: "player", status: "active" };
    assert.equal((await playerCheckinRoute(post("/api/player/check-in", GOOD), s.flow, ADMIN)).status, 403);
    assert.equal((await playerCheckinRoute(post("/api/player/check-in", GOOD), s.flow, null)).status, 401);
    const bad = await playerCheckinRoute(post("/api/player/check-in", { games: "" }), s.flow, player);
    assert.equal(bad.status, 400);
    assert.ok(((await bad.json()) as { errors: Record<string, string> }).errors.games);
    assert.equal((await playerCheckinRoute(post("/api/player/check-in", GOOD), s.flow, player)).status, 200);
    const path = `/api/checkins/${s.account("b")}/holds`, hold = { startsOn: "2026-11-15", endsOn: "2026-11-30", reason: "Agreed" };
    assert.equal((await staffCheckinRoute(post(path, hold), s.flow, CREATIVE, s.account("b"), "holds")).status, 403, "Creatives staff");
    assert.equal((await staffCheckinRoute(post(path, hold), s.flow, { ...player, mustChangePassword: false }, s.account("b"), "holds")).status, 403, "a player");
    assert.equal((await staffCheckinRoute(post(path, hold), s.flow, null, s.account("b"), "holds")).status, 401);
    assert.equal((await staffCheckinRoute(post(path, hold), s.flow, RECRUITER, s.account("b"), "holds")).status, 200, "Recruitment staff");
    assert.equal((await staffCheckinRoute(post(path, hold), s.flow, ADMIN, s.account("b"), "holds")).status, 200, "an admin");
    assert.equal((await staffCheckinRoute(post(`/api/checkins/${s.account("b")}/final-notice`), s.flow, ADMIN, s.account("b"), "final-notice")).status, 409, "not flagged");
  } finally { await s.proxy.dispose(); }
});

test("UI: the Home line (normal, and red with a dot after a miss), the form and the staff list", () => {
  const home = (alert?: string): PaidHome => ({ greeting: "Good morning", name: "JORDAN", status: null, unpaidLine: null, window: null, opportunities: null, result: null,
    oneThing: { title: alert ? MISSED_TITLE : DUE_TITLE, action: { label: "Send check-in", href: "/player/check-in" }, ...(alert ? { alert } : {}) } });
  const normal = renderToStaticMarkup(createElement(PaidHomeView, { home: home() }));
  assert.match(normal, /Your check-in is due/);
  assert.match(normal, /href="\/player\/check-in"/);
  assert.doesNotMatch(normal, /ds-action-card__alert/);
  const red = renderToStaticMarkup(createElement(PaidHomeView, { home: home(MISSED_LINE) }));
  assert.match(red, /ds-action-card__alert"><span class="ds-status-dot ds-status-dot--urgent"/);
  assert.match(red, /We haven&#x27;t had your check-in yet/);

  const form = renderToStaticMarkup(createElement(CheckinFormView, { checkin: { id: "c1", cycleOn: "2026-11-15", sentAt: "", dueAt: "", missed: true }, onSent: () => undefined }));
  for (const question of CHECKIN_QUESTIONS) assert.ok(form.includes(question.label), question.label);
  assert.match(form, /Send check-in/);
  assert.match(form, /ds-urgent-text/);
  assert.equal((form.match(/btn-primary/g) ?? []).length, 1, "one primary");
  assert.match(renderToStaticMarkup(createElement(CheckinFormView, { checkin: null, onSent: () => undefined })), /No check-in is open right now/);

  const row = (state: CheckinRow["state"], flagged = false): CheckinRow => ({ accountId: `acc-${state}`, contactId: `c-${state}`, name: `Player ${state}`, email: null, lastAnsweredAt: null, misses: flagged ? 2 : 0,
    state, flagged, finalNoticeAt: null, hold: null });
  const list = renderToStaticMarkup(createElement(CheckinsView, { rows: [row("final_notice_due", true), row("answered"), row("on_hold"), row("missed"), row("open")], onChanged: () => undefined }));
  for (const label of ["Final notice due", "Answered", "On hold", "Missed", "Open", "Send final notice", "Send WhatsApp manually", "Mark complete", "Flagged only"]) assert.ok(list.includes(label), label);
  const flagged = renderToStaticMarkup(createElement(CheckinsView, { rows: [row("final_notice_due", true), row("answered")], onChanged: () => undefined, initialFlagged: true }));
  assert.doesNotMatch(flagged, /Player answered/);
});

/* Issue #597 (R3 4.6): the cadence, the missed time, the final notice, the guarantee line and the flag, all from settings. */
const setting = (database: D1Database, key: string, value: string) => database.prepare("INSERT INTO portal_settings(key,value,updated_at,updated_by) VALUES (?,?,'2026-11-01T00:00:00Z','test') ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(key, value).run();

test("cadence and missed time come from settings: every 7 days, missed after 1 day", async () => {
  const s = await seeded();
  try {
    await setting(s.database, "checkin_interval_days", "7");
    await setting(s.database, "checkin_missed_after_days", "1");
    s.setClock(at("2026-11-07"));
    assert.equal((await runCheckinJobs(s.flow)).checkinsSent, 0, "6 days after going live");
    s.setClock(at("2026-11-08"));
    assert.equal((await runCheckinJobs(s.flow)).checkinsSent, 2, "7 days after going live");
    s.setClock(at("2026-11-09", "09:59:00"));
    assert.equal((await runCheckinJobs(s.flow)).checkinsMissed, 0, "under 1 day");
    s.setClock(at("2026-11-09"));
    assert.equal((await runCheckinJobs(s.flow)).checkinsMissed, 2, "1 day with no answer is a miss");
    s.setClock(at("2026-11-14"));
    assert.equal((await runCheckinJobs(s.flow)).checkinsSent, 0, "6 days after the last cycle");
    s.setClock(at("2026-11-15"));
    assert.equal((await runCheckinJobs(s.flow)).checkinsSent, 2, "7 days after the last cycle");
    assert.deepEqual((await s.cycles("a")).map(row => row.cycle_on), ["2026-11-08", "2026-11-15"]);
  } finally { await s.proxy.dispose(); }
});

test("the final notice goes when the next check-in falls due after a miss, once; the guarantee line shows only when the setting is on", async () => {
  const s = await seeded();
  try {
    const text = (key: Key, index: number) => s.mailsTo(key)[index].text;
    await runCheckinJobs({ ...s.flow, now: () => at("2026-11-15") });
    assert.match(text("a", 0), /your check-in is due\./);
    for (const expected of ["Every 2 weeks we ask how things are going", "keeps your profile accurate for clubs.", "Send your check-in: "]) assert.ok(text("a", 0).includes(expected), expected);
    s.setClock(at("2026-11-18"));
    await runCheckinJobs(s.flow);
    assert.match(text("a", 1), /your check-in is overdue\./);
    assert.ok(text("a", 1).includes("We haven't had your check-in yet. Send it now so your profile stays up to date for clubs."));
    assert.doesNotMatch(text("a", 1), /program status/);

    // The next check-in falls due while the previous was missed: the final notice, without the guarantee line (off by default).
    s.setClock(at("2026-11-29"));
    await runCheckinJobs(s.flow);
    assert.match(text("a", 2), /you missed your last check-in\./);
    assert.ok(text("a", 2).includes("Your next check-in is due now. Send it, or message us in your portal if something has changed."));
    assert.doesNotMatch(text("a", 2), /Program Terms|guarantee/);
    assert.equal(s.mailsTo("a").length, 3, "the final notice replaces the due email: one email for the check-in");
    assert.deepEqual((await s.notices("a")).map(row => row.kind), ["checkin_due", "checkin_due", "checkin_due", "checkin_final_notice"]);
    await runCheckinJobs(s.flow);
    assert.equal(s.mailsTo("a").length, 3, "a rerun sends nothing");

    // With the setting on, the line is in the next final notice (the check-in of 12-13 follows the miss of 12-02).
    await setting(s.database, "checkin_guarantee_line", "on");
    s.setClock(at("2026-12-02"));
    await runCheckinJobs(s.flow);
    s.setClock(at("2026-12-13"));
    await runCheckinJobs(s.flow);
    const last = s.mailsTo("a").at(-1)!;
    assert.match(last.text, /you missed your last check-in\./);
    assert.ok(last.text.includes(GUARANTEE_LINE) && last.text.includes("ends your program guarantee."));
    assert.ok(last.html.includes("Under the Program Terms (clause 4)") && last.html.includes(">Final notice</div>"));
    assert.equal(s.mailsTo("a").filter(mail => mail.text.includes(GUARANTEE_LINE)).length, 1);
    // The mail builder: off by default, on when asked.
    assert.ok(!checkinMail({ to: "x@example.test", name: "Ana", kind: "final", baseUrl: ORIGIN }).text.includes(GUARANTEE_LINE));
    assert.ok(checkinMail({ to: "x@example.test", name: "Ana", kind: "final", baseUrl: ORIGIN, guaranteeLine: true }).text.includes(GUARANTEE_LINE));
  } finally { await s.proxy.dispose(); }
});

test("staff already sent the final notice for the miss: the next check-in's own due email still goes (none is lost)", async () => {
  const s = await seeded();
  try {
    await runCheckinJobs({ ...s.flow, now: () => at("2026-11-15") });
    s.setClock(at("2026-11-18"));
    await runCheckinJobs(s.flow);
    assert.equal(s.mailsTo("a").length, 2, "due, then missed");
    const missed = (await s.database.prepare("SELECT id FROM checkins WHERE account_id = ? AND outcome = 'missed'").bind(s.account("a")).first<{ id: string }>())!.id;
    await s.database.prepare("INSERT INTO checkin_final_notices (id, account_id, sent_at, sent_by, email_status) VALUES (?,?,?,?,'sent')").bind(`final:${missed}`, s.account("a"), new Date(at("2026-11-19")).toISOString(), RECRUITER.id).run();
    s.setClock(at("2026-11-29"));
    await runCheckinJobs(s.flow);
    assert.equal(s.mailsTo("a").length, 3, "the new cycle's email went");
    assert.match(s.mailsTo("a")[2].text, /your check-in is due\./);
    assert.doesNotMatch(s.mailsTo("a")[2].text, /you missed your last check-in/);
    assert.equal((await s.database.prepare("SELECT count(*) AS n FROM checkin_final_notices WHERE account_id = ?").bind(s.account("a")).first<{ n: number }>())?.n, 1);
  } finally { await s.proxy.dispose(); }
});

test("a player with no email still gets the automatic final notice in the app, and its email status is skipped, not pending", async () => {
  const s = await seeded();
  try {
    await s.database.prepare("UPDATE account SET email = '' WHERE id = ?").bind(s.account("a")).run();
    await runCheckinJobs({ ...s.flow, now: () => at("2026-11-15") });
    s.setClock(at("2026-11-18"));
    await runCheckinJobs(s.flow);
    s.setClock(at("2026-11-29"));
    await runCheckinJobs(s.flow);
    assert.equal(s.mailsTo("a").length, 0);
    assert.deepEqual((await s.notices("a")).map(row => row.kind).slice(-1), ["checkin_final_notice"]);
    assert.deepEqual((await s.database.prepare("SELECT email_status FROM checkin_final_notices WHERE account_id = ?").bind(s.account("a")).all<{ email_status: string }>()).results.map(row => row.email_status), ["skipped"]);
  } finally { await s.proxy.dispose(); }
});

test("two misses in a row raise the admin flag once per streak, whatever the 30-day request rule says; nothing changes on the account", async () => {
  const s = await seeded();
  try {
    const flags = async () => (await s.database.prepare("SELECT kind, account_id, details_json, once_key FROM admin_flags").all<{ kind: string; account_id: string; details_json: string; once_key: string }>()).results;
    await runCheckinJobs({ ...s.flow, now: () => at("2026-11-15") });
    s.setClock(at("2026-11-18"));
    await runCheckinJobs(s.flow);
    assert.deepEqual(await flags(), [], "one miss is no flag");
    s.setClock(at("2026-11-29"));
    await runCheckinJobs(s.flow);
    // An opportunity request now: the staff list drops its flag, the admin flag does not wait for the 30-day rule.
    await s.request("a", "2026-11-30T00:00:00Z");
    s.setClock(at("2026-12-02"));
    await runCheckinJobs(s.flow);
    const raised = await flags();
    assert.deepEqual(raised.map(flag => [flag.kind, flag.account_id]), [["checkins_missed_two", s.account("a")], ["checkins_missed_two", s.account("b")]]);
    assert.deepEqual(JSON.parse(raised[0].details_json), { missed_in_a_row: 2, first_missed_on: "15/11/2026" });
    assert.equal((await listCheckins(s.flow)).find(row => row.accountId === s.account("a"))?.flagged, false, "the request clears the staff list's flag");
    // A third miss in the same streak raises nothing more; the rerun raises nothing either. (The request is dropped so the third check-in is not an engaged skip.)
    await runCheckinJobs(s.flow);
    await s.database.prepare("DELETE FROM opportunity_requests").run();
    s.setClock(at("2026-12-13"));
    await runCheckinJobs(s.flow);
    s.setClock(at("2026-12-16"));
    await runCheckinJobs(s.flow);
    assert.equal((await flags()).length, 2, "once per streak");
    assert.equal((await s.database.prepare("SELECT count(*) AS n FROM account WHERE status <> 'active' AND role = 'player'").first<{ n: number }>())?.n, 0, "no account changes");
    // An answer ends the streak; two new misses are a new flag.
    assert.deepEqual(await answerCheckin(s.flow, s.account("a"), GOOD), { ok: true });
    for (const [day, time] of [["2026-12-27", "10:00:00"], ["2026-12-30", "10:00:00"], ["2027-01-10", "10:00:00"], ["2027-01-13", "10:00:00"]] as const) { s.setClock(at(day, time)); await runCheckinJobs(s.flow); }
    assert.equal((await flags()).filter(flag => flag.account_id === s.account("a")).length, 2, "a new streak is a new flag");
  } finally { await s.proxy.dispose(); }
});
