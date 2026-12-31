import assert from "node:assert/strict";
import test from "node:test";
import type { Mail } from "../src/lib/approval-notice";
import { PROGRAM_PAUSED_MESSAGE, STAFF_PROGRAM_PAUSED_LINE } from "../src/lib/opportunities";
import { secondPaymentOverdueMail } from "../src/lib/payment-flow-mail";
import { MAIL_SAMPLES } from "../scripts/mail-samples";
import { listAdminFlags } from "../src/server/admin-flags";
import { matchOpportunity } from "../src/server/opportunity-matches";
import { adminPlayerRequests, requestLock } from "../src/server/opportunity-requests";
import { accountNotFullyPaid } from "../src/server/plan-paid";
import { planAction } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { paymentTaskAction } from "../src/server/payment-tasks";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";

/*
 * Issue #599 (R3.1 spec 4.8 and 8.2): the day after a payment's due date the team gets the flag and the player and the payer get "Your second payment is overdue" (requests are already
 * paused); 28 days late the program pauses fully and the team gets "Payment 28 days overdue: send written end notice"; nothing ends by itself; paying the balance lifts the pause and
 * resolves both flags. Seed: a split whose second payment of €1,250.00 was due on 13/11/2026. Local D1, a recording mailer and a clock that the test moves.
 */
const ORIGIN = "https://portal.test", STATE = "overdue" as const, SUB = seedSubmissionId(STATE), ACCOUNT = `seed-pay-${STATE}`, CONTACT = seedContactId(STATE);
const NOW = Date.parse("2026-11-18T02:00:00Z"), DUE = "2026-11-13", at = (day: string) => Date.parse(`${day}T10:00:00Z`);
const REVIEWER = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };

/** `sub` is the submission id: real ones are UUIDs (36 characters); the seed's short id hides anything that depends on its length (issue #633). */
async function world(sub: string = SUB) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)").run();
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(database, seedPlayerSql(STATE, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-25" }).replaceAll(SUB, sub));
  await database.prepare("UPDATE payment_plans SET playing_level = 'Semi Pro', profile_json = ? WHERE submission_id = ?").bind(JSON.stringify({ dateOfBirth: "2005-03-01", passports: "Brazil", positions: ["ST"] }), sub).run();
  await database.prepare("INSERT INTO payment_plan_extras(submission_id, profile_live_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at").bind(sub, "2026-11-10T00:00:00Z").run();
  await database.prepare(`INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, created_at, updated_at, division, positions_json, status)
    VALUES ('se','SE','Semi Pro','ST','trial','2026-12-20','any','2026-11-01T00:00:00Z','2026-11-01T00:00:00Z','Division 2',?,'open')`).bind(JSON.stringify(["ST"])).run();
  let clock = at("2026-11-13");
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock };
  const jobs = () => quietly(() => runPaymentJobs(flow));
  const lock = () => requestLock({ database, zone: "UTC", now: () => clock }, ACCOUNT);
  const overdueMails = () => sent.filter(mail => /second payment is overdue/.test(mail.subject));
  const flags = async (kind: string) => (await database.prepare("SELECT resolved_at, resolved_by FROM admin_flags WHERE kind = ? AND submission_id = ?").bind(kind, sub).all<{ resolved_at: string | null; resolved_by: string | null }>()).results;
  const events = async (kind: string) => (await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = ?").bind(sub, kind).all<{ detail_json: string }>()).results;
  const pay = (amount: string) => planAction(new Request(`${ORIGIN}/api/approvals/${sub}/plan`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" },
    body: JSON.stringify({ action: "record_payment", seq: 2, method: "bank_transfer", amount, receivedOn: "2026-11-13" }) }), flow, REVIEWER, sub);
  const act = (body: object) => planAction(new Request(`${ORIGIN}/api/approvals/${sub}/plan`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) }), flow, REVIEWER, sub);
  return { ...opened, database, sent, flow, jobs, lock, overdueMails, flags, events, pay, act, setDay: (day: string) => { clock = at(day); } };
}

test("spec 8.2 copy, word for word: player and payer, rows Amount, Reference, Was due", () => {
  const player = secondPaymentOverdueMail({ to: "ana@example.test", playerName: "Ana Silva", payer: false, amount: "€1,250.00", dueOn: DUE, reference: "FXP-TRGYT4", baseUrl: ORIGIN });
  assert.equal(player.subject, "Ana, your second payment is overdue");
  for (const line of ["Ana, your second payment is overdue.", "Your second payment of €1,250.00 was due on 13/11/2026. Opportunity requests are paused until it's paid. Pay by bank transfer with your reference and upload the proof in your portal.",
    "Amount: €1,250.00", "Reference: FXP-TRGYT4", "Was due: 13/11/2026", "Open your payment screen: https://portal.test/player/payment"]) assert.ok(player.text.includes(line), line);
  assert.ok(player.text.indexOf("Amount:") < player.text.indexOf("Reference:") && player.text.indexOf("Reference:") < player.text.indexOf("Was due:"));
  const payer = secondPaymentOverdueMail({ to: "payer@example.test", playerName: "Ana Silva", payer: true, amount: "€1,250.00", dueOn: DUE, reference: "FXP-TRGYT4", baseUrl: ORIGIN });
  assert.equal(payer.subject, "Ana's second payment is overdue");
  for (const line of ["Ana's second payment is overdue.", "Ana's second payment of €1,250.00 was due on 13/11/2026. Opportunity requests are paused until it's paid. Pay by bank transfer with the same reference as the first payment and upload the proof on the payment screen.",
    "Amount: €1,250.00", "Reference: FXP-TRGYT4", "Was due: 13/11/2026", "Open the payment screen: https://portal.test/player/payment"]) assert.ok(payer.text.includes(line), line);
  for (const file of ["8-2-second-payment-overdue.html", "8-2-second-payment-overdue-payer.html"]) assert.ok(MAIL_SAMPLES.some(sample => sample.file === file), file);
});

test("day after the due date: requests pause (not the program), email 8.2 goes to the player and the payer once, the team gets the flag once; a second and third run change nothing", async () => {
  const s = await world();
  try {
    s.setDay("2026-11-13");
    await s.jobs();
    assert.equal(s.overdueMails().length, 0, "the due day itself is not overdue");
    assert.deepEqual(await s.flags("second_payment_overdue"), []);
    assert.equal((await s.lock() as { reason?: string }).reason, "plan_not_paid", "not overdue on the due day: only the not-fully-paid lock");

    s.setDay("2026-11-14");
    const first = await s.jobs();
    assert.equal(first.overdue, 1);
    assert.deepEqual(s.overdueMails().map(mail => mail.to).sort(), ["pay-overdue@example.test", "payer@example.test"]);
    const player = s.overdueMails().find(mail => mail.to === "pay-overdue@example.test")!, payer = s.overdueMails().find(mail => mail.to === "payer@example.test")!;
    assert.ok(player.text.includes("Your second payment of €1,250.00 was due on 13/11/2026. Opportunity requests are paused until it's paid."), player.text);
    assert.ok(payer.text.includes("second payment of €1,250.00 was due on 13/11/2026. Opportunity requests are paused until it's paid. Pay by bank transfer with the same reference as the first payment"), payer.text);
    const flags = await s.flags("second_payment_overdue");
    assert.equal(flags.length, 1);
    assert.equal(flags[0]!.resolved_at, null);
    const lock = await s.lock();
    assert.ok(lock.locked && lock.reason === "payment_overdue" && lock.reasons.length === 1, "requests paused by the overdue payment, the program is not paused yet");
    assert.equal((await listAdminFlags(s.database)).open.filter(flag => flag.kind === "second_payment_overdue").length, 1, "the team sees it on the Flags page");

    // The cron runs every 15 minutes: nothing more is sent or raised, also with two runs at once.
    const mails = s.sent.length;
    s.setDay("2026-11-15");
    assert.equal((await s.jobs()).overdue, 0);
    await Promise.all([s.jobs(), s.jobs()]);
    assert.equal(s.overdueMails().length, 2);
    assert.equal(s.sent.length, mails);
    assert.equal((await s.flags("second_payment_overdue")).length, 1);
    assert.deepEqual(await s.flags("payment_28_days_overdue"), []);
  } finally { await s.proxy.dispose(); }
});

test("28 days late: the program pauses fully (requests locked, matching refused, shown to staff) and the team gets the end-notice flag once; nothing ends by itself", async () => {
  const s = await world();
  try {
    s.setDay("2026-12-10");
    await s.jobs();
    assert.deepEqual(await s.flags("payment_28_days_overdue"), [], "27 days late: not yet");
    assert.equal((await s.lock() as { reason?: string }).reason, "payment_overdue");

    s.setDay("2026-12-11");
    assert.equal((await s.jobs()).programPauses, 1);
    const flags = await s.flags("payment_28_days_overdue");
    assert.equal(flags.length, 1);
    assert.equal(flags[0]!.resolved_at, null);
    const open = (await listAdminFlags(s.database)).open.find(flag => flag.kind === "payment_28_days_overdue")!;
    assert.equal(open.title, "Payment 28 days overdue: send written end notice");
    const lock = await s.lock();
    assert.ok(lock.locked && lock.reason === "program_paused" && lock.message === PROGRAM_PAUSED_MESSAGE && lock.reasons.map(item => item.reason).join() === "program_paused,payment_overdue");
    const staff = await adminPlayerRequests(s.database, CONTACT, { zone: "UTC", now: () => at("2026-12-11") });
    assert.equal(staff?.locked, STAFF_PROGRAM_PAUSED_LINE);
    const match = await quietly(() => matchOpportunity({ ...s.flow, now: () => at("2026-12-11") }, { id: "lore" }, CONTACT, { opportunityId: "se" }));
    assert.deepEqual([match.ok, !match.ok && match.status], [false, 409], "matching refused");

    // Once: more runs, and two at once, raise nothing new, log one pause, and end nothing.
    s.setDay("2026-12-20");
    await s.jobs();
    await Promise.all([s.jobs(), s.jobs()]);
    assert.equal((await s.flags("payment_28_days_overdue")).length, 1);
    assert.equal((await s.flags("second_payment_overdue")).length, 1);
    assert.equal((await s.events("program_paused")).length, 1);
    assert.equal(s.overdueMails().length, 2, "the 28-day step sends no email");
    const plan = await s.database.prepare("SELECT s.status, p.split_declined_at FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.id = ?").bind(SUB).first<{ status: string; split_declined_at: string | null }>();
    assert.deepEqual(plan, { status: "funds_received", split_declined_at: null }, "nothing ended");
  } finally { await s.proxy.dispose(); }
});

test("paying the balance lifts the pause and resolves both flags; voiding that payment brings the flags and the pause back", async () => {
  const s = await world();
  try {
    s.setDay("2026-12-11");
    await s.jobs();
    assert.equal((await s.lock() as { reason?: string }).reason, "program_paused");

    assert.equal((await s.pay("600")).status, 200);
    assert.equal((await s.lock() as { reason?: string }).reason, "program_paused", "a part does not lift it");
    assert.deepEqual((await s.flags("payment_28_days_overdue")).map(flag => flag.resolved_at), [null]);

    assert.equal((await s.pay("650")).status, 200);
    assert.deepEqual(await s.lock(), { locked: false }, "paid in full: the pause and the lock are gone");
    for (const kind of ["second_payment_overdue", "payment_28_days_overdue"]) {
      const flags = await s.flags(kind);
      assert.equal(flags.length, 1, kind);
      assert.ok(flags[0]!.resolved_at && flags[0]!.resolved_by === "system", `${kind} resolved`);
    }
    assert.equal((await s.events("program_pause_lifted")).length, 1);
    assert.equal((await listAdminFlags(s.database)).open.length, 0);
    // The job finds nothing more to do.
    const mails = s.sent.length;
    assert.equal((await s.jobs()).programPauses, 0);
    assert.equal(s.sent.length, mails);
    assert.equal((await s.flags("payment_28_days_overdue")).length, 1);

    // A void of the payment that paid it: short again, so the flags and the pause return (and no second email).
    const part = await s.database.prepare("SELECT id FROM plan_payments WHERE submission_id = ? AND seq = 2 AND recorded_at IS NOT NULL ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(SUB).first<{ id: string }>();
    const voided = await planAction(new Request(`${ORIGIN}/api/approvals/${SUB}/plan`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" },
      body: JSON.stringify({ action: "void_payment", paymentId: part!.id, reason: "Wrong player" }) }), s.flow, REVIEWER, SUB);
    assert.equal(voided.status, 200);
    assert.equal((await s.lock() as { reason?: string }).reason, "program_paused");
    assert.deepEqual((await s.flags("payment_28_days_overdue")).map(flag => flag.resolved_at), [null]);
    assert.deepEqual((await s.flags("second_payment_overdue")).map(flag => flag.resolved_at), [null]);
    await s.jobs();
    assert.equal(s.overdueMails().length, 2, "no second email");
  } finally { await s.proxy.dispose(); }
});

test("voiding the last payment before its due date puts the plan back in not fully paid (the stamp stays, the amount decides)", async () => {
  const s = await world();
  try {
    s.setDay("2026-11-10");
    assert.equal((await s.lock() as { reason?: string }).reason, "plan_not_paid");
    assert.equal((await s.pay("1250")).status, 200);
    const stamp = () => s.database.prepare("SELECT club_outreach_started_at AS at FROM payment_plan_extras WHERE submission_id = ?").bind(SUB).first<{ at: string | null }>();
    assert.ok((await stamp())?.at, "paying the last payment stamps the plan fully paid");
    assert.deepEqual(await s.lock(), { locked: false });
    assert.equal(await accountNotFullyPaid(s.database, ACCOUNT), false);

    const part = await s.database.prepare("SELECT id FROM plan_payments WHERE submission_id = ? AND seq = 2 AND recorded_at IS NOT NULL").bind(SUB).first<{ id: string }>();
    assert.equal((await s.act({ action: "void_payment", paymentId: part!.id, reason: "Wrong player" })).status, 200);
    assert.ok((await stamp())?.at, "the void does not clear the stamp");
    assert.equal(await accountNotFullyPaid(s.database, ACCOUNT), true, "short again: not fully paid, so no requests, matching, Sent to club or the club lines of the emails");
    assert.equal((await s.lock() as { reason?: string }).reason, "plan_not_paid");
  } finally { await s.proxy.dispose(); }
});

test("a proof waiting for the team to record stops email 8.2 but not the flag, the pause or the lock", async () => {
  const s = await world();
  try {
    await s.database.prepare("INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, created_at) VALUES ('wait', ?, 2, '2026-11-14T08:00:00Z', '2026-11-14T08:00:00Z')").bind(SUB).run();
    s.setDay("2026-11-14");
    assert.equal((await s.jobs()).overdue, 1);
    assert.equal(s.overdueMails().length, 0, "no email while a proof waits");
    assert.equal((await s.flags("second_payment_overdue")).length, 1, "the team still gets the flag");
    assert.equal((await s.lock() as { reason?: string }).reason, "payment_overdue");
    await s.jobs();
    assert.equal(s.overdueMails().length, 0);
    // The proof is rejected: the next run sends 8.2 (player and payer, once); more runs, also at the same time, do not resend.
    await s.database.prepare("UPDATE plan_payments SET rejected_at = '2026-11-15T08:00:00Z' WHERE id = 'wait'").run();
    s.setDay("2026-11-15");
    await s.jobs();
    const first = s.overdueMails().length;
    assert.ok(first >= 1, "sent once the proof is gone");
    await s.jobs();
    await Promise.all([s.jobs(), s.jobs()]);
    assert.equal(s.overdueMails().length, first, "no resend");
    assert.equal((await s.flags("second_payment_overdue")).length, 1);
  } finally { await s.proxy.dispose(); }
});

test("a plan the old job flagged at 4 days before this release gets the team's flag (no email), once", async () => {
  const s = await world();
  try {
    await s.database.prepare("UPDATE payment_plans SET overdue_flag_at = '2026-11-17T09:00:00Z' WHERE submission_id = ?").bind(SUB).run();
    s.setDay("2026-11-18");
    await s.jobs();
    assert.equal((await s.flags("second_payment_overdue")).length, 1);
    assert.equal((await listAdminFlags(s.database)).open.filter(flag => flag.kind === "second_payment_overdue").length, 1, "on the Flags page");
    assert.equal(s.overdueMails().length, 0, "the player was told by the old job");
    await s.jobs();
    await Promise.all([s.jobs(), s.jobs()]);
    assert.equal((await s.flags("second_payment_overdue")).length, 1);
    assert.equal((await s.events("flag_raised")).length, 1);
    // Paying resolves it like any other.
    assert.equal((await s.pay("1250")).status, 200);
    assert.ok((await s.flags("second_payment_overdue"))[0]!.resolved_at);
  } finally { await s.proxy.dispose(); }
});

test("two Custom instalments with the same due date each get their own flag and email 8.2", async () => {
  const s = await world();
  try {
    const first = (await s.database.prepare("SELECT split_first_minor AS n FROM payment_plans WHERE submission_id = ?").bind(SUB).first<{ n: number }>())!.n;
    const schedule = [{ amountMinor: first, dueOn: "2026-10-01" }, { amountMinor: 80000, dueOn: DUE }, { amountMinor: 90000, dueOn: DUE }];
    await s.database.prepare("UPDATE payment_plans SET schedule_json = ?, next_seq = 2, next_due_minor = 80000, split_due_date = ? WHERE submission_id = ?").bind(JSON.stringify(schedule), DUE, SUB).run();
    s.setDay("2026-11-14");
    assert.equal((await s.jobs()).overdue, 1);
    assert.equal(s.overdueMails().length, 2);
    assert.equal((await s.flags("second_payment_overdue")).length, 1);

    assert.equal((await s.pay("800")).status, 200, "instalment 2 recorded in full: instalment 3 is now payable, due the same day");
    assert.equal((await s.flags("second_payment_overdue")).filter(flag => flag.resolved_at).length, 1);
    assert.equal((await s.jobs()).overdue, 1);
    assert.equal(s.overdueMails().length, 4, "instalment 3 gets its own email to the player and the payer");
    assert.ok(s.overdueMails().slice(2).every(mail => mail.text.includes("€900.00")), "for what is due");
    const flags = await s.flags("second_payment_overdue");
    assert.deepEqual(flags.map(flag => !!flag.resolved_at).sort(), [false, true]);
    await s.jobs();
    assert.equal(s.overdueMails().length, 4);
  } finally { await s.proxy.dispose(); }
});

test("a due date change resolves the late-payment flags of the old date", async () => {
  const s = await world();
  try {
    s.setDay("2026-12-11");
    await s.jobs();
    assert.equal((await s.flags("second_payment_overdue")).length, 1);
    assert.equal((await s.flags("payment_28_days_overdue")).length, 1);
    await s.database.prepare("INSERT INTO due_date_requests(id, submission_id, seq, requested_on, current_on, reason, requested_at, requested_by) VALUES ('dd', ?, 2, '2027-01-10', ?, 'Salary', '2026-12-11T08:00:00Z', ?)").bind(SUB, DUE, ACCOUNT).run();
    assert.equal((await s.act({ action: "approve_due_date", requestId: "dd" })).status, 200);
    for (const kind of ["second_payment_overdue", "payment_28_days_overdue"]) {
      const flags = await s.flags(kind);
      assert.ok(flags.length === 1 && flags[0]!.resolved_at && flags[0]!.resolved_by === "system", `${kind} resolved`);
    }
    assert.equal((await listAdminFlags(s.database)).open.length, 0);
    assert.equal((await s.lock() as { reason?: string }).reason, "plan_not_paid");
  } finally { await s.proxy.dispose(); }
});

test("issue #633: a short second payment (email 28) is finished by the rest or by the approver's override, with a real (UUID) submission id: paid in full, email 30, flags resolved, pause lifted", async () => {
  const uuid = "3f2c9d1e-7a54-4b8e-9c21-5d6e8f0a1b34";
  for (const route of ["top-up", "override"] as const) {
    const s = await world(uuid);
    try {
      s.setDay("2026-12-11");
      await s.jobs();
      assert.equal((await s.lock() as { reason?: string }).reason, "program_paused");
      const short = await s.pay("1000");
      assert.equal(short.status, 200, `${route}: ${await short.clone().text()}`);
      assert.ok(s.sent.some(mail => /small balance/.test(mail.subject)), "email 28 went");
      assert.equal((await s.flags("short_payment_over_tolerance")).length, 1);
      if (route === "top-up") {
        const rest = await s.pay("250");
        assert.equal(rest.status, 200, `${route}: ${await rest.clone().text()}`);
      } else {
        await s.database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer,is_funds_approver) VALUES ('jaden','Jaden','jaden@example.test','admin','active',1,1,1)").run();
        const task = await s.database.prepare("SELECT id FROM payment_tasks WHERE submission_id = ? AND kind = 'short_payment' AND status = 'open'").bind(uuid).first<{ id: string }>();
        assert.ok(task, "an open short payment task");
        const override = await paymentTaskAction(new Request(`${ORIGIN}/api/payment-tasks/${task!.id}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" },
          body: JSON.stringify({ action: "override", reason: "Agreed with the family" }) }), s.flow, { ...REVIEWER, id: "jaden" }, task!.id);
        assert.equal(override.status, 200, `${route}: ${await override.clone().text()}`);
      }
      assert.deepEqual(await s.lock(), { locked: false }, `${route}: the pause is lifted`);
      for (const kind of ["second_payment_overdue", "payment_28_days_overdue", "short_payment_over_tolerance"]) {
        const flags = await s.flags(kind);
        assert.ok(flags.length === 1 && flags[0]!.resolved_at, `${route}: ${kind} resolved`);
      }
      assert.equal((await s.events("program_pause_lifted")).length, 1);
      const open = await s.database.prepare("SELECT COUNT(*) AS n FROM payment_tasks WHERE submission_id = ? AND status = 'open'").bind(uuid).first<{ n: number }>();
      assert.equal(open!.n, 0, "the short payment task is closed");
      assert.ok(s.sent.some(mail => /paid in full|fully paid/i.test(mail.subject + mail.text)), "email 30 went");
    } finally { await s.proxy.dispose(); }
  }
});

test("issue #633: with a real (UUID) submission id a void brings the flags back and a due date change resolves them", async () => {
  const uuid = "9b1d4c7a-2e68-4f35-a0b9-6c3d7e8f1a02", s = await world(uuid);
  try {
    s.setDay("2026-12-11");
    await s.jobs();
    assert.equal((await s.pay("1250")).status, 200);
    assert.ok((await s.flags("second_payment_overdue")).every(flag => flag.resolved_at));
    const part = await s.database.prepare("SELECT id FROM plan_payments WHERE submission_id = ? AND seq = 2 AND recorded_at IS NOT NULL").bind(uuid).first<{ id: string }>();
    assert.equal((await s.act({ action: "void_payment", paymentId: part!.id, reason: "Wrong player" })).status, 200);
    for (const kind of ["second_payment_overdue", "payment_28_days_overdue"]) assert.deepEqual((await s.flags(kind)).map(flag => flag.resolved_at), [null], `${kind} is open again`);
    await s.database.prepare("INSERT INTO due_date_requests(id, submission_id, seq, requested_on, current_on, reason, requested_at, requested_by) VALUES ('dd', ?, 2, '2027-01-10', ?, 'Salary', '2026-12-11T08:00:00Z', ?)").bind(uuid, DUE, ACCOUNT).run();
    assert.equal((await s.act({ action: "approve_due_date", requestId: "dd" })).status, 200);
    for (const kind of ["second_payment_overdue", "payment_28_days_overdue"]) assert.ok((await s.flags(kind)).every(flag => flag.resolved_at), `${kind} resolved by the new date`);
  } finally { await s.proxy.dispose(); }
});

test("issue #633: no server query matches a flag's once key with LIKE (D1 refuses a pattern over 50 bytes, and the key starts with a UUID)", async () => {
  const { readdirSync, readFileSync } = await import("node:fs"), dir = new URL("../src/server/", import.meta.url);
  const offenders = readdirSync(dir).filter(name => name.endsWith(".ts") && /once_key\s+LIKE/i.test(readFileSync(new URL(name, dir), "utf8")));
  assert.deepEqual(offenders, []);
});
