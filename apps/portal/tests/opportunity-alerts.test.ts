import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PlayerOpportunitiesView } from "../src/components/player-opportunities";
import type { PlayerOpportunities } from "../src/server/opportunity-requests";
import { alertable, alertNewOpportunity, answerResponse, markClubResponded, playerAnswerRoute, runOpportunityJobs } from "../src/server/opportunity-responses";
import { adminPlayerRequests, changeRequestStatus, fitContext, playerOpportunities, requestLock, requestOpportunity, requestStatusRoute } from "../src/server/opportunity-requests";
import { requestQueuePage } from "../src/server/opportunity-request-queue";
import { readQueueFilters } from "../src/lib/opportunity-request-queue";
import { opportunityRoute } from "../src/server/journey-admin";
import { runScheduledJobs } from "../src/server/scheduled-jobs";
import type { FlowDeps } from "../src/server/payment-flow";
import { ALERT_NOTICE_TITLE, CLUB_RESPONDED_TITLE, RESPONSE_MESSAGES, reminderDue, reminderTitle, requestStage, responseDeadline, stageLabel, timeLeft } from "../src/lib/opportunity-responses";
import { seedContactId, seedEmail, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";

/*
 * Issue #267: the new-opportunity alert (one in-app notice and one email per fitting live player, never twice; no alert for a non-fit, a player not live, an archived or back-dated
 * row; a locked player is alerted but stays locked), "Club responded" and the 48-hour window (R3.1 spec 6.9), the one reminder at 42 hours, 6 hours before the deadline (in-app and email, sent once), the
 * player's answer, "No response" and the close's outcome, every step in `plan_events`, and the cron running every job.
 */
// tsx compiles the design-system sources with the classic JSX runtime, which looks up a global React.
Object.assign(globalThis, { React });
/** The staff list, every stage, at this time. */
const queueAt = (database: D1Database, nowMs: number) => requestQueuePage({ database, now: () => nowMs }, readQueueFilters(new URLSearchParams("view=all")));
const NOW = Date.parse("2026-11-25T10:00:00Z"), HOUR = 3_600_000, ZONE = "Europe/London", ORIGIN = "http://localhost:3000";
const ADMIN = { id: "admin-1", role: "admin", status: "active", mustChangePassword: false };
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error, info = console.log; console.error = () => undefined; console.log = () => undefined; try { return await work(); } finally { console.error = error; console.log = info; } };
const request = (path: string, method: string, body: unknown) =>
  new Request(`${ORIGIN}${path}`, { method, headers: { origin: ORIGIN, host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify(body) });

/** Players: "fit" (striker, live), "cm" (midfielder, live: not a fit), "idle" (striker, not live), "locked" (striker, live, second payment overdue). */
const PLAYERS = { fit: "funds_received", cm: "funds_received_split", idle: "proof_uploaded", locked: "overdue" } as const satisfies Record<string, SeedState>;
async function seeded() {
  const opened = await openPortalDb(), { database } = opened, at = "2026-11-18T02:00:00Z", sent: Mail[] = [];
  await seedTestPriceList(database);
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await run(seedSettingsSql("2026-11-01T00:00:00Z"));
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES (?,?,?,?,?,1)").bind(ADMIN.id, "Lore", "lore@example.test", "admin", "active").run();
  for (const [key, state] of Object.entries(PLAYERS)) {
    await run(seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-27" }));
    const submission = seedSubmissionId(state);
    await database.prepare("UPDATE payment_plans SET playing_level = 'Semi Pro', offer_zone = ?, profile_json = ? WHERE submission_id = ?")
      .bind(ZONE, JSON.stringify({ dateOfBirth: "2005-03-01", passports: "Brazil", positions: [key === "cm" ? "CM" : "ST"] }), submission).run();
    if (key !== "idle") await database.prepare("INSERT INTO payment_plan_extras(submission_id, profile_live_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at").bind(submission, at).run();
  }
  const row = (id: string, values: { on?: string; status?: "open" | "closed"; archived?: boolean } = {}) => database.prepare(`INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport,
    created_at, updated_at, division, positions_json, status, archived_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(id, "SE", "Semi Pro", "ST", "trial", values.on ?? "2026-11-24", "any", at, at, "Division 2", JSON.stringify(["ST"]), values.status ?? "closed", values.archived ? at : null).run();
  let clock = NOW;
  const flow: FlowDeps = { database, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: ZONE, now: () => clock };
  const account = (key: keyof typeof PLAYERS) => `seed-pay-${PLAYERS[key]}`;
  const notices = async (key: keyof typeof PLAYERS, kind: string) => (await database.prepare("SELECT title, body, href FROM notifications WHERE account_id = ? AND kind = ? ORDER BY created_at, rowid")
    .bind(account(key), kind).all<{ title: string; body: string | null; href: string }>()).results;
  const events = async (key: keyof typeof PLAYERS, kind: string) => (await database.prepare("SELECT at, detail_json FROM plan_events WHERE submission_id = ? AND kind = ? ORDER BY at, rowid")
    .bind(seedSubmissionId(PLAYERS[key]), kind).all<{ at: string; detail_json: string }>()).results.map(item => ({ at: item.at, ...(JSON.parse(item.detail_json) as Record<string, unknown>) }));
  return { ...opened, database, sent, flow, row, account, notices, events, setClock: (ms: number) => { clock = ms; } };
}

test("rules: the alert takes open, unarchived rows dated at most 60 days back; the deadline is 48 hours; the reminder is due from 6 hours before it (42 hours in)", () => {
  assert.equal(alertable({ status: "open", archived: false, opportunityOn: "2026-09-26" }, "2026-11-25"), true, "60 days back");
  assert.equal(alertable({ status: "open", archived: false, opportunityOn: "2026-09-25" }, "2026-11-25"), false, "61 days back");
  assert.equal(alertable({ status: "open", archived: false, opportunityOn: "2026-12-10" }, "2026-11-25"), true, "a future date");
  assert.equal(alertable({ status: "open", archived: true, opportunityOn: "2026-11-25" }, "2026-11-25"), false, "archived");
  assert.equal(alertable({ status: "closed", archived: false, opportunityOn: "2026-11-25" }, "2026-11-25"), false, "closed");
  const deadline = responseDeadline(NOW, 48);
  assert.equal(deadline - NOW, 48 * HOUR);
  assert.equal(reminderDue(deadline, NOW + 41 * HOUR, 6), false, "7 hours left");
  assert.equal(reminderDue(deadline, NOW + 42 * HOUR, 6), true, "6 hours left");
  assert.equal(reminderDue(deadline, NOW + 48 * HOUR, 6), false, "the deadline");
  const open = { deadlineAt: new Date(deadline).toISOString(), answer: null };
  assert.equal(requestStage("sent_to_club", null, NOW), "sent_to_club");
  assert.equal(requestStage("sent_to_club", open, NOW), "club_responded");
  assert.equal(requestStage("sent_to_club", open, deadline), "no_response");
  assert.equal(requestStage("sent_to_club", { ...open, answer: "interested" }, deadline + HOUR), "interested");
  assert.equal(requestStage("closed", open, deadline), "closed");
  assert.equal(stageLabel("closed", "no_response"), "Closed · No response");
  assert.deepEqual([timeLeft(deadline, NOW), timeLeft(deadline, deadline - 45 * 60_000), timeLeft(deadline, deadline)], ["48 h left", "45 min left", "Time is up"]);
});

test("alert: opening a row alerts each fitting live player once (notice, email, plan event); a non-fit or a player not live gets none; a locked player is alerted and stays locked", async () => {
  const s = await seeded();
  try {
    await s.row("se");
    // Issue #489: a salary on the row never reaches the alert's notice or email.
    await s.database.prepare("UPDATE opportunities SET salary = ? WHERE id = ?").bind("€1,500–2,000 / month", "se").run();
    const open = (id: string, status: "open" | "closed") => opportunityRoute(request(`/api/opportunities/${id}`, "PATCH", { status }), {
      database: s.database, now: () => NOW, onOpened: async opened => alertNewOpportunity(s.flow, opened),
    }, ADMIN, id);
    assert.equal((await quietly(() => open("se", "open"))).status, 200);
    for (const key of ["fit", "locked"] as const) {
      const notices = await s.notices(key, "opportunity_alert");
      assert.deepEqual(notices.map(item => [item.title, item.href]), [[ALERT_NOTICE_TITLE, "/player/opportunities"]], `${key}: one notice`);
      assert.match(notices[0].body ?? "", /^Sweden · Division 2: Striker · Trial$/);
      assert.deepEqual((await s.events(key, "opportunity_alert_sent")).map(event => event.opportunityId), ["se"]);
    }
    assert.deepEqual(await s.notices("cm", "opportunity_alert"), [], "not a fit");
    assert.deepEqual(await s.notices("idle", "opportunity_alert"), [], "not live");
    assert.deepEqual(s.sent.map(mail => mail.to).sort(), [seedEmail(PLAYERS.fit), seedEmail(PLAYERS.locked)].sort());
    for (const mail of s.sent) assert.match(mail.subject, /a new opportunity is open\.$/, "the spec's headline is the subject");
    assert.match(s.sent[0].html, /Privacy/i, "the shared layout with the privacy footer");
    assert.doesNotMatch(s.sent[0].text, /club name|salary/i);
    assert.match(s.sent[0].text, /Country: Sweden\nLeague: Division 2\nPosition: Striker\nType: Trial/);
    for (const mail of s.sent) for (const part of [mail.text, mail.html, mail.subject]) assert.ok(!part.includes("1,500") && !/salary/i.test(part), "no salary in the alert email");
    for (const key of ["fit", "locked"] as const) for (const item of await s.notices(key, "opportunity_alert")) assert.ok(!`${item.title} ${item.body}`.includes("1,500"), "no salary in the notice");
    const lock = await requestLock({ database: s.database, zone: ZONE, now: () => NOW }, s.account("locked"));
    assert.equal(lock.locked, true, "the locked player is alerted but stays locked");

    // Close and open again, or a second call: nobody is alerted twice.
    await quietly(() => open("se", "closed"));
    await quietly(() => open("se", "open"));
    assert.deepEqual(await alertNewOpportunity(s.flow, "se"), { alerts: 0, alertEmails: 0 });
    assert.equal((await s.notices("fit", "opportunity_alert")).length, 1);
    assert.equal(s.sent.length, 2);
    assert.equal((await s.database.prepare("SELECT COUNT(*) AS n FROM opportunity_alerts WHERE emailed_at IS NOT NULL").first<{ n: number }>())?.n, 2);
  } finally { await s.proxy.dispose(); }
});

test("alert: no alert for an archived row, a closed row or one dated more than 60 days back", async () => {
  const s = await seeded();
  try {
    await s.row("old", { status: "open", on: "2026-09-20" });
    await s.row("gone", { status: "open", archived: true });
    await s.row("shut");
    for (const id of ["old", "gone", "shut", "missing"]) assert.deepEqual(await alertNewOpportunity(s.flow, id), { alerts: 0, alertEmails: 0 }, id);
    assert.equal(s.sent.length, 0);
    assert.equal((await s.database.prepare("SELECT COUNT(*) AS n FROM notifications WHERE kind = 'opportunity_alert'").first<{ n: number }>())?.n, 0);
  } finally { await s.proxy.dispose(); }
});

test("response window: Club responded on Sent to club only; 48-hour deadline; one reminder at 42 hours (in-app and email); answer once, before the deadline; status and log", async () => {
  const s = await seeded();
  try {
    await s.row("se", { status: "open" });
    const fit = s.account("fit"), context = await fitContext(s.database, fit, { positions: [], passports: [] }, ZONE, NOW);
    const made = await requestOpportunity({ database: s.database, zone: ZONE, now: () => NOW }, fit, context, { opportunityId: "se", confirmed: true });
    assert.ok(made.ok);
    const id = made.id;
    const mark = (status: string) => quietly(() => requestStatusRoute(request(`/api/opportunity-requests/${id}`, "PATCH", { status }), s.flow, ADMIN, id));
    assert.equal((await mark("club_responded")).status, 409, "only once Sent to club");
    assert.equal((await mark("sent_to_club")).status, 200);
    const marked = await mark("club_responded");
    assert.equal(marked.status, 200);
    const deadlineAt = new Date(NOW + 48 * HOUR).toISOString();
    assert.deepEqual(await marked.json(), { ok: true, deadlineAt });
    assert.deepEqual(await (await mark("club_responded")).json(), { ok: true, deadlineAt }, "marking again keeps the first deadline");
    assert.deepEqual((await s.notices("fit", "opportunity_request")).map(item => item.title).at(-1), CLUB_RESPONDED_TITLE);
    assert.match(s.sent.map(mail => mail.subject).join("|"), /^[^|]*a club has responded\.$/);
    assert.match(s.sent[0].text, /Answer in your portal by 27\/11\/2026, 10:00 your time\./, "the deadline in the player's zone (London), DD/MM/YYYY and 24 hours");
    assert.deepEqual((await s.events("fit", "opportunity_club_responded")).map(event => [event.at, event.deadlineAt]), [[new Date(NOW).toISOString(), deadlineAt]]);
    assert.match((await s.notices("fit", "opportunity_request")).at(-1)?.body ?? "", /within 48 hours/);

    const page = await playerOpportunities(s.database, fit, context, { zone: ZONE, now: () => NOW });
    assert.deepEqual([page.requested[0].stage, page.requested[0].statusLabel, page.requested[0].response], ["club_responded", "Club responded", { respondedAt: new Date(NOW).toISOString(), deadlineAt, answer: null }]);
    assert.equal((await queueAt(s.database, NOW)).rows[0].stageLabel, "Club responded");

    // The cron: nothing 7 hours before; the reminder from 6 hours before (42 hours in), once.
    const jobs = (ms: number) => { s.setClock(ms); return quietly(() => runOpportunityJobs(s.flow)); };
    assert.deepEqual(await jobs(NOW + 41 * HOUR), { responseReminders: 0, responseExpiries: 0 });
    assert.deepEqual(await jobs(NOW + 42 * HOUR), { responseReminders: 1, responseExpiries: 0 });
    assert.deepEqual(await jobs(NOW + 43 * HOUR), { responseReminders: 0, responseExpiries: 0 }, "sent once");
    assert.deepEqual((await s.notices("fit", "opportunity_request")).filter(item => item.title === reminderTitle(6)).length, 1);
    assert.equal(reminderTitle(6), "6 hours left to answer the club");
    assert.match(s.sent.at(-1)?.subject ?? "", /6 hours left to answer the club\.$/);
    assert.match(s.sent.at(-1)?.text ?? "", /answer before 27\/11\/2026, 10:00 your time\. After that, the request closes\./);
    assert.deepEqual((await s.events("fit", "opportunity_response_reminder")).map(event => event.channels), [["in_app", "email"]]);

    // The answer: players only, their own request, a real answer, once.
    const answer = (body: unknown, user = { id: fit, role: "player", status: "active" }, at = NOW + 43 * HOUR) =>
      playerAnswerRoute(request(`/api/player/opportunities/requests/${id}/response`, "POST", body), { database: s.database, now: () => at }, user, id);
    assert.equal((await answer({ answer: "interested" }, { ...ADMIN })).status, 403);
    assert.equal((await answer({ answer: "interested" }, { id: s.account("locked"), role: "player", status: "active" })).status, 404, "another player's request");
    assert.equal((await answer({ answer: "maybe" })).status, 400);
    const yes = await answer({ answer: "interested" });
    assert.deepEqual([yes.status, await yes.json()], [200, { ok: true, answer: "interested" }]);
    assert.deepEqual(await (await answer({ answer: "not_interested" })).json(), { error: RESPONSE_MESSAGES.answered });
    assert.deepEqual((await s.events("fit", "opportunity_response_answered")).map(event => [event.at, event.answer]), [[new Date(NOW + 43 * HOUR).toISOString(), "interested"]]);
    assert.equal((await s.database.prepare("SELECT COUNT(*) AS n FROM notifications WHERE account_id = ? AND kind = 'opportunity_answer'").bind(ADMIN.id).first<{ n: number }>())?.n, 1, "the team hears of it");
    const after = await playerOpportunities(s.database, fit, context, { zone: ZONE, now: () => NOW + 44 * HOUR });
    assert.equal(after.requested[0].statusLabel, "Interested");
    assert.deepEqual(await jobs(NOW + 49 * HOUR), { responseReminders: 0, responseExpiries: 0 }, "an answered request never expires");

    // Close: the outcome is the answer.
    assert.ok((await changeRequestStatus({ database: s.database, now: () => NOW + 50 * HOUR }, ADMIN, id, "closed")).ok);
    assert.deepEqual((await s.events("fit", "opportunity_response_outcome")).map(event => event.outcome), ["interested"]);
    const record = await adminPlayerRequests(s.database, seedContactId(PLAYERS.fit), { zone: ZONE, now: () => NOW + 50 * HOUR });
    assert.equal(record?.requests[0].stageLabel, "Closed · Interested");
  } finally { await s.proxy.dispose(); }
});

test("no response: after 48 hours the player cannot answer, staff see No response (logged once), and closing logs the outcome No response", async () => {
  const s = await seeded();
  try {
    await s.row("se", { status: "open" });
    const fit = s.account("fit"), context = await fitContext(s.database, fit, { positions: [], passports: [] }, ZONE, NOW);
    const made = await requestOpportunity({ database: s.database, zone: ZONE, now: () => NOW }, fit, context, { opportunityId: "se", confirmed: true });
    assert.ok(made.ok);
    assert.ok((await changeRequestStatus({ database: s.database, now: () => NOW }, ADMIN, made.id, "sent_to_club")).ok);
    assert.ok((await quietly(() => markClubResponded(s.flow, ADMIN, made.id))).ok);
    s.setClock(NOW + 48 * HOUR);
    assert.deepEqual(await quietly(() => runOpportunityJobs(s.flow)), { responseReminders: 0, responseExpiries: 1 }, "the missed reminder is not sent late");
    assert.deepEqual(await quietly(() => runOpportunityJobs(s.flow)), { responseReminders: 0, responseExpiries: 0 }, "logged once");
    assert.deepEqual((await s.events("fit", "opportunity_response_expired")).map(event => event.outcome), ["no_response"]);
    assert.deepEqual(await answerResponse({ database: s.database, now: () => NOW + 48 * HOUR }, fit, made.id, { answer: "interested" }), { ok: false, status: 409, error: RESPONSE_MESSAGES.late });
    const queue = await queueAt(s.database, NOW + 48 * HOUR);
    assert.deepEqual([queue.rows[0].stage, queue.rows[0].stageLabel], ["no_response", "No response"]);
    assert.ok((await changeRequestStatus({ database: s.database, now: () => NOW + 49 * HOUR }, ADMIN, made.id, "closed")).ok);
    assert.deepEqual((await s.events("fit", "opportunity_response_outcome")).map(event => event.outcome), ["no_response"]);
    assert.equal((await queueAt(s.database, NOW + 49 * HOUR)).rows[0].stageLabel, "Closed · No response");
  } finally { await s.proxy.dispose(); }
});

test("the cron runs every job: payment jobs, message emails, onboard-by jobs and the opportunity reminders; one failing job never stops the others", async () => {
  const s = await seeded();
  try {
    const counts = await quietly(() => runScheduledJobs(s.flow));
    for (const key of ["reminders", "messageEmails", "onboardReminders", "responseReminders", "responseExpiries"]) assert.ok(key in counts, key);
    // A broken opportunity table: the opportunity jobs fail, the rest still answer.
    await s.database.prepare("ALTER TABLE opportunity_responses RENAME TO opportunity_responses_gone").run();
    const after = await quietly(() => runScheduledJobs(s.flow));
    assert.ok("reminders" in after && "messageEmails" in after && "onboardReminders" in after);
    assert.equal("responseReminders" in after, false);
  } finally { await s.proxy.dispose(); }
});

test("the Respond card: a club response waiting leads the Requested tab with Interested, Not interested and the countdown; the other tabs point to it", () => {
  const deadlineAt = new Date(Date.now() + 5 * HOUR + 30 * 60_000).toISOString(), respondedAt = new Date(Date.parse(deadlineAt) - 48 * HOUR).toISOString();
  const data: PlayerOpportunities = {
    fits: [], all: [], pause: { paused: false, reason: null, automatic: false, pausedAt: null }, lock: { locked: false },
    requested: [
      { id: "r-old", title: "Poland", detail: "Striker · Trial", status: "closed", statusLabel: "Closed", stage: "closed", response: null, opportunityId: "o-old", matched: false },
      { id: "r-1", title: "Sweden · Division 2", detail: "Striker · Trial", status: "sent_to_club", statusLabel: "Club responded", stage: "club_responded", response: { respondedAt, deadlineAt, answer: null }, opportunityId: "o-1", matched: false },
    ],
  };
  const render = (tab: "fits" | "requested") => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as never }, createElement(PlayerOpportunitiesView, { data, initialTab: tab })));
  const requested = render("requested");
  assert.ok(requested.indexOf("Sweden · Division 2") < requested.indexOf("Poland"), "the waiting response leads");
  assert.match(requested, />Interested</);
  assert.match(requested, />Not interested</);
  assert.match(requested, /5 h (29|30) min left/);
  assert.match(requested, /Club responded/);
  assert.match(requested, /Tell us within 48 hours if you are interested\./, "the window the row was given");
  assert.doesNotMatch(requested, /Matched for you/, "an open opportunity has no tag");
  const fits = render("fits");
  assert.match(fits, /A club responded/);
  assert.match(fits, /Answer now/);
  // Issue #628: Answer now is a link-styled button, not a filled one.
  assert.match(fits, /<button type="button" class="link">Answer now<\/button>/);
});
