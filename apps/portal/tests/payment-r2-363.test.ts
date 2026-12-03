import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Mail } from "../src/lib/approval-notice";
import { PaymentScreenView, PAY_BALANCE_TITLE, VERIFYING_LINE, balanceDueTitle } from "../src/components/payment-screen";
import { PlanChangeCard } from "../src/components/plan-change-card";
import { PaymentTaskList, REVOLUT_CONVERT_HELP } from "../src/components/payment-task-list";
import { paymentScreen, planAction } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { listPaymentTasks, openTaskCount, paymentTaskAction } from "../src/server/payment-tasks";
import { PLAN_CHANGE_APPROVAL_GONE, PLAN_CHANGE_APPROVAL_OPEN, PLAN_CHANGE_CLOSED, adjustAmountDue, changePlan, decidePlanChangeApproval, openPlanChangeApproval, planVersions } from "../src/server/plan-change";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { emptySetup } from "../src/lib/payment-plan";
import type { SeedState } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";

Object.assign(globalThis, { React });

/*
 * Issue #363 (R2 §5.1 to §5.3): "Balance due", the Revolut convert task, the plan change rules of §5.2 (full to split waits for the funds approver, the old letter voided,
 * split to full after the first payment with "Pay your balance now", no portal path after a payment) and the verifying card's copy. Local D1 and R2, a fixed clock, a
 * capturing mailer, no network. (The upgrade offer's tests are in email-video-cv-mails.test.ts and membership.test.ts.)
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), AT = "2026-11-01T00:00:00.000Z";
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
const post = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", body: JSON.stringify(body), headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" } });

/** Jaden: funds reviewer and approver. Lore: funds reviewer only. Kaz: the closer who onboarded the player. */
const STAFF = {
  jaden: { id: "jaden", role: "admin", status: "active" },
  lore: { id: "lore", role: "admin", status: "active" },
  kaz: { id: "closer-kaz", role: "closer", status: "active" },
};
type Who = keyof typeof STAFF;

async function world(state: SeedState = "awaiting_payment") {
  const opened = await openPortalDb(), { database, files } = opened, id = seedSubmissionId(state);
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer,is_funds_approver) VALUES ('jaden','Jaden','jaden@example.test','admin','active',1,1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('closer-kaz','Kaz Closer','kaz@example.test','closer','active',1)"),
    database.prepare("INSERT INTO price_lists(id, name, created_at, updated_at) VALUES ('pl-up', 'Up', ?, ?)").bind(AT, AT),
    database.prepare(`INSERT INTO price_book_rows(id, list_id, program, full_minor, first_minor, second_minor, created_at, updated_at) VALUES
      ('pr-up-one', 'pl-up', 'one_window', 160000, 90000, 80000, ?, ?), ('pr-up-two', 'pl-up', 'two_window', 250000, 160000, 100000, ?, ?)`).bind(AT, AT, AT, AT),
    database.prepare("INSERT INTO price_list_closers(account_id, list_id, assigned_at) VALUES ('closer-kaz', 'pl-up', ?)").bind(AT),
  ]);
  await run(database, seedSettingsSql(AT));
  await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-25", closerEmail: "kaz@example.test" }));
  await database.batch([
    database.prepare("UPDATE payment_plans SET price_row_id = 'pr-up-one', price_list_name = 'Up', bt_price_minor = 160000, standard_price_minor = 160000, saving_minor = 0 WHERE submission_id = ? AND payment_option = 'full'").bind(id),
    database.prepare(`INSERT INTO plan_pathway(submission_id, commitment, proven_spender, window1, window1_level, window1_why, window2_months, window2_level, window2_why, letter_version,
      one_window_minor, two_window_minor, created_at, updated_at) VALUES (?, 'undecided', 0, '2027-01', 'Semi pro', 'mens_minutes', 12, 'Low pro', 'full_season', 'full', 160000, 250000, ?, ?)`).bind(id, AT, AT),
    database.prepare("INSERT INTO letter_files(submission_id, object_key, values_hash, stored_at) VALUES (?, ?, 'h1', ?)").bind(id, `letters/${id}/FXP-FIRST.pdf`, AT),
    database.prepare("INSERT INTO scheduled_sends(key, sent_at, completed_at) VALUES (?, ?, ?)").bind(`activation:letter:${id}`, AT, AT),
  ]);
  await files.put(`letters/${id}/FXP-FIRST.pdf`, new TextEncoder().encode("%PDF-first"));
  const mails: Mail[] = [];
  const flow: FlowDeps = { database, files, mailer: async mail => { mails.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW };
  const answer = async (response: Response) => ({ status: response.status, body: await response.json() as Record<string, unknown> });
  const change = (who: Who, body: Record<string, unknown>) => quietly(async () => answer(await changePlan(post(`/api/approvals/${id}/plan-change`, body), flow, STAFF[who], id)));
  const decide = (who: Who, body: Record<string, unknown>) => quietly(async () => answer(await decidePlanChangeApproval(post(`/api/approvals/${id}/plan-change/approval`, body), flow, STAFF[who], id)));
  const act = (body: Record<string, unknown>, who: Who = "lore") => quietly(async () => answer(await planAction(post(`/api/approvals/${id}/plan`, body), flow, STAFF[who], id)));
  const task = (taskId: string, body: Record<string, unknown>, who: Who = "lore") => quietly(async () => answer(await paymentTaskAction(post(`/api/payment-tasks/${taskId}`, body), flow, STAFF[who], taskId)));
  const plan = () => database.prepare("SELECT * FROM payment_plans WHERE submission_id = ?").bind(id).first<Record<string, string | number | null>>();
  const versions = async () => (await database.prepare("SELECT version, letter_key, voided_at FROM plan_versions WHERE submission_id = ? ORDER BY version").bind(id).all<{ version: number; letter_key: string | null; voided_at: string | null }>()).results;
  const events = async (kind: string) => (await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = ? ORDER BY at, rowid").bind(id, kind).all<{ detail_json: string }>()).results.map(row => JSON.parse(row.detail_json) as Record<string, unknown>);
  const updated = () => mails.filter(mail => /updated Acceptance Letter/.test(mail.subject));
  const player = { id: `seed-pay-${state}`, role: "player", status: "active" };
  return { ...opened, id, flow, mails, change, decide, act, task, plan, versions, events, updated, player };
}

/* ---------- §5.2: plan changes ---------- */

test("full to split by the closer waits for the funds approver (old and new total); approving makes version 2, voids version 1 and sends email 27; the deadline stays", async () => {
  const w = await world();
  try {
    const before = (await w.plan())!;
    const asked = await w.change("kaz", { planVersion: 1, priceRowId: "pr-up-two", paymentOption: "split" });
    assert.equal(asked.status, 200, JSON.stringify(asked.body));
    assert.equal(asked.body.pending, true);
    const approval = asked.body.approval as { id: string; fromTotal: string; toTotal: string; requestedBy: string };
    assert.deepEqual([approval.fromTotal, approval.toTotal, approval.requestedBy], ["€1,600.00", "€2,600.00", "Kaz Closer"], "the approver sees the old and the new total");
    // Nothing changed yet: no version, no letter, no email 27.
    const waiting = (await w.plan())!;
    for (const key of ["package", "payment_option", "bt_price_minor", "split_first_minor", "offer_expires_on", "offer_deadline_at", "reference"] as const) assert.equal(waiting[key], before[key], key);
    assert.equal((await w.versions()).length, 0);
    assert.equal(w.updated().length, 0, "no new letter goes out until the approval");
    const notices = (await w.database.prepare("SELECT account_id, title, body FROM notifications WHERE kind = 'plan_change_approval'").all<{ account_id: string; title: string; body: string }>()).results;
    assert.deepEqual(notices.map(row => row.account_id), ["jaden"], "the funds approver only");
    assert.match(notices[0].body, /€1,600\.00 now, €2,600\.00 after/);
    assert.equal((await w.events("plan_change_approval_requested")).length, 1);
    // One open approval at a time; a funds reviewer who is not the approver cannot decide it.
    const again = await w.change("kaz", { planVersion: 1, priceRowId: "pr-up-one", paymentOption: "split" });
    assert.equal(again.status, 409); assert.equal(again.body.error, PLAN_CHANGE_APPROVAL_OPEN);
    assert.equal((await w.decide("lore", { approvalId: approval.id, decision: "approve" })).status, 403);
    assert.equal((await w.decide("kaz", { approvalId: approval.id, decision: "approve" })).status, 403);

    const approved = await w.decide("jaden", { approvalId: approval.id, decision: "approve" });
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    assert.equal(approved.body.version, 2); assert.equal(approved.body.letterStored, true); assert.equal(approved.body.approval, null);
    const after = (await w.plan())!;
    assert.deepEqual([after.package, after.payment_option, after.bt_price_minor, after.split_first_minor, after.split_second_minor], ["two_window", "split", 260000, 160000, 100000]);
    for (const key of ["offer_expires_on", "offer_deadline_at", "reference"] as const) assert.equal(after[key], before[key], `${key} stays`);
    assert.equal(w.updated().length, 2, "email 27 to the player and the payer, once approved");
    // Voided letter: version 1 voided, version 2 current, and the evidence log says so.
    const rows = await w.versions();
    assert.deepEqual(rows.map(row => [row.version, !!row.voided_at]), [[1, true], [2, false]]);
    const views = await planVersions(w.database, w.id);
    assert.deepEqual(views.map(view => [view.version, view.current, view.voided]), [[2, true, false], [1, false, true]]);
    assert.deepEqual((await w.events("letter_voided")).map(event => event.summary), ["Letter version 1 voided. Version 2 is the current letter."]);
    const changed = await w.events("plan_changed");
    assert.equal(changed[0].by, "approver"); assert.equal(changed[0].requestedBy, "closer-kaz");
    assert.equal((await w.database.prepare("SELECT status, decided_by FROM plan_change_approvals WHERE id = ?").bind(approval.id).first<{ status: string; decided_by: string }>())?.status, "approved");
    assert.equal(await openPlanChangeApproval(w.database, w.id), null);
    // A second click changes nothing.
    const twice = await w.decide("jaden", { approvalId: approval.id, decision: "approve" });
    assert.equal(twice.status, 409); assert.equal(twice.body.error, PLAN_CHANGE_APPROVAL_GONE);
    assert.equal((await w.versions()).length, 2);

    // The card: Current and Voided in the version list.
    const card = renderToStaticMarkup(createElement(PlanChangeCard, { id: w.id, book: [], start: emptySetup(), versions: views, letterRef: null }));
    assert.match(card, /Version 2<\/strong>.*Current/s); assert.match(card, /Version 1<\/strong>.*Voided/s);
  } finally { await w.proxy.dispose(); }
});

test("full to split declined: the plan stays, the closer is told the reason, no letter goes; the funds approver's own full to split applies at once", async () => {
  const w = await world();
  try {
    const before = (await w.plan())!;
    const asked = await w.change("kaz", { priceRowId: "pr-up-one", paymentOption: "split" });
    const approval = asked.body.approval as { id: string };
    assert.equal((await w.decide("jaden", { approvalId: approval.id, decision: "decline" })).status, 400, "a decline needs a reason");
    const declined = await w.decide("jaden", { approvalId: approval.id, decision: "decline", reason: "Pay in full as agreed." });
    assert.equal(declined.status, 200, JSON.stringify(declined.body));
    const kept = (await w.plan())!;
    for (const key of ["package", "payment_option", "bt_price_minor", "split_first_minor"] as const) assert.equal(kept[key], before[key], key);
    assert.equal((await w.versions()).length, 0); assert.equal(w.updated().length, 0);
    const notice = await w.database.prepare("SELECT account_id, body FROM notifications WHERE kind = 'plan_change_declined'").first<{ account_id: string; body: string }>();
    assert.equal(notice?.account_id, "closer-kaz"); assert.match(notice?.body ?? "", /Pay in full as agreed\./);

    // Jaden is the funds approver: their own change applies now (a new version, no approval row).
    const own = await w.change("jaden", { priceRowId: "pr-up-one", paymentOption: "split" });
    assert.equal(own.status, 200, JSON.stringify(own.body)); assert.equal(own.body.pending, undefined); assert.equal(own.body.version, 2);
    assert.equal((await w.plan())?.payment_option, "split");
  } finally { await w.proxy.dispose(); }
});

test("an approval is replaced when the plan changed or a proof came in first; the deadline is the same after every change (change, approval, adjust)", async () => {
  const w = await world();
  try {
    const deadline = async () => { const row = (await w.plan())!; return [row.offer_expires_on, row.offer_deadline_at, row.offer_zone]; };
    const start = await deadline();
    const asked = await w.change("kaz", { priceRowId: "pr-up-two", paymentOption: "split" });
    const first = asked.body.approval as { id: string };
    // Another change saved meanwhile (Two Window in full): the open approval is replaced, so approving it is refused.
    assert.equal((await w.change("kaz", { priceRowId: "pr-up-two", paymentOption: "full" })).status, 200);
    assert.deepEqual(await deadline(), start);
    const stale = await w.decide("jaden", { approvalId: first.id, decision: "approve" });
    assert.equal(stale.status, 409); assert.equal(stale.body.error, PLAN_CHANGE_APPROVAL_GONE);
    assert.equal((await w.database.prepare("SELECT status FROM plan_change_approvals WHERE id = ?").bind(first.id).first<{ status: string }>())?.status, "replaced");

    // A new ask, then a proof comes in: approving is refused (no portal change after a payment or a proof).
    const second = (await w.change("kaz", { priceRowId: "pr-up-two", paymentOption: "split" })).body.approval as { id: string };
    await w.database.prepare("INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, created_at) VALUES ('pp-1', ?, 1, '2026-11-18T01:00:00Z', '2026-11-18T01:00:00Z')").bind(w.id).run();
    const closed = await w.decide("jaden", { approvalId: second.id, decision: "approve" });
    assert.equal(closed.status, 409); assert.equal(closed.body.error, PLAN_CHANGE_CLOSED);
    assert.equal((await w.plan())?.payment_option, "full");
    await w.database.prepare("UPDATE plan_payments SET rejected_at = '2026-11-18T01:30:00Z' WHERE id = 'pp-1'").run();

    // The approver adjusts the amount due: a new version, version 2 voided, the deadline still the same.
    const adjusted = await quietly(async () => adjustAmountDue(post(`/api/approvals/${w.id}/adjust-due`, { amount: "2490", reason: "Bank fee" }), w.flow, STAFF.jaden, w.id));
    assert.equal(adjusted.status, 200, await adjusted.clone().text());
    assert.deepEqual((await w.versions()).map(row => [row.version, !!row.voided_at]), [[1, true], [2, true], [3, false]]);
    assert.deepEqual(await deadline(), start, "the offer deadline never moves on a plan change");
  } finally { await w.proxy.dispose(); }
});

test("changes the portal does not offer: after a payment or a proof (Two to One Window, full to split) the server refuses any change and the card is not shown", async () => {
  for (const state of ["proof_uploaded", "funds_received", "funds_received_split"] as const) {
    const w = await world(state);
    try {
      for (const body of [{ priceRowId: "pr-up-one", paymentOption: "full" }, { priceRowId: "pr-up-two", paymentOption: "split" }]) {
        const refused = await w.change("jaden", body);
        assert.equal(refused.status, 409, `${state} ${JSON.stringify(body)}`); assert.equal(refused.body.error, PLAN_CHANGE_CLOSED);
      }
      assert.equal((await w.database.prepare("SELECT COUNT(*) AS n FROM plan_change_approvals").first<{ n: number }>())?.n, 0);
    } finally { await w.proxy.dispose(); }
  }
});

/* ---------- §5.2: split to full after the first payment ---------- */

test("split to full after the first payment: 'Pay your balance now' with the remaining amount, the same reference and bank details; no new letter", async () => {
  const w = await world("funds_received_split");
  try {
    const screen = (await quietly(() => paymentScreen(w.flow, w.player)))!;
    const plan = (await w.plan())!;
    assert.equal(screen.second?.balance, screen.second?.amount, "the rest of a plain split is its second payment");
    const html = renderToStaticMarkup(createElement(PaymentScreenView, { screen, embedded: true }));
    assert.ok(html.includes(PAY_BALANCE_TITLE));
    assert.ok(html.includes(`${screen.second!.balance} pays the rest of your plan`));
    assert.ok(html.includes(String(plan.reference)), "the same reference");
    assert.match(html, /Quote the same reference as your first payment/);
    assert.equal(w.mails.length, 0, "no new letter");
    // Once a proof of the balance waits, the offer to pay it now is gone (the screen says it is being verified).
    await w.database.prepare("INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, created_at) VALUES ('pp-2', ?, 2, '2026-11-18T01:00:00Z', '2026-11-18T01:00:00Z')").bind(w.id).run();
    const sent = (await quietly(() => paymentScreen(w.flow, w.player)))!;
    assert.equal(sent.second?.balance, null);
  } finally { await w.proxy.dispose(); }
});

/* ---------- §5.1: Balance due and §5.3: the verifying card ---------- */

test("'Balance due €X' replaces 'Amount still due'; the verifying card has the exact §5.3 copy", async () => {
  assert.equal(balanceDueTitle("€120.00"), "Balance due €120.00");
  assert.equal(VERIFYING_LINE, "Our team verifies your payment within 1 working day of it landing in our account. International transfers can take a few days to arrive. If you haven't had an update within 3 working days, email onboarding@futxperform.com.");
  const w = await world("proof_uploaded");
  try {
    const screen = (await quietly(() => paymentScreen(w.flow, w.player)))!;
    const verifying = renderToStaticMarkup(createElement(PaymentScreenView, { screen, embedded: true }));
    assert.ok(verifying.includes("Our team verifies your payment within 1 working day of it landing in our account."));
    assert.ok(verifying.includes("onboarding@futxperform.com"));
    assert.doesNotMatch(verifying, /Your steps are open while we check it with the bank/);
    // A short first payment whose balance a funds reviewer requested: the alert reads "Balance due €X" with the same reference.
    const short = renderToStaticMarkup(createElement(PaymentScreenView, { screen: { ...screen, amountStillDue: "€300.00" }, embedded: true }));
    assert.ok(short.includes("Balance due €300.00")); assert.doesNotMatch(short, /Amount still due/);
    assert.match(short, /Transfer it with the same reference/);
  } finally { await w.proxy.dispose(); }
});

/* ---------- §5.1: the Revolut convert task ---------- */

test("Revolut: a USD payment opens one convert task (counted on the dashboard); EUR opens none; entering the EUR amount records no second payment", async () => {
  const w = await world("proof_uploaded");
  try {
    const waiting = await w.database.prepare("SELECT id FROM plan_payments WHERE submission_id = ? AND seq = 1 AND recorded_at IS NULL").bind(w.id).first<{ id: string }>();
    assert.ok(waiting, "the seeded proof waits");
    const usd = { action: "record_payment", seq: 1, method: "bank_transfer", amount: "1600.00", currency: "USD", receivedAmount: "1728.00", receivedOn: "2026-11-18", receivedIn: "revolut" };
    const recorded = await w.act(usd);
    assert.equal(recorded.status, 200, JSON.stringify(recorded.body));
    assert.equal((await w.database.prepare("SELECT received_in FROM plan_payments WHERE id = ?").bind(waiting!.id).first<{ received_in: string }>())?.received_in, "revolut");
    const open = (await listPaymentTasks(w.database, "open")).filter(task => task.kind === "convert");
    assert.equal(open.length, 1);
    assert.deepEqual([open[0].submissionId, open[0].seq, open[0].received, open[0].eurRecorded, open[0].depositId], [w.id, 1, "$1,728.00", "€1,600.00", null]);
    assert.match(open[0].todo, /landed in Revolut/);
    const card = renderToStaticMarkup(createElement(PaymentTaskList, { tasks: [open[0]], approver: false, onAnswer: () => undefined }));
    assert.ok(card.includes(REVOLUT_CONVERT_HELP)); assert.doesNotMatch(card, /converted it in Airwallex/, "QA of PR #387: Revolut help, not Airwallex");
    assert.equal(await openTaskCount(w.database), 1, "it counts on the dashboard");
    // The same save again (a double click): stale, no second task.
    const twice = await w.act(usd);
    assert.notEqual(twice.status, 200);
    assert.equal((await listPaymentTasks(w.database, "open")).filter(task => task.kind === "convert").length, 1);

    // Entering the EUR amount closes the task and records no second payment.
    const payments = async () => (await w.database.prepare("SELECT COUNT(*) AS n, SUM(amount_minor) AS total FROM plan_payments WHERE submission_id = ? AND recorded_at IS NOT NULL").bind(w.id).first<{ n: number; total: number }>())!;
    const beforeConvert = await payments();
    const converted = await w.task(open[0].id, { action: "convert", eurAmount: "1597.50" });
    assert.equal(converted.status, 200, JSON.stringify(converted.body));
    assert.deepEqual(await payments(), beforeConvert, "no second payment");
    assert.equal(await openTaskCount(w.database), 0);
    const event = (await w.events("convert_entered"))[0];
    assert.equal(event.receivedIn, "revolut"); assert.equal(event.eur, "€1,597.50");
    assert.match(String(event.summary), /\$1,728\.00 converted in Revolut to €1,597\.50 \(€1,600\.00 counted at the locked rate, -€2\.50\)\. No second payment recorded\./);
  } finally { await w.proxy.dispose(); }

  const eur = await world("proof_uploaded");
  try {
    const recorded = await eur.act({ action: "record_payment", seq: 1, method: "bank_transfer", amount: "500.00", currency: "EUR", receivedOn: "2026-11-18", receivedIn: "revolut" });
    assert.equal(recorded.status, 200, JSON.stringify(recorded.body));
    assert.equal((await listPaymentTasks(eur.database, "open")).filter(task => task.kind === "convert").length, 0, "EUR in Revolut: no convert task");
    const airwallex = await eur.act({ action: "record_payment", seq: 1, method: "bank_transfer", amount: "100.00", currency: "USD", receivedAmount: "108.00", receivedOn: "2026-11-18", receivedIn: "airwallex" });
    assert.equal(airwallex.status, 200, JSON.stringify(airwallex.body));
    assert.equal((await listPaymentTasks(eur.database, "open")).filter(task => task.kind === "convert").length, 0, "Airwallex converts by itself: no task from a staff recording");
  } finally { await eur.proxy.dispose(); }
});
