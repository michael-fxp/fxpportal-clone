import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PlayerOpportunitiesView } from "../src/components/player-opportunities";
import { ReadinessHomeView } from "../src/components/readiness-home";
import { ONBOARDING_HREF, ONBOARDING_LOCK_MESSAGE, ONBOARDING_OVERDUE, ONBOARDING_PAUSED_LINE, STAFF_ONBOARDING_LOCK_LINE, daysToOnboard, onboardCountdownText, onboardReminderKind, onboardingOverdue } from "../src/lib/onboard-by";
import { overdueLockMessage } from "../src/lib/opportunities";
import { PRIVACY_URL } from "../src/lib/privacy";
import type { Readiness } from "../src/lib/readiness";
import type { Mail } from "../src/lib/approval-notice";
import { adminPlayerRequests, fitContext, playerRequestRoute, requestLock, lockOf } from "../src/server/opportunity-requests";
import type { PlayerOpportunities } from "../src/server/opportunity-requests";
import { onboardCountdown, onboardState } from "../src/server/onboard-by";
import { planReview } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { runOnboardByJobs } from "../src/server/payment-flow-jobs";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";

/*
 * Issue #276 (owner decision 25 Nov 2026: soft lock plus a staff alert). The onboard-by date is `offer_expires_on`; the countdown is in calendar days in the offer's zone. Reminders at
 * 7 days, 2 days and on the day, each once, only while the paid player is not live. The day after, still not live: requests lock (409 and the page), staff see it and get one alert,
 * one event when the lock starts and one when it lifts. The overdue payment lock (#264) comes first. Unpaid offers are never locked.
 */
Object.assign(globalThis, { React });
const ZONE = "Europe/London", ORIGIN = "https://portal.test", ONBOARD_BY = "2026-11-27";
const at = (day: string, time = "10:00:00") => Date.parse(`${day}T${time}Z`);
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };

async function seeded(state: SeedState, options: { live?: boolean; seedNow?: number } = {}) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await seedTestPriceList(database);
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)").run();
  await run(seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(seedPlayerSql(state, { passwordHash: "hash", now: new Date(options.seedNow ?? at("2026-11-18")).toISOString(), offerExpiresOn: ONBOARD_BY }));
  const submission = seedSubmissionId(state), accountId = `seed-pay-${state}`;
  await database.prepare("UPDATE payment_plans SET offer_zone = ?, playing_level = 'Semi Pro', profile_json = ? WHERE submission_id = ?")
    .bind(ZONE, JSON.stringify({ dateOfBirth: "2005-03-01", passports: "Brazil", positions: ["ST"] }), submission).run();
  const goLive = () => database.prepare("INSERT INTO payment_plan_extras(submission_id, profile_live_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at")
    .bind(submission, "2026-11-30T09:00:00Z").run();
  if (options.live) await goLive();
  let clock = at("2026-11-18");
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock };
  const deps = { database, zone: ZONE, now: () => clock };
  const jobs = () => quietly(() => runOnboardByJobs(flow));
  const events = async (kind: string) => (await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = ? ORDER BY rowid").bind(submission, kind).all<{ detail_json: string }>())
    .results.map(row => JSON.parse(row.detail_json) as Record<string, unknown>);
  const notices = async (account: string, kind: string) => (await database.prepare("SELECT id, title, href FROM notifications WHERE account_id = ? AND kind = ? ORDER BY rowid").bind(account, kind).all<{ id: string; title: string; href: string }>()).results;
  const ask = async (live: boolean) => {
    const context = await fitContext(database, accountId, { positions: [], passports: [] }, ZONE, clock);
    const request = new Request(`${ORIGIN}/api/player/opportunities/requests`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify({ opportunityId: "se", confirmed: true }) });
    const response = await playerRequestRoute(request, deps, { id: accountId, role: "player", status: "active" }, async () => live, async () => context);
    return { status: response.status, body: await response.json() as { error?: string } };
  };
  return { ...opened, database, sent, submission, accountId, contactId: seedContactId(state), deps, jobs, events, notices, ask, goLive, setClock: (ms: number) => { clock = ms; } };
}

test("countdown: calendar days, 'Last day to onboard' on the day, then 'Onboarding overdue'", () => {
  assert.equal(daysToOnboard(ONBOARD_BY, "2026-11-20"), 7);
  assert.equal(daysToOnboard(ONBOARD_BY, "2026-11-27"), 0);
  assert.equal(daysToOnboard(ONBOARD_BY, "2026-11-28"), -1);
  assert.equal(daysToOnboard("2026-03-30", "2026-03-28"), 2, "calendar days across a clock change");
  assert.equal(daysToOnboard(null, "2026-11-20"), null);
  assert.equal(daysToOnboard("27/11/2026", "2026-11-20"), null);
  const texts = ["2026-11-18", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-12-10"].map(day => onboardCountdownText(daysToOnboard(ONBOARD_BY, day)!));
  assert.deepEqual(texts, ["9 days left to onboard", "2 days left to onboard", "1 day left to onboard", "Last day to onboard", "Onboarding overdue", "Onboarding overdue"]);
});

test("reminder days: 7 days (7 to 3 left), 2 days (2 and 1 left), on the day; none before, none after", () => {
  const kinds = [9, 8, 7, 5, 3, 2, 1, 0, -1].map(days => onboardReminderKind(days));
  assert.deepEqual(kinds, [null, null, "7d", "7d", "7d", "2d", "2d", "day", null]);
  assert.equal(onboardReminderKind(null), null);
});

test("the lock rule: paid, not complete, after the date; never unpaid, never complete, never on the day", () => {
  const base = { paid: true, complete: false, onboardBy: ONBOARD_BY, today: "2026-11-28" };
  assert.equal(onboardingOverdue(base), true);
  assert.equal(onboardingOverdue({ ...base, today: ONBOARD_BY }), false, "the day itself is not overdue");
  assert.equal(onboardingOverdue({ ...base, complete: true }), false, "lifted at 100");
  assert.equal(onboardingOverdue({ ...base, paid: false }), false, "unpaid offers keep #185");
  assert.equal(onboardingOverdue({ ...base, onboardBy: null }), false);
});

test("Home: the countdown joins the meta line; overdue adds the paused notice; at 100 neither shows", () => {
  const readiness: Readiness = { score: 60, rows: [{ id: "cv", title: "Your CV", points: 20, state: "todo", step: "cv" }], next: { id: "cv", title: "Your CV", points: 20, state: "todo", step: "cv" } };
  const plan = { onboardBy: "Fri 27 Nov", window: null, fullyPaid: true, firstWeekVideoUrl: null };
  const render = (countdown: { text: string; overdue: boolean } | null, score = 60) => renderToStaticMarkup(createElement(ReadinessHomeView, { readiness: { ...readiness, score }, plan, countdown }));
  const early = render({ text: "5 days left to onboard", overdue: false });
  assert.ok(early.includes("Onboard by Fri 27 Nov · 5 days left to onboard"));
  assert.ok(!early.includes(ONBOARDING_PAUSED_LINE));
  assert.ok(render({ text: "Last day to onboard", overdue: false }).includes("Last day to onboard"));
  const late = render({ text: ONBOARDING_OVERDUE, overdue: true });
  assert.ok(late.includes(`Onboard by Fri 27 Nov · ${ONBOARDING_OVERDUE}`) && late.includes(ONBOARDING_PAUSED_LINE));
  const done = render({ text: ONBOARDING_OVERDUE, overdue: true }, 100);
  assert.ok(!done.includes(ONBOARDING_PAUSED_LINE) && !done.includes(ONBOARDING_OVERDUE));
  assert.ok(render(null).includes(">Onboard by Fri 27 Nov<"), "no countdown: the date alone, as before");
});

test("the countdown on Home is for a paid player who is not live; read in the offer's zone", async () => {
  const s = await seeded("funds_received");
  try {
    s.setClock(at("2026-11-20"));
    assert.deepEqual(onboardCountdown(await onboardState(s.database, s.accountId, "UTC", at("2026-11-20"))), { text: "7 days left to onboard", overdue: false });
    // 23:30 UTC on the 27th is already the 28th in Manila: the offer's zone decides.
    await s.database.prepare("UPDATE payment_plans SET offer_zone = 'Asia/Manila' WHERE submission_id = ?").bind(s.submission).run();
    assert.deepEqual(onboardCountdown(await onboardState(s.database, s.accountId, "UTC", at("2026-11-27", "23:30:00"))), { text: ONBOARDING_OVERDUE, overdue: true });
    await s.goLive();
    assert.equal(onboardCountdown(await onboardState(s.database, s.accountId, "UTC", at("2026-11-20"))), null, "complete: no countdown");
  } finally { await s.proxy.dispose(); }
  const unpaid = await seeded("awaiting_payment");
  try {
    assert.equal(onboardCountdown(await onboardState(unpaid.database, unpaid.accountId, "UTC", at("2026-11-20"))), null, "unpaid: no countdown");
  } finally { await unpaid.proxy.dispose(); }
});

test("reminders: 7 days, 2 days and on the day, an in-app notice and an email each, sent once", async () => {
  const s = await seeded("funds_received");
  try {
    s.setClock(at("2026-11-19"));
    assert.equal((await s.jobs()).onboardReminders, 0, "8 days left: none yet");
    const days = [["2026-11-20", "7 days left to finish onboarding"], ["2026-11-25", "2 days left to finish onboarding"], ["2026-11-27", "Today is your last day to onboard"]] as const;
    for (const [day, subject] of days) {
      s.setClock(at(day));
      assert.equal((await s.jobs()).onboardReminders, 1, day);
      s.setClock(at(day, "10:15:00"));
      assert.equal((await s.jobs()).onboardReminders, 0, `${day}: the next run sends nothing`);
      assert.equal(s.sent.at(-1)?.subject, subject);
      assert.equal(s.sent.at(-1)?.to, "pay-funds-received@example.test");
      assert.ok(s.sent.at(-1)?.html?.includes(`href="${PRIVACY_URL}"`), `${day}: the shared footer with the Privacy Policy link (issue #279)`);
    }
    s.setClock(at("2026-11-26"));
    assert.equal((await s.jobs()).onboardReminders, 0, "the 2-day reminder went already");
    assert.equal(s.sent.length, 3);
    const notices = await s.notices(s.accountId, "onboard_reminder");
    assert.deepEqual(notices.map(notice => notice.title), ["7 days left to finish onboarding", "2 days left to finish onboarding", "Last day to finish onboarding"]);
    assert.ok(notices.every(notice => notice.href === ONBOARDING_HREF));
    assert.deepEqual((await s.events("onboard_reminder_sent")).map(event => event.kind), ["7d", "2d", "day"]);
  } finally { await s.proxy.dispose(); }
});

test("no reminder once live (score 100), and none for an unpaid offer", async () => {
  const live = await seeded("funds_received", { live: true });
  try {
    for (const day of ["2026-11-20", "2026-11-25", "2026-11-27", "2026-11-28"]) { live.setClock(at(day)); assert.deepEqual(await live.jobs(), { onboardReminders: 0, onboardLocks: 0, onboardLifts: 0 }); }
    assert.equal(live.sent.length, 0);
  } finally { await live.proxy.dispose(); }
  const unpaid = await seeded("awaiting_payment");
  try {
    for (const day of ["2026-11-20", "2026-11-27", "2026-11-28"]) { unpaid.setClock(at(day)); assert.deepEqual(await unpaid.jobs(), { onboardReminders: 0, onboardLocks: 0, onboardLifts: 0 }); }
    unpaid.setClock(at("2026-11-28"));
    assert.deepEqual(await requestLock(unpaid.deps, unpaid.accountId), { locked: false }, "unpaid: no onboarding lock");
  } finally { await unpaid.proxy.dispose(); }
});

test("after the date below 100: the API answers 409, staff see it, one alert and one event; it lifts at 100 with one event", async () => {
  const s = await seeded("funds_received");
  try {
    s.setClock(at(ONBOARD_BY, "22:00:00"));
    assert.deepEqual(await requestLock(s.deps, s.accountId), { locked: false }, "the last day itself is open");
    s.setClock(at("2026-11-28"));
    const locked = lockOf([{ reason: "onboarding_overdue", message: ONBOARDING_LOCK_MESSAGE, title: ONBOARDING_OVERDUE, href: ONBOARDING_HREF }]);
    assert.deepEqual(await requestLock(s.deps, s.accountId), locked);
    // Not live yet: the route says why (409) rather than a bare refusal; and the request path itself refuses too.
    assert.deepEqual(await s.ask(false), { status: 409, body: { error: ONBOARDING_LOCK_MESSAGE, reasons: locked.locked ? locked.reasons : [] } });
    assert.deepEqual(await s.ask(true), { status: 409, body: { error: ONBOARDING_LOCK_MESSAGE, reasons: locked.locked ? locked.reasons : [] } });
    const staff = await adminPlayerRequests(s.database, s.contactId, s.deps);
    assert.equal(staff?.locked, STAFF_ONBOARDING_LOCK_LINE);
    assert.equal(staff?.lockReason, "onboarding_overdue");
    assert.equal((await planReview(s.database, s.submission, { id: "lore", reviewer: true, approver: false }, { zone: ZONE, nowMs: at("2026-11-28") }))?.onboardingOverdue, true);

    assert.equal((await s.jobs()).onboardLocks, 1);
    s.setClock(at("2026-11-28", "10:15:00"));
    assert.equal((await s.jobs()).onboardLocks, 0, "one alert per lock");
    s.setClock(at("2026-11-29"));
    assert.equal((await s.jobs()).onboardLocks, 0);
    const alerts = await s.notices("lore", "onboarding_overdue");
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].title, "Onboarding overdue: Pay funds received");
    assert.equal(alerts[0].href, `/approvals/${s.submission}`);
    assert.deepEqual(await s.events("onboarding_lock_started"), [{ reason: "onboarding_overdue", onboardBy: ONBOARD_BY }]);
    assert.equal(s.sent.length, 0, "no reminder after the date and no email to staff");

    // Onboarding complete: the lock lifts at once with no staff action; the cron logs one lift.
    await s.goLive();
    assert.deepEqual(await requestLock(s.deps, s.accountId), { locked: false });
    assert.equal((await adminPlayerRequests(s.database, s.contactId, s.deps))?.locked, null);
    assert.equal((await planReview(s.database, s.submission, { id: "lore", reviewer: true, approver: false }, { zone: ZONE, nowMs: at("2026-11-29") }))?.onboardingOverdue, false);
    assert.equal((await s.jobs()).onboardLifts, 1);
    s.setClock(at("2026-11-29", "10:15:00"));
    assert.equal((await s.jobs()).onboardLifts, 0);
    assert.deepEqual(await s.events("onboarding_lock_lifted"), [{ reason: "onboarding_complete", onboardBy: ONBOARD_BY }]);
    // No payment or plan change.
    const plan = await s.database.prepare("SELECT s.status, p.offer_expires_on FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.id = ?").bind(s.submission).first();
    assert.deepEqual(plan, { status: "funds_received", offer_expires_on: ONBOARD_BY });
  } finally { await s.proxy.dispose(); }
});

test("lock priority: an overdue payment (#264) comes before the onboarding lock; once paid, the onboarding lock shows", async () => {
  // A split whose first funds came 24 days before 25 Nov: the second payment is due 29 Nov, overdue from 30 Nov. The onboard-by date is 27 Nov.
  const s = await seeded("funds_received_split", { seedNow: at("2026-11-25") });
  try {
    s.setClock(at("2026-11-28"));
    assert.equal((await requestLock(s.deps, s.accountId)).locked && (await requestLock(s.deps, s.accountId) as { reason: string }).reason, "onboarding_overdue");
    s.setClock(at("2026-12-01"));
    const both = await requestLock(s.deps, s.accountId);
    assert.ok(both.locked && both.reason === "payment_overdue" && both.message === overdueLockMessage("Second payment"), "the payment first");
    assert.equal((await adminPlayerRequests(s.database, s.contactId, s.deps))?.lockReason, "payment_overdue");
    await s.database.prepare(`INSERT INTO plan_payments (id, submission_id, seq, uploaded_at, created_at, method, amount_minor, received_on, recorded_at, checked_at)
      SELECT ?, ?, 2, ?, ?, 'bank_transfer', split_second_minor, ?, ?, ? FROM payment_plans WHERE submission_id = ?`)
      .bind(crypto.randomUUID(), s.submission, "2026-12-01T09:00:00Z", "2026-12-01T09:00:00Z", "2026-12-01", "2026-12-01T09:30:00Z", "2026-12-01T09:30:00Z", s.submission).run();
    const after = await requestLock(s.deps, s.accountId);
    assert.ok(after.locked && after.reason === "onboarding_overdue", "paid: onboarding is still overdue");
  } finally { await s.proxy.dispose(); }
});

test("the Opportunities page under the onboarding lock: the line, a link to finish onboarding, Request disabled", () => {
  const card = { id: "se", title: "Sweden · Division 2", detail: "Striker · Trial", chips: [], fits: true, strong: false, request: null } as unknown as PlayerOpportunities["fits"][number];
  const data: PlayerOpportunities = { fits: [card], all: [card], requested: [], pause: { paused: false, reason: null, automatic: false, pausedAt: null },
    lock: lockOf([{ reason: "onboarding_overdue", message: ONBOARDING_LOCK_MESSAGE, title: ONBOARDING_OVERDUE, href: ONBOARDING_HREF }]) };
  const html = renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as never }, createElement(PlayerOpportunitiesView, { data })));
  assert.ok(html.includes(ONBOARDING_LOCK_MESSAGE) && html.includes(ONBOARDING_OVERDUE));
  assert.ok(html.includes(`href="${ONBOARDING_HREF}"`) && html.includes("Finish onboarding"));
  assert.ok(!html.includes("Go to payment"));
  assert.match(html, /<button[^>]*disabled=""[^>]*>Request this opportunity<\/button>/);
});
