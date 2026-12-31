import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PlayerOpportunitiesView } from "../src/components/player-opportunities";
import { PAYMENT_HREF, PLAN_NOT_PAID_MESSAGE, PLAN_NOT_PAID_TITLE, STAFF_LOCK_LINE, STAFF_PLAN_NOT_PAID_LINE, overdueLockMessage } from "../src/lib/opportunities";
import { addDays } from "../src/lib/payment-plan";
import { paidHome } from "../src/server/paid-home";
import { adminPlayerRequests, fitContext, playerOpportunities, playerRequestRoute, requestLock, lockOf } from "../src/server/opportunity-requests";
import type { PlayerOpportunities } from "../src/server/opportunity-requests";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";

/*
 * Issue #264 (owner decision 25 Nov 2026; issue #598 reverses its "full access once payment 1 is in": a split or Custom plan is locked until fully paid): opportunity requests also lock while a payment is overdue (#186: from the day after its due date until it
 * is recorded in full) and unlock as soon as it is recorded. Split and Custom instalments; the API's 409, the page's line and link, Home's one thing, the staff line, one plan event
 * per instalment.
 */
// tsx compiles the design-system sources with the classic JSX runtime, which looks up a global React.
Object.assign(globalThis, { React });
const NOW = Date.parse("2026-11-25T10:00:00Z"), ZONE = "Europe/London", ORIGIN = "http://localhost:3000";
const today = new Date(NOW).toISOString().slice(0, 10);

async function seeded(state: SeedState) {
  const opened = await openPortalDb(), { database } = opened, at = "2026-11-18T02:00:00Z";
  await seedTestPriceList(database);
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await run(seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-27" }));
  const submission = seedSubmissionId(state), accountId = `seed-pay-${state}`;
  await database.prepare("UPDATE payment_plans SET playing_level = 'Semi Pro', offer_zone = ?, profile_json = ? WHERE submission_id = ?")
    .bind(ZONE, JSON.stringify({ dateOfBirth: "2005-03-01", passports: "Brazil", positions: ["ST"] }), submission).run();
  await database.prepare("INSERT INTO payment_plan_extras(submission_id, profile_live_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at").bind(submission, at).run();
  for (const id of ["se", "dk"]) {
    await database.prepare(`INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, created_at, updated_at, division, positions_json, status)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,'open')`).bind(id, id.toUpperCase(), "Semi Pro", "ST", "trial", "2026-11-20", "any", at, at, "Division 2", JSON.stringify(["ST"])).run();
  }
  const context = await fitContext(database, accountId, { positions: [], passports: [] }, ZONE, NOW);
  const deps = { database, zone: ZONE, now: () => NOW };
  const ask = async (opportunityId: string) => {
    const request = new Request(`${ORIGIN}/api/player/opportunities/requests`, { method: "POST", headers: { origin: ORIGIN, host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ opportunityId, confirmed: true }) });
    const response = await playerRequestRoute(request, deps, { id: accountId, role: "player", status: "active" }, async () => true, async () => context);
    return { status: response.status, body: await response.json() as { id?: string; error?: string } };
  };
  const record = (seq: number, amountMinor: number) => database.prepare(`INSERT INTO plan_payments (id, submission_id, seq, uploaded_at, created_at, method, amount_minor, received_on, recorded_at, checked_at)
    VALUES (?,?,?,?,?,'bank_transfer',?,?,?,?)`).bind(crypto.randomUUID(), submission, seq, "2026-11-25T09:00:00Z", "2026-11-25T09:00:00Z", amountMinor, today, "2026-11-25T09:30:00Z", "2026-11-25T09:30:00Z").run();
  const lockEvents = async () => (await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = 'opportunity_requests_locked' ORDER BY rowid").bind(submission).all<{ detail_json: string }>())
    .results.map(row => JSON.parse(row.detail_json) as { seq: number });
  const home = async () => (await paidHome(deps, { id: accountId, name: "Pay Player" }, { positions: [], passports: [] }, undefined)).oneThing;
  const page = () => playerOpportunities(database, accountId, context, deps);
  return { ...opened, database, submission, accountId, contactId: seedContactId(state), deps, ask, record, lockEvents, home, page };
}

test("not overdue, payment 1 only: a split is locked as not fully paid (issue #598, reverses the 25 Nov rule); recording the last payment opens requests", async () => {
  const s = await seeded("funds_received_split");
  try {
    const item = { reason: "plan_not_paid" as const, message: PLAN_NOT_PAID_MESSAGE, title: PLAN_NOT_PAID_TITLE, href: PAYMENT_HREF };
    assert.deepEqual(await requestLock(s.deps, s.accountId), lockOf([item]), "first funds 38 days ago: the second payment is due in 4 days, and the plan is not fully paid");
    assert.deepEqual(await s.ask("se"), { status: 409, body: { error: PLAN_NOT_PAID_MESSAGE, reasons: [item] } }, "a direct POST is refused");
    assert.equal((await s.page()).lock.locked, true);
    assert.notEqual((await s.home())?.title, PLAN_NOT_PAID_MESSAGE, "Home keeps the player's next step (the CV and video are covered by payment 1); Opportunities says why requests wait");
    assert.equal((await adminPlayerRequests(s.database, s.contactId, s.deps))?.locked, STAFF_PLAN_NOT_PAID_LINE);
    assert.deepEqual(await s.lockEvents(), [], "not logged: it is a state, not an overdue event");
    const plan = await s.database.prepare("SELECT split_second_minor FROM payment_plans WHERE submission_id = ?").bind(s.submission).first<{ split_second_minor: number }>();
    await s.record(2, plan!.split_second_minor);
    assert.deepEqual(await requestLock(s.deps, s.accountId), { locked: false }, "fully paid");
    assert.equal((await s.ask("se")).status, 200);
  } finally { await s.proxy.dispose(); }
});

test("split second payment overdue: the API refuses with 409, the page, Home and staff show the lock, logged once; recording it in full lifts the lock", async () => {
  const s = await seeded("overdue");
  try {
    const message = overdueLockMessage("Second payment");
    assert.equal(message, "Your second payment is overdue, so new requests are locked. Pay it to request again.");
    assert.deepEqual(await s.ask("se"), { status: 409, body: { error: message, reasons: [{ reason: "payment_overdue", message, title: "Second payment overdue", href: PAYMENT_HREF }] } }, "a direct POST is refused");
    const page = await s.page();
    assert.deepEqual(page.lock, lockOf([{ reason: "payment_overdue", message, title: "Second payment overdue", href: PAYMENT_HREF }]));
    assert.deepEqual(await s.home(), { title: message, action: { label: "Pay now", href: PAYMENT_HREF } }, "Home's one thing is the payment");
    assert.equal((await adminPlayerRequests(s.database, s.contactId, s.deps))?.locked, STAFF_LOCK_LINE);
    assert.deepEqual((await s.lockEvents()).map(event => event.seq), [2], "logged once for the instalment, however often it is read");

    // A short part does not lift it; the rest does, with no staff action.
    const plan = await s.database.prepare("SELECT split_second_minor FROM payment_plans WHERE submission_id = ?").bind(s.submission).first<{ split_second_minor: number }>();
    await s.record(2, plan!.split_second_minor - 100);
    assert.equal((await s.ask("se")).status, 409, "part paid: still locked");
    await s.record(2, 100);
    assert.deepEqual(await requestLock(s.deps, s.accountId), { locked: false });
    assert.equal((await s.ask("se")).status, 200, "recorded in full: requests again");
    assert.notEqual((await s.home())?.action.href, PAYMENT_HREF);
    assert.equal((await adminPlayerRequests(s.database, s.contactId, s.deps))?.locked, null);
    assert.equal((await s.lockEvents()).length, 1);
  } finally { await s.proxy.dispose(); }
});

test("Custom instalment overdue: locked with the instalment's title; the next instalment, not yet due, is open; it locks again (and logs again) once overdue", async () => {
  const s = await seeded("overdue");
  try {
    const schedule = [{ amountMinor: 80000, dueOn: "2026-10-01" }, { amountMinor: 80000, dueOn: "2026-11-20" }, { amountMinor: 90000, dueOn: "2026-12-20" }];
    await s.database.prepare("UPDATE payment_plans SET schedule_json = ?, next_seq = 2, next_due_minor = 80000, split_due_date = '2026-11-20' WHERE submission_id = ?").bind(JSON.stringify(schedule), s.submission).run();
    const message = overdueLockMessage("Instalment 2 of 3");
    assert.deepEqual(await s.ask("se"), { status: 409, body: { error: message, reasons: [{ reason: "payment_overdue", message, title: "Instalment 2 of 3 overdue", href: PAYMENT_HREF }] } });
    assert.equal((await s.page()).lock.locked, true);

    // Recorded in full: the plan moves on to instalment 3 (as `advanceStatements` does), due 20 December.
    await s.record(2, 80000);
    await s.database.prepare("UPDATE payment_plans SET next_seq = 3, next_due_minor = 90000, split_due_date = '2026-12-20' WHERE submission_id = ?").bind(s.submission).run();
    const notPaid = { reason: "plan_not_paid", message: PLAN_NOT_PAID_MESSAGE, title: PLAN_NOT_PAID_TITLE, href: PAYMENT_HREF };
    assert.deepEqual(await requestLock(s.deps, s.accountId), lockOf([notPaid as never]), "instalment 3 is not due yet, but the plan is not fully paid (issue #598)");
    assert.equal((await s.ask("se")).status, 409);

    const later = { ...s.deps, now: () => Date.parse(`${addDays("2026-12-20", 1)}T10:00:00Z`) };
    const lock = await requestLock(later, s.accountId);
    assert.equal(lock.locked && lock.message, overdueLockMessage("Instalment 3 of 3"));
    assert.deepEqual((await s.lockEvents()).map(event => event.seq), [2, 3], "one event per instalment");
    assert.deepEqual(await requestLock({ ...s.deps, now: () => Date.parse("2026-12-20T10:00:00Z") }, s.accountId), lockOf([notPaid as never]), "the due day itself is not overdue: only the not-fully-paid reason");
    await s.record(3, 90000);
    assert.deepEqual(await requestLock(later, s.accountId), { locked: false }, "the last instalment recorded: fully paid");
  } finally { await s.proxy.dispose(); }
});

test("the Opportunities page while locked: the line says why and links to the payment page; Request is disabled; unlocked shows neither", () => {
  const card = { id: "se", title: "Sweden · Division 2", detail: "Striker · Trial", chips: [], fits: true, strong: false, request: null } as unknown as PlayerOpportunities["fits"][number];
  const data = (lock: PlayerOpportunities["lock"]): PlayerOpportunities => ({ fits: [card], all: [card], requested: [], pause: { paused: false, reason: null, automatic: false, pausedAt: null }, lock });
  const message = overdueLockMessage("Second payment");
  // The request button calls useRouter, which needs the app router; a stub is enough for markup.
  const render = (value: PlayerOpportunities) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as never }, createElement(PlayerOpportunitiesView, { data: value })));
  const locked = render(data(lockOf([{ reason: "payment_overdue", message, title: "Second payment overdue", href: PAYMENT_HREF }])));
  assert.ok(locked.includes(message), "the reason");
  assert.ok(locked.includes(`href="${PAYMENT_HREF}"`) && locked.includes("Go to payment"), "the way to pay");
  assert.match(locked, /<button[^>]*disabled=""[^>]*>Request this opportunity<\/button>/, "Request disabled");
  const open = render(data({ locked: false }));
  assert.ok(!open.includes(message) && !open.includes("Go to payment"));
  assert.doesNotMatch(open, /disabled=""[^>]*>Request this opportunity/);
});
