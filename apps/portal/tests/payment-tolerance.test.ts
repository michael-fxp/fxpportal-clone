import assert from "node:assert/strict";
import test from "node:test";
import { ACTIONS, can } from "../src/lib/permissions";
import { euro } from "../src/lib/payment-plan";
import { toleranceAccepts, toleranceMinor } from "../src/lib/payment-tolerance";
import { buildNav } from "../src/lib/nav";
import { canWithSettings } from "../src/server/permissions";
import { LAST_APPROVER, isFundsApprover, loadPlan, paymentScreen, paymentSettingsRoute, planAction, planReview, readPaymentSettings, readTolerance, secondPayment, setFundsApprover, setFundsReviewer } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { listPaymentTasks, openTaskCount, paymentTaskAction } from "../src/server/payment-tasks";
import { shortPaymentNotices } from "../src/server/event-mails";
import { payableSeq } from "../src/server/airwallex-deposits";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { adjustAmountDue } from "../src/server/plan-change";
import { bootstrapFundsApproverSql, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";

/*
 * Issue #344, PR A (PRD "Airwallex payment automation and the €15 tolerance", section 8 and "How we know it worked" 3 to 5): one test per rule, against a local D1 and R2 with a
 * recording mailer and a fixed clock. No network, no real mail, no Airwallex.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z");
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
const request = (path: string, body: unknown, method = "POST") => new Request(`${ORIGIN}${path}`, { method, headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
const euros = (minor: number) => (minor / 100).toFixed(2);
const sub = seedSubmissionId;
/** Jaden: funds reviewer and funds approver. Lore: funds reviewer only. Max: an admin with neither. */
const STAFF = {
  jaden: { id: "jaden", role: "admin", status: "active", mustChangePassword: false },
  lore: { id: "lore", role: "admin", status: "active", mustChangePassword: false },
  max: { id: "max", role: "admin", status: "active", mustChangePassword: false },
};
type Who = keyof typeof STAFF;

async function world(states: readonly SeedState[]) {
  const opened = await openPortalDb(), { database, files } = opened, sent: Mail[] = [];
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer,is_funds_approver) VALUES ('jaden','Jaden','jaden@example.test','admin','active',1,1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('max','Max','max@example.test','admin','active',1)"),
  ]);
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const state of states) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-25" }));
  const flow: FlowDeps = { database, files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW };
  const act = async (state: SeedState, body: unknown, who: Who = "lore") => {
    const response = await quietly(() => planAction(request(`/api/approvals/${sub(state)}/plan`, body), flow, STAFF[who], sub(state)));
    return { status: response.status, body: await response.json() as Record<string, unknown> };
  };
  const task = async (id: string, body: unknown, who: Who = "lore") => {
    const response = await quietly(() => paymentTaskAction(request(`/api/payment-tasks/${id}`, body), flow, STAFF[who], id));
    return { status: response.status, body: await response.json() as Record<string, unknown> };
  };
  const settings = async (body: unknown, who: Who) => {
    const response = await quietly(() => paymentSettingsRoute(request("/api/settings/payment", body, "PUT"), flow, STAFF[who]));
    return { status: response.status, body: await response.json() as Record<string, unknown> };
  };
  const plan = (state: SeedState) => database.prepare("SELECT * FROM payment_plans WHERE submission_id = ?").bind(sub(state)).first<Record<string, string | number | null>>();
  const status = async (state: SeedState) => (await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(sub(state)).first<{ status: string }>())?.status;
  const events = async (state: SeedState, kind: string) => (await database.prepare("SELECT detail_json, actor_user_id FROM plan_events WHERE submission_id = ? AND kind = ? ORDER BY at, rowid").bind(sub(state), kind)
    .all<{ detail_json: string; actor_user_id: string | null }>()).results.map(row => ({ ...JSON.parse(row.detail_json) as Record<string, unknown>, actor: row.actor_user_id }));
  const tasks = async (state: SeedState) => (await database.prepare("SELECT * FROM payment_tasks WHERE submission_id = ? ORDER BY created_at, rowid").bind(sub(state))
    .all<{ id: string; kind: string; seq: number; status: string; outcome: string | null; reason: string | null; eur_minor: number; due_minor: number; done_by: string | null }>()).results;
  const due = async (state: SeedState) => Number((await plan(state))!.bt_price_minor);
  return { ...opened, sent, flow, act, task, settings, plan, status, events, tasks, due };
}
type World = Awaited<ReturnType<typeof world>>;
const record = (w: World, state: SeedState, amountMinor: number, seq = 1) => w.act(state, { action: "record_payment", seq, method: "bank_transfer", amount: euros(amountMinor), receivedOn: "2026-11-18" });
const smallBalance = (w: World) => w.sent.filter(mail => /small balance/.test(mail.subject));

/* ---------- Settings and the funds approver ---------- */

test("the tolerance is 1% of the amount due, capped at €15 (1500), by default; Settings › Payment shows the cap and auto convert (off)", async () => {
  const w = await world([]);
  try {
    const rule = await readTolerance(w.database);
    assert.deepEqual([rule.short_payment_tolerance_percent, rule.short_payment_tolerance_cap_minor], [1, 1500]);
    const settings = await readPaymentSettings(w.database);
    assert.equal(settings.tolerance.short_payment_tolerance_cap_minor, 1500);
    assert.equal(settings.autoConvert, false);
  } finally { await w.proxy.dispose(); }
});

test("funds.approve is its own permission: only an admin with the approver setting; checked through can() and canWithSettings (approver needs the reviewer flag too)", async () => {
  assert.ok(ACTIONS.includes("funds.approve"));
  assert.equal(can({ role: "admin", fundsReviewer: true }, "funds.approve"), false);
  assert.equal(can({ role: "admin", fundsReviewer: true, fundsApprover: true }, "funds.approve"), true);
  assert.equal(can({ role: "staff", hubs: ["administration"], fundsApprover: true }, "funds.approve"), false);
  const w = await world([]);
  try {
    assert.equal(await canWithSettings(w.database, STAFF.jaden, "funds.approve"), true);
    assert.equal(await canWithSettings(w.database, STAFF.lore, "funds.approve"), false);
    await w.database.prepare("UPDATE account SET is_funds_approver = 1 WHERE id = 'max'").run();
    assert.equal(await isFundsApprover(w.database, "max"), false, "the approver flag without the funds reviewer flag counts for nothing");
  } finally { await w.proxy.dispose(); }
});

test("only the funds approver changes the tolerance and auto convert (403 for a funds reviewer); both are stored and audited; a reviewer still saves the other settings", async () => {
  const w = await world([]);
  try {
    assert.equal((await w.settings({ tolerance: "10.00" }, "lore")).status, 403);
    assert.equal((await w.settings({ autoConvert: true }, "lore")).status, 403);
    assert.equal((await w.settings({ revolutTag: "@fxp" }, "lore")).status, 200, "a funds reviewer still saves the rest");
    assert.equal((await w.settings({ tolerance: "101.00" }, "jaden")).status, 400);
    assert.equal((await w.settings({ tolerance: "abc" }, "jaden")).status, 400);
    const saved = await w.settings({ tolerance: "10.00", autoConvert: true }, "jaden");
    assert.equal(saved.status, 200);
    const settings = saved.body.settings as { tolerance: { short_payment_tolerance_cap_minor: number }; autoConvert: boolean };
    assert.equal(settings.tolerance.short_payment_tolerance_cap_minor, 1000); assert.equal(settings.autoConvert, true);
    assert.equal((await w.database.prepare("SELECT value FROM portal_settings WHERE key = 'fx_tolerance_minor'").first<{ value: string }>())?.value, "1000");
    assert.equal((await w.database.prepare("SELECT value FROM portal_settings WHERE key = 'airwallex_auto_convert'").first<{ value: string }>())?.value, "on");
    assert.ok(await w.database.prepare("SELECT 1 FROM audit_events WHERE actor_user_id = 'jaden' AND action = 'settings.payment_tolerance_changed'").first(), "logged");
  } finally { await w.proxy.dispose(); }
});

test("the funds approver grants or removes the approver flag of another funds reviewer only; a reviewer cannot; nobody changes their own; the bootstrap sets the first one only", async () => {
  const w = await world([]);
  try {
    const put = async (who: Who, id: string, enabled: boolean) => (await quietly(() => setFundsApprover(request(`/api/users/${id}/funds-approver`, { enabled }, "PUT"), w.database, STAFF[who], id))).status;
    assert.equal(await put("lore", "lore", true), 403, "a funds reviewer cannot make themselves approver");
    assert.equal(await put("lore", "max", true), 403);
    assert.equal(await put("jaden", "jaden", false), 409, "not their own, and Jaden is the last approver (QA F2)");
    assert.equal(await put("jaden", "max", true), 409, "max is not a funds reviewer");
    assert.equal(await put("jaden", "lore", true), 200);
    assert.equal(await isFundsApprover(w.database, "lore"), true);
    assert.equal(await put("jaden", "lore", false), 200);
    assert.equal(await isFundsApprover(w.database, "lore"), false);
    // The bootstrap works only while no approver exists.
    await w.database.prepare(bootstrapFundsApproverSql("lore@example.test")).run();
    assert.equal(await isFundsApprover(w.database, "lore"), false, "Jaden is already the approver");
    await w.database.prepare("UPDATE account SET is_funds_approver = 0 WHERE id = 'jaden'").run();
    await w.database.prepare(bootstrapFundsApproverSql("lore@example.test")).run();
    assert.equal(await isFundsApprover(w.database, "lore"), true);
  } finally { await w.proxy.dispose(); }
});

test("QA F2: removing the funds reviewer flag from a funds approver needs funds.approve (403 for a reviewer who is not one), and the last approver can never be removed", async () => {
  const w = await world([]);
  try {
    const reviewer = async (who: Who, id: string, enabled: boolean) => {
      const response = await quietly(() => setFundsReviewer(request(`/api/users/${id}/funds-reviewer`, { enabled }, "PUT"), w.database, STAFF[who], id));
      return { status: response.status, body: await response.json() as Record<string, unknown> };
    };
    const approver = async (who: Who, id: string, enabled: boolean) => {
      const response = await quietly(() => setFundsApprover(request(`/api/users/${id}/funds-approver`, { enabled }, "PUT"), w.database, STAFF[who], id));
      return { status: response.status, body: await response.json() as Record<string, unknown> };
    };
    const approvers = async () => (await w.database.prepare("SELECT COUNT(*) AS n FROM account WHERE role = 'admin' AND status = 'active' AND is_funds_reviewer = 1 AND is_funds_approver = 1").first<{ n: number }>())?.n;
    // A funds reviewer who is not the approver cannot take the reviewer flag (and so the approver) away from Jaden.
    const refused = await reviewer("lore", "jaden", false);
    assert.equal(refused.status, 403, JSON.stringify(refused.body));
    assert.equal(await isFundsApprover(w.database, "jaden"), true);
    // The last approver removing themselves, through either flag: refused with a clear message.
    for (const attempt of [await reviewer("jaden", "jaden", false), await approver("jaden", "jaden", false)]) {
      assert.equal(attempt.status, 409); assert.equal(attempt.body.error, LAST_APPROVER);
    }
    assert.equal(await approvers(), 1);
    // A reviewer may still change the reviewer flag of someone who is not an approver.
    assert.equal((await reviewer("lore", "max", true)).status, 200);
    assert.equal((await reviewer("lore", "max", false)).status, 200);
    // An approver removes another approver while one remains: allowed, by either flag.
    assert.equal((await approver("jaden", "lore", true)).status, 200);
    assert.equal(await approvers(), 2);
    assert.equal((await reviewer("jaden", "lore", false)).status, 200, "the approver removes the other approver's reviewer flag");
    assert.equal(await isFundsApprover(w.database, "lore"), false);
    assert.equal(await isFundsApprover(w.database, "jaden"), true);
    await w.database.prepare("UPDATE account SET is_funds_reviewer = 1, is_funds_approver = 1 WHERE id = 'lore'").run();
    assert.equal((await approver("lore", "jaden", false)).status, 200, "Lore removes Jaden's approver flag; Lore remains");
    assert.equal(await approvers(), 1);
    assert.equal((await reviewer("lore", "lore", false)).body.error, LAST_APPROVER, "Lore is now the last one");
    assert.equal(await approvers(), 1);
  } finally { await w.proxy.dispose(); }
});

/* ---------- Within the tolerance (rule: within €15 either way is paid in full, logged as FX variance) ---------- */

test("a first payment €10 short is accepted as paid in full: \"Accept as paid in full\", Funds received works, FX variance logged with the amount, no task and no email", async () => {
  const w = await world(["proof_uploaded"]);
  try {
    const due = await w.due("proof_uploaded");
    assert.equal((await record(w, "proof_uploaded", due - 1000)).status, 200);
    const review = (await planReview(w.database, sub("proof_uploaded"), { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))!;
    assert.equal(review.canFundsReceived, true);
    assert.equal(review.acceptAsPaid, true, "the button reads Accept as paid in full");
    assert.deepEqual(await w.tasks("proof_uploaded"), []);
    const funds = await w.act("proof_uploaded", { action: "funds_received" });
    assert.equal(funds.status, 200, JSON.stringify(funds.body));
    assert.equal(await w.status("proof_uploaded"), "funds_received");
    const [variance] = await w.events("proof_uploaded", "fx_variance");
    assert.equal(variance?.variance, "-€10.00"); assert.equal(variance?.varianceMinor, -1000); assert.equal(variance?.seq, 1);
    assert.equal(smallBalance(w).length, 0);
  } finally { await w.proxy.dispose(); }
});

test("a first payment €10 over is accepted too, logged as FX variance (+€10.00), no task", async () => {
  const w = await world(["proof_uploaded"]);
  try {
    const due = await w.due("proof_uploaded");
    assert.equal((await record(w, "proof_uploaded", due + 1000)).status, 200);
    assert.equal((await planReview(w.database, sub("proof_uploaded"), { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))!.acceptAsPaid, true);
    assert.equal((await w.act("proof_uploaded", { action: "funds_received" })).status, 200);
    assert.equal((await w.events("proof_uploaded", "fx_variance"))[0]?.variance, "+€10.00");
    assert.deepEqual(await w.tasks("proof_uploaded"), []);
  } finally { await w.proxy.dispose(); }
});

test("an exact payment logs no FX variance and keeps the plain Funds received button", async () => {
  const w = await world(["proof_uploaded"]);
  try {
    assert.equal((await record(w, "proof_uploaded", await w.due("proof_uploaded"))).status, 200);
    assert.equal((await planReview(w.database, sub("proof_uploaded"), { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))!.acceptAsPaid, false);
    assert.equal((await w.act("proof_uploaded", { action: "funds_received" })).status, 200);
    assert.deepEqual(await w.events("proof_uploaded", "fx_variance"), []);
  } finally { await w.proxy.dispose(); }
});

test("a later instalment €10 short is paid in full at once (the instalment advance uses the tolerance): fully paid, outreach starts, email 30, FX variance logged, reminders stop", async () => {
  const w = await world(["funds_received_split"]);
  try {
    const before = (await w.plan("funds_received_split"))!, second = Number(before.next_due_minor ?? before.split_second_minor);
    const recorded = await record(w, "funds_received_split", second - 1000, 2);
    assert.equal(recorded.status, 200);
    assert.equal(recorded.body.accepted, true);
    const after = (await w.plan("funds_received_split"))!;
    assert.equal(after.next_due_allowance_minor, 1000, "the shortfall is the allowance");
    assert.equal((await w.events("funds_received_split", "fx_variance"))[0]?.variance, "-€10.00");
    assert.equal((await w.events("funds_received_split", "club_outreach_started")).length, 1, "the plan is fully paid");
    assert.equal(w.sent.filter(mail => /fully paid/.test(mail.subject)).length, 1);
    const plan = (await loadPlan(w.database, sub("funds_received_split")))!;
    const review = (await planReview(w.database, sub("funds_received_split"), { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))!;
    assert.equal(review.second?.recorded, true, "the second payment shows as recorded in full");
    assert.equal(plan.next_due_allowance_minor, 1000);
    assert.equal((await record(w, "funds_received_split", 1000, 2)).status, 409, "already recorded in full");
  } finally { await w.proxy.dispose(); }
});

test("issue #594: the tolerance is 1% of the amount due capped at €15.00 or the equivalent in the payment currency: €2,500.00 allows €15.00, €1,000.00 allows €10.00, €500.00 allows €5.00", () => {
  const rule = { short_payment_tolerance_percent: 1, short_payment_tolerance_cap_minor: 1500 };
  assert.equal(toleranceMinor(250000, "EUR", rule), 1500);
  assert.equal(toleranceMinor(100000, "EUR", rule), 1000);
  assert.equal(toleranceMinor(50000, "EUR", rule), 500);
  // Another currency: the amount due is the one on the payment screen (here USD at 1.088 per EUR) and the €15.00 cap is converted with the same quote.
  const quote = (eurMinor: number, currency: string) => currency === "USD" ? Math.round(eurMinor * 1.088) : undefined;
  assert.equal(toleranceMinor(272000, "USD", rule, quote), 1632, "$2,720.00 (about €2,500.00) allows $16.32 (€15.00)");
  assert.equal(toleranceMinor(54400, "USD", rule, quote), 544, "$544.00 (about €500.00) allows $5.44: the percent is the lower one");
  assert.throws(() => toleranceMinor(272000, "USD", rule), /quote/, "no quote, no tolerance in another currency");
  assert.equal(toleranceMinor(250000, "EUR", { ...rule, short_payment_tolerance_cap_minor: 10000 }), 2500, "a cap raised in Settings still leaves 1%");
  assert.equal(toleranceAccepts(248600, 250000, rule), true, "€2,486.00 is €14.00 short");
  assert.equal(toleranceAccepts(248000, 250000, rule), false, "€2,480.00 is €20.00 short");
  assert.equal(toleranceAccepts(0, 0, rule), false, "€0 is never accepted");
  assert.equal(toleranceAccepts(1, 5000, { short_payment_tolerance_percent: 100, short_payment_tolerance_cap_minor: 10000 }), true, "the percent is the funds approver's setting");
});

test("QA F3 (issue #594): a €50 instalment allows 50 cents, whatever the cap is set to; €0.01 is refused, €49.50 in total is accepted", async () => {
  const w = await world(["funds_received_split"]);
  try {
    assert.equal((await w.settings({ tolerance: "100.00" }, "jaden")).status, 200);
    await w.database.prepare("UPDATE payment_plans SET bt_price_minor = split_first_minor + 5000, split_second_minor = 5000, next_due_minor = CASE WHEN next_due_minor IS NULL THEN NULL ELSE 5000 END WHERE submission_id = ?")
      .bind(sub("funds_received_split")).run();
    const tiny = await record(w, "funds_received_split", 1, 2);
    assert.equal(tiny.status, 200, JSON.stringify(tiny.body));
    assert.equal(tiny.body.accepted, false, "€0.01 on a €50 instalment is not paid in full");
    assert.equal((await w.tasks("funds_received_split")).find(row => row.kind === "short_payment")?.status, "open");
    assert.equal((await w.events("funds_received_split", "club_outreach_started")).length, 0);
    const topUp = await record(w, "funds_received_split", 4949, 2);
    assert.equal(topUp.body.accepted, true, "€49.50 in total is within the 50 cents");
    assert.equal((await w.events("funds_received_split", "fx_variance"))[0]?.variance, "-€0.50");
    assert.equal((await w.tasks("funds_received_split")).find(row => row.kind === "short_payment")?.outcome, "paid");
  } finally { await w.proxy.dispose(); }
});

/* ---------- Short by more than the tolerance ---------- */

test("a first payment €20 short (over the tolerance) makes a task and sends email 28 to the player and the payer at once, raises the flag with due, received and balance; Funds received stays blocked; the player sees the balance", async () => {
  const w = await world(["proof_uploaded"]);
  try {
    const due = await w.due("proof_uploaded");
    const recorded = await record(w, "proof_uploaded", due - 2000);
    assert.equal(recorded.body.task, "short_payment");
    const [task] = await w.tasks("proof_uploaded");
    assert.equal(task?.kind, "short_payment"); assert.equal(task?.status, "open"); assert.equal(task?.eur_minor, due - 2000); assert.equal(task?.due_minor, due);
    const plan = (await loadPlan(w.database, sub("proof_uploaded")))!;
    assert.deepEqual(smallBalance(w).map(mail => mail.to).sort(), [plan.payer_email, plan.player_email].sort(), "the player and the payer, with no staff click");
    for (const mail of smallBalance(w)) { assert.match(mail.text, /€20\.00/); assert.ok(mail.text.includes(String(plan.reference)), "the same reference"); assert.match(mail.text, /\(often called OUR\)/); }
    const flag = await w.database.prepare("SELECT kind, details_json, resolved_at FROM admin_flags WHERE submission_id = ?").bind(sub("proof_uploaded")).all<{ kind: string; details_json: string; resolved_at: string | null }>();
    assert.deepEqual(flag.results.map(row => [row.kind, JSON.parse(row.details_json), row.resolved_at]), [["short_payment_over_tolerance", { due_minor: due, received_minor: due - 2000, balance_minor: 2000 }, null]]);
    assert.equal((await w.events("proof_uploaded", "payment_task_opened")).length, 1, "logged");
    assert.equal((await w.act("proof_uploaded", { action: "funds_received" })).status, 409);
    assert.equal((await planReview(w.database, sub("proof_uploaded"), { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))!.canFundsReceived, false);
    const player = { id: "seed-pay-proof_uploaded", role: "player", status: "active" };
    assert.equal((await paymentScreen(w.flow, player))!.amountStillDue, "€20.00", "the balance shows on the player's screen");
    // The notice is once per shortfall: a second pass sends and raises nothing.
    const sentBefore = w.sent.length;
    await shortPaymentNotices(w.flow, plan, { seq: 1, dueMinor: due, eurMinor: due - 2000, currency: "EUR" });
    assert.equal(w.sent.length, sentBefore);
    assert.equal((await w.database.prepare("SELECT COUNT(*) AS n FROM admin_flags").first<{ n: number }>())?.n, 1);
  } finally { await w.proxy.dispose(); }
});

test("a top-up that brings a short payment within the tolerance closes its task as paid", async () => {
  const w = await world(["proof_uploaded"]);
  try {
    const due = await w.due("proof_uploaded");
    await record(w, "proof_uploaded", due - 3000);
    assert.equal((await w.tasks("proof_uploaded"))[0]?.status, "open");
    assert.equal((await record(w, "proof_uploaded", 2000)).status, 200);
    const [task] = await w.tasks("proof_uploaded");
    assert.equal(task?.status, "done"); assert.equal(task?.outcome, "paid");
  } finally { await w.proxy.dispose(); }
});

test("Override needs the funds approver and a reason: a funds reviewer gets 403, the approver accepts the short first payment as paid in full (Funds received), logged with the reason", async () => {
  const w = await world(["proof_uploaded"]);
  try {
    const due = await w.due("proof_uploaded");
    await record(w, "proof_uploaded", due - 5000);
    const [task] = await w.tasks("proof_uploaded");
    assert.equal((await w.task(task!.id, { action: "override", reason: "Bank fee" }, "lore")).status, 403, "a funds reviewer who is not the approver cannot override");
    assert.equal((await w.task(task!.id, { action: "override", reason: "Bank fee" }, "max")).status, 403, "not a funds reviewer at all");
    assert.equal((await w.task(task!.id, { action: "override", reason: "  " }, "jaden")).status, 400, "a reason is required");
    const done = await w.task(task!.id, { action: "override", reason: "Bank fee on a USD transfer" }, "jaden");
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(await w.status("proof_uploaded"), "funds_received");
    const [closed] = await w.tasks("proof_uploaded");
    assert.equal(closed?.status, "done"); assert.equal(closed?.outcome, "overridden"); assert.equal(closed?.reason, "Bank fee on a USD transfer"); assert.equal(closed?.done_by, "jaden");
    const [overridden] = await w.events("proof_uploaded", "payment_overridden");
    assert.equal(overridden?.reason, "Bank fee on a USD transfer"); assert.equal(overridden?.short, "€50.00"); assert.equal(overridden?.actor, "jaden");
    assert.equal((await w.events("proof_uploaded", "funds_received"))[0]?.override, true);
  } finally { await w.proxy.dispose(); }
});

test("Override on a later instalment short by more than the tolerance: the instalment closes as paid, the plan is fully paid (email 30)", async () => {
  const w = await world(["funds_received_split"]);
  try {
    const before = (await w.plan("funds_received_split"))!, second = Number(before.next_due_minor ?? before.split_second_minor);
    await record(w, "funds_received_split", second - 4000, 2);
    const [task] = await w.tasks("funds_received_split");
    assert.equal(task?.kind, "short_payment"); assert.equal(task?.seq, 2);
    assert.equal(w.sent.filter(mail => /fully paid/.test(mail.subject)).length, 0);
    assert.equal((await w.task(task!.id, { action: "override", reason: "Agreed discount" }, "jaden")).status, 200);
    assert.equal((await w.plan("funds_received_split"))!.next_due_allowance_minor, 4000);
    assert.equal((await w.events("funds_received_split", "club_outreach_started")).length, 1);
    assert.equal(w.sent.filter(mail => /fully paid/.test(mail.subject)).length, 1);
  } finally { await w.proxy.dispose(); }
});

/* ---------- Over by more than the tolerance ---------- */

test("a payment €20 over: paid in full, and a task for the funds approver to record refund or keep as credit (reason required, recorded only)", async () => {
  const w = await world(["proof_uploaded"]);
  try {
    const due = await w.due("proof_uploaded");
    const recorded = await record(w, "proof_uploaded", due + 2000);
    assert.equal(recorded.body.task, "over_payment");
    assert.equal((await w.act("proof_uploaded", { action: "funds_received" })).status, 200, "paid in full");
    assert.equal((await planReview(w.database, sub("proof_uploaded"), { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))!.acceptAsPaid, false, "over the tolerance: the plain button");
    const [task] = await w.tasks("proof_uploaded");
    assert.equal(task?.kind, "over_payment");
    assert.equal((await w.task(task!.id, { action: "refund", reason: "Asked" }, "lore")).status, 403);
    assert.equal((await w.task(task!.id, { action: "credit", reason: "" }, "jaden")).status, 400);
    const payments = await w.database.prepare("SELECT COUNT(*) AS n, SUM(amount_minor) AS total FROM plan_payments WHERE submission_id = ?").bind(sub("proof_uploaded")).first<{ n: number; total: number }>();
    assert.equal((await w.task(task!.id, { action: "refund", reason: "Player asked for the €20 back" }, "jaden")).status, 200);
    const [closed] = await w.tasks("proof_uploaded");
    assert.equal(closed?.outcome, "refund"); assert.equal(closed?.reason, "Player asked for the €20 back");
    const [decision] = await w.events("proof_uploaded", "overpayment_decision");
    assert.equal(decision?.decision, "refund"); assert.equal(decision?.over, "€20.00");
    assert.deepEqual(await w.database.prepare("SELECT COUNT(*) AS n, SUM(amount_minor) AS total FROM plan_payments WHERE submission_id = ?").bind(sub("proof_uploaded")).first<{ n: number; total: number }>(), payments, "no money moves");
    assert.equal((await w.task(task!.id, { action: "credit", reason: "again" }, "jaden")).status, 409, "done once");
  } finally { await w.proxy.dispose(); }
});

/* ---------- The tolerance setting decides ---------- */

test("a changed tolerance applies to the next check: at €5, €10 short is a task", async () => {
  const w = await world(["proof_uploaded"]);
  try {
    assert.equal((await w.settings({ tolerance: "5.00" }, "jaden")).status, 200);
    await record(w, "proof_uploaded", (await w.due("proof_uploaded")) - 1000);
    assert.equal((await w.tasks("proof_uploaded"))[0]?.kind, "short_payment");
    assert.equal((await w.act("proof_uploaded", { action: "funds_received" })).status, 409);
  } finally { await w.proxy.dispose(); }
});

/* ---------- Convert tasks ---------- */

test("a convert task: entering the EUR amount records the deposit (source airwallex, its deposit id) and runs the tolerance check; within it the player is paid in full with no proof", async () => {
  const w = await world(["awaiting_payment", "terms"]);
  try {
    const due = await w.due("awaiting_payment"), at = new Date(NOW).toISOString();
    await w.database.prepare("INSERT INTO payment_tasks(id, kind, submission_id, seq, deposit_id, currency, amount_minor, due_minor, created_at) VALUES ('task-conv', 'convert', ?, 1, 'dep-1', 'USD', 272000, ?, ?)").bind(sub("awaiting_payment"), due, at).run();
    await w.database.prepare("INSERT INTO payment_tasks(id, kind, submission_id, seq, deposit_id, currency, amount_minor, due_minor, created_at) VALUES ('task-conv-2', 'convert', ?, 1, 'dep-2', 'USD', 200000, ?, ?)").bind(sub("terms"), due, at).run();
    assert.equal(await openTaskCount(w.database), 2, "the Dashboard count");
    const listed = await listPaymentTasks(w.database, "open");
    assert.match(listed[0]!.received ?? "", /2,720\.00/);
    assert.match(listed[0]!.todo, /Convert it in Airwallex, then enter the EUR amount/);
    assert.equal((await w.task("task-conv", { action: "convert", eurAmount: euros(due - 600) })).status, 200);
    assert.equal(await w.status("awaiting_payment"), "funds_received", "within the tolerance: Funds received at once");
    const payment = await w.database.prepare("SELECT source, deposit_id, currency, received_minor, amount_minor FROM plan_payments WHERE submission_id = ?").bind(sub("awaiting_payment")).first<Record<string, unknown>>();
    assert.deepEqual(payment, { source: "airwallex", deposit_id: "dep-1", currency: "USD", received_minor: 272000, amount_minor: due - 600 });
    assert.equal((await w.events("awaiting_payment", "fx_variance"))[0]?.variance, "-€6.00");
    assert.equal((await w.task("task-conv", { action: "convert", eurAmount: "10.00" })).status, 409, "done once");
    // More than the tolerance short: a short payment task follows, and the player is not paid yet.
    assert.equal((await w.task("task-conv-2", { action: "convert", eurAmount: euros(due - 9000) })).status, 200);
    assert.equal(await w.status("terms"), "proof_uploaded");
    assert.equal((await w.tasks("terms")).find(row => row.kind === "short_payment")?.status, "open");
    assert.equal(await openTaskCount(w.database), 1);
  } finally { await w.proxy.dispose(); }
});

/* ---------- Hand recording sources ---------- */

test("a payment recorded by hand has source staff and no deposit id", async () => {
  const w = await world(["proof_uploaded"]);
  try {
    await record(w, "proof_uploaded", await w.due("proof_uploaded"));
    assert.deepEqual(await w.database.prepare("SELECT source, deposit_id FROM plan_payments WHERE submission_id = ? AND recorded_at IS NOT NULL").bind(sub("proof_uploaded")).first(), { source: "staff", deposit_id: null });
  } finally { await w.proxy.dispose(); }
});

/* ---------- Adjust amount due ---------- */

test("Adjust amount due: the funds approver only, by up to the tolerance, with a reason; a new plan version and letter; bigger changes are refused", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    const id = sub("awaiting_payment"), due = await w.due("awaiting_payment");
    const adjust = async (who: Who, body: unknown) => {
      const response = await quietly(() => adjustAmountDue(request(`/api/approvals/${id}/adjust-due`, body), w.flow, STAFF[who], id));
      return { status: response.status, body: await response.json() as Record<string, unknown> };
    };
    assert.equal((await adjust("lore", { amount: euros(due - 1000), reason: "FX" })).status, 403, "a funds reviewer who is not the approver");
    assert.equal((await adjust("jaden", { amount: euros(due - 1000), reason: "" })).status, 400, "a reason is required");
    assert.equal((await adjust("jaden", { amount: euros(due - 1501), reason: "FX" })).status, 400, "more than the tolerance: Change plan with a custom amount");
    assert.equal((await adjust("jaden", { amount: euros(due), reason: "FX" })).status, 400, "no change");
    const saved = await adjust("jaden", { amount: euros(due - 1000), reason: "Rounding for a GBP transfer" });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.version, 2);
    assert.equal(Number((await w.plan("awaiting_payment"))!.bt_price_minor), due - 1000);
    assert.equal((await w.database.prepare("SELECT COUNT(*) AS n FROM plan_versions WHERE submission_id = ?").bind(id).first<{ n: number }>())?.n, 2);
    const [event] = await w.events("awaiting_payment", "amount_due_adjusted");
    assert.equal(event?.change, "-€10.00"); assert.equal(event?.reason, "Rounding for a GBP transfer"); assert.equal(event?.actor, "jaden");
    const player = { id: "seed-pay-awaiting_payment", role: "player", status: "active" };
    assert.equal((await paymentScreen(w.flow, player))!.price, euro(due - 1000), "the payment screen follows");
  } finally { await w.proxy.dispose(); }
});

test("QA F1: Adjust amount due is limited in total against the agreed amount: seven −€15 adjustments in a row, only the first passes; one letter version and one email 27", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    const id = sub("awaiting_payment"), agreed = await w.due("awaiting_payment"), at = new Date(NOW).toISOString();
    // The original letter went (email 27 follows only then).
    await w.database.prepare("INSERT INTO scheduled_sends(key, sent_at, completed_at) VALUES (?, ?, ?)").bind(`activation:letter:${id}`, at, at).run();
    const adjust = async (amountMinor: number) => {
      const response = await quietly(() => adjustAmountDue(request(`/api/approvals/${id}/adjust-due`, { amount: euros(amountMinor), reason: "FX rounding" }), w.flow, STAFF.jaden, id));
      return { status: response.status, body: await response.json() as Record<string, unknown> };
    };
    const results = [];
    for (let step = 1; step <= 7; step++) results.push(await adjust((await w.due("awaiting_payment")) - 1500));
    assert.equal(results[0]!.status, 200, JSON.stringify(results[0]!.body));
    assert.equal(results[0]!.body.letterStored, true);
    for (const refused of results.slice(1)) {
      assert.equal(refused.status, 400);
      assert.match(String(refused.body.error), /agreed .*Change plan/);
    }
    assert.equal(await w.due("awaiting_payment"), agreed - 1500, "€15 below the agreed amount, no further");
    assert.equal((await w.database.prepare("SELECT COUNT(*) AS n FROM plan_versions WHERE submission_id = ? AND version > 1").bind(id).first<{ n: number }>())?.n, 1, "one new letter version");
    assert.equal((await w.events("awaiting_payment", "amount_due_adjusted")).length, 1);
    const letters = w.sent.filter(mail => mail.attachments?.some(file => /Acceptance-Letter-.*-V\d+\.pdf$/.test(file.filename)));
    assert.deepEqual([...new Set(letters.flatMap(mail => mail.attachments!.map(file => file.filename)))], ["FUTXPERFORM-Acceptance-Letter-Pay-awaiting-payment-V2.pdf"], "email 27 for version 2 only");
    const player = (await loadPlan(w.database, id))!.player_email;
    assert.equal(letters.filter(mail => mail.to === player).length, 1, "one email 27 to the player");
    // Back towards the agreed amount is still inside the limit; a no-op is refused.
    assert.equal((await adjust(agreed - 1000)).status, 200, "−€10 from the agreed amount");
    assert.equal((await adjust(agreed - 1000)).status, 400, "no change");
    assert.equal((await adjust(agreed + 1500)).status, 200, "+€15 from the agreed amount");
    assert.equal((await adjust(agreed + 1501)).status, 400);
  } finally { await w.proxy.dispose(); }
});

/* ---------- Payment tasks page and Dashboard ---------- */

test("Payment tasks shows in the sidebar for funds reviewers only, with the open count", () => {
  const items = (user: Parameters<typeof buildNav>[0]) => buildNav(user, { paymentTasks: 3 }).flatMap(group => group.items);
  const reviewer = items({ role: "admin", hubs: [], fundsReviewer: true }).find(item => item.label === "Payment tasks");
  assert.equal(reviewer?.href, "/payment-tasks"); assert.equal(reviewer?.badge, 3);
  assert.equal(items({ role: "admin", hubs: [] }).some(item => item.label === "Payment tasks"), false);
  assert.equal(items({ role: "closer", hubs: ["closers"], fundsReviewer: true }).some(item => item.label === "Payment tasks"), false);
});

/* ---------- Issue #594 (R3.1 spec 4.3): written off, email 28 and the flag ---------- */

const writtenOff = (w: World, state: SeedState) => w.database.prepare("SELECT seq, written_off_minor, written_off_currency FROM plan_payments WHERE submission_id = ? AND recorded_at IS NOT NULL ORDER BY seq, created_at").bind(sub(state))
  .all<{ seq: number; written_off_minor: number | null; written_off_currency: string | null }>().then(result => result.results);
const flags = (w: World) => w.database.prepare("SELECT kind, details_json FROM admin_flags ORDER BY created_at, rowid").all<{ kind: string; details_json: string }>().then(result => result.results.map(row => [row.kind, JSON.parse(row.details_json) as Record<string, number>] as const));

test("tolerance test: €2,486.00 received on €2,500.00 is marked paid with €14.00 written off on the payment, the normal payment received email goes, and there is no email 28 and no flag", async () => {
  const w = await world(["proof_uploaded"]);
  try {
    assert.equal(await w.due("proof_uploaded"), 250000);
    assert.equal((await record(w, "proof_uploaded", 248600)).status, 200);
    assert.deepEqual(await writtenOff(w, "proof_uploaded"), [{ seq: 1, written_off_minor: 1400, written_off_currency: "EUR" }]);
    const review = (await planReview(w.database, sub("proof_uploaded"), { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))!;
    assert.equal(review.payments.find(payment => payment.writtenOff)?.writtenOff, "€14.00", "staff see it on the payment, to book it in Zoho");
    assert.equal(review.acceptAsPaid, true);
    assert.equal((await w.act("proof_uploaded", { action: "funds_received" })).status, 200);
    assert.equal(await w.status("proof_uploaded"), "funds_received", "marked paid");
    assert.ok(w.sent.some(mail => mail.subject.includes("You're in") || /you're in/i.test(mail.text)), "the normal payment received email (You're in)");
    assert.equal(smallBalance(w).length, 0, "no email 28");
    assert.deepEqual(await flags(w), [], "no flag");
    assert.deepEqual(await w.tasks("proof_uploaded"), []);
  } finally { await w.proxy.dispose(); }
});

test("tolerance test: €2,480.00 received on €2,500.00 sends email 28 to the player and the payer and raises the flag with due, received and balance; nothing is written off", async () => {
  const w = await world(["proof_uploaded"]);
  try {
    assert.equal((await record(w, "proof_uploaded", 248000)).body.task, "short_payment");
    const plan = (await loadPlan(w.database, sub("proof_uploaded")))!;
    assert.deepEqual(smallBalance(w).map(mail => mail.to).sort(), [plan.payer_email, plan.player_email].sort());
    const toPlayer = smallBalance(w).find(mail => mail.to === plan.player_email)!, toPayer = smallBalance(w).find(mail => mail.to === plan.payer_email)!;
    assert.match(toPlayer.text, /it came to €2,480\.00/); assert.match(toPlayer.text, /Send the remaining €20\.00 with the same reference/);
    assert.match(toPayer.text, /but after currency conversion or bank fees it came to €2,480\.00\. Send the remaining €20\.00 with the same reference/);
    for (const mail of [toPlayer, toPayer]) assert.match(mail.text, /To avoid another shortfall, send it in the currency shown on your payment screen and choose the option where you pay the transfer fees \(often called OUR\)\./);
    assert.deepEqual(await flags(w), [["short_payment_over_tolerance", { due_minor: 250000, received_minor: 248000, balance_minor: 2000 }]]);
    assert.deepEqual(await writtenOff(w, "proof_uploaded"), [{ seq: 1, written_off_minor: null, written_off_currency: null }]);
    // A top-up of €6.00 leaves €14.00 short: within the tolerance now, so it is written off and the task closes as paid.
    assert.equal((await record(w, "proof_uploaded", 600)).status, 200);
    assert.deepEqual((await writtenOff(w, "proof_uploaded")).map(row => row.written_off_minor), [null, 1400], "on the payment that completed it");
    assert.equal((await w.tasks("proof_uploaded"))[0]?.outcome, "paid");
    assert.equal(smallBalance(w).length, 2, "no second email 28");
  } finally { await w.proxy.dispose(); }
});

test("a payment in another currency follows the same rule on its euro value: USD that came to €2,486.00 is paid with €14.00 written off; USD that came to €2,480.00 sends email 28 saying so", async () => {
  const within = await world(["proof_uploaded"]);
  try {
    const recorded = await within.act("proof_uploaded", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "2486.00", currency: "USD", receivedAmount: "2705.00", receivedOn: "2026-11-18" });
    assert.equal(recorded.status, 200, JSON.stringify(recorded.body));
    assert.deepEqual(await writtenOff(within, "proof_uploaded"), [{ seq: 1, written_off_minor: 1400, written_off_currency: "EUR" }]);
    assert.equal(smallBalance(within).length, 0);
  } finally { await within.proxy.dispose(); }
  const over = await world(["proof_uploaded"]);
  try {
    assert.equal((await over.act("proof_uploaded", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "2480.00", currency: "USD", receivedAmount: "2698.00", receivedOn: "2026-11-18" })).body.task, "short_payment");
    const plan = (await loadPlan(over.database, sub("proof_uploaded")))!;
    assert.match(smallBalance(over).find(mail => mail.to === plan.player_email)!.text, /after currency conversion it came to €2,480\.00/);
    assert.equal((await flags(over)).length, 1);
  } finally { await over.proxy.dispose(); }
});

test("split second payment and custom plan instalments use the payment's own amount: 1% of €750.00 is €7.50, so €7.00 short is paid with €7.00 written off and €10.00 short sends email 28 (later instalment)", async () => {
  const w = await world(["funds_received_split"]);
  try {
    // A custom plan: €1,000.00, then two instalments of €750.00. The second is payable now.
    const schedule = [{ amountMinor: 100000, dueOn: "2026-11-20" }, { amountMinor: 75000, dueOn: "2026-12-20" }, { amountMinor: 75000, dueOn: "2027-01-20" }];
    await w.database.prepare("UPDATE payment_plans SET split_custom = 1, schedule_json = ?, next_seq = 2, next_due_minor = 75000, bt_price_minor = 250000 WHERE submission_id = ?").bind(JSON.stringify(schedule), sub("funds_received_split")).run();
    assert.equal((await record(w, "funds_received_split", 74300, 2)).body.accepted, true);
    assert.deepEqual((await writtenOff(w, "funds_received_split")).filter(row => row.seq === 2), [{ seq: 2, written_off_minor: 700, written_off_currency: "EUR" }]);
    assert.equal(smallBalance(w).length, 0);
    assert.equal((await w.plan("funds_received_split"))!.next_seq, 3, "the next instalment is payable");
    assert.equal((await record(w, "funds_received_split", 74000, 3)).body.task, "short_payment");
    assert.equal(smallBalance(w).length > 0 && smallBalance(w).every(mail => /€10\.00/.test(mail.text) && !/confirm your place|confirm the place/.test(mail.text)), true, "a later instalment: the place is confirmed already");
    assert.deepEqual(await flags(w), [["short_payment_over_tolerance", { due_minor: 75000, received_minor: 74000, balance_minor: 1000 }]]);
  } finally { await w.proxy.dispose(); }
});

/* ---------- Issue #594 (spec 4.3): the amount due is the amount in the currency on the payment screen ---------- */

/** Locks GBP at 0.85 per EUR on the seeded plan: EUR 2,500.00 is quoted as GBP 2,125.00. */
const lockGbp = (w: World, state: SeedState) => w.database.prepare("UPDATE payment_plans SET fx_rates_json = ?, settlement_currency = 'GBP' WHERE submission_id = ?")
  .bind(JSON.stringify({ rates: { GBP: "1.1764705882" }, perEur: { GBP: "0.85" }, takenAt: "2026-11-17T10:00:00Z", source: "settings" }), sub(state)).run();
/** A payment as Airwallex or staff book it: `eur` is the euros that actually arrived, `gbp` what the family sent. */
const recordGbp = (w: World, state: SeedState, eur: string, gbp: string, seq = 1) =>
  w.act(state, { action: "record_payment", seq, method: "bank_transfer", amount: eur, currency: "GBP", receivedAmount: gbp, receivedOn: "2026-11-18" });
const flagRows = (w: World) => w.database.prepare("SELECT once_key, resolved_at, resolved_by FROM admin_flags WHERE kind = 'short_payment_over_tolerance' ORDER BY created_at, rowid").all<{ once_key: string; resolved_at: string | null; resolved_by: string | null }>().then(result => result.results);

test("issue #594: a family that sends GBP 2,125.00 (the quote of EUR 2,500.00) is paid in full when the market conversion came to EUR 2,475.00: no email 28, no flag, no task, Funds received works", async () => {
  const w = await world(["proof_uploaded"]);
  try {
    await lockGbp(w, "proof_uploaded");
    const recorded = await recordGbp(w, "proof_uploaded", "2475.00", "2125.00");
    assert.equal(recorded.status, 200, JSON.stringify(recorded.body));
    assert.equal(recorded.body.accepted, true); assert.equal(recorded.body.task, undefined);
    assert.equal(smallBalance(w).length, 0, "no email 28"); assert.deepEqual(await flags(w), [], "no flag"); assert.deepEqual(await w.tasks("proof_uploaded"), [], "no task");
    assert.deepEqual((await writtenOff(w, "proof_uploaded")).map(row => row.written_off_minor), [2500], "Zoho books euros: the euros that did not arrive are written off, though the family paid what was shown");
    const review = (await planReview(w.database, sub("proof_uploaded"), { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))!;
    assert.equal(review.canFundsReceived, true); assert.equal(review.amountStillDue, null);
    assert.equal((await w.act("proof_uploaded", { action: "funds_received" })).status, 200);
    assert.equal(await w.status("proof_uploaded"), "funds_received");
    assert.equal((await w.database.prepare("SELECT amount_minor FROM plan_payments WHERE submission_id = ?").bind(sub("proof_uploaded")).first<{ amount_minor: number }>())?.amount_minor, 247500, "the payment still books the euros that arrived");
  } finally { await w.proxy.dispose(); }
});

test("issue #594: GBP short of the quote by more than the tolerance (EUR 15.00) sends email 28 and raises the flag with the balance at the locked rate; a little less short is paid with the shortfall written off", async () => {
  const short = await world(["proof_uploaded"]);
  try {
    await lockGbp(short, "proof_uploaded");
    assert.equal((await recordGbp(short, "proof_uploaded", "2450.00", "2100.00")).body.task, "short_payment");
    // GBP 2,100.00 is EUR 2,470.58 at the locked rate: EUR 29.42 short (not the EUR 50.00 the market conversion lost).
    assert.equal(smallBalance(short).length, 2, "the player and the payer");
    for (const mail of smallBalance(short)) assert.match(mail.text, /€29\.42/);
    assert.deepEqual(await flags(short), [["short_payment_over_tolerance", { due_minor: 250000, received_minor: 247058, balance_minor: 2942 }]]);
    assert.equal((await short.act("proof_uploaded", { action: "funds_received" })).status, 409);
  } finally { await short.proxy.dispose(); }
  const near = await world(["proof_uploaded"]);
  try {
    await lockGbp(near, "proof_uploaded");
    // GBP 2,113.00 is EUR 2,485.88 at the locked rate: EUR 14.12 short, within the EUR 15.00 tolerance.
    assert.equal((await recordGbp(near, "proof_uploaded", "2400.00", "2113.00")).body.accepted, true);
    assert.deepEqual((await writtenOff(near, "proof_uploaded")).map(row => [row.written_off_minor, row.written_off_currency]), [[10000, "EUR"]], "the booked euro shortfall (2,500.00 - 2,400.00), not the locked-rate difference");
    assert.equal(smallBalance(near).length, 0); assert.deepEqual(await flags(near), []);
    assert.equal((await near.act("proof_uploaded", { action: "funds_received" })).status, 200);
  } finally { await near.proxy.dispose(); }
});

test("issue #594: a payment in euros and a part in GBP are judged together (the GBP part at the locked rate)", async () => {
  const w = await world(["proof_uploaded"]);
  try {
    await lockGbp(w, "proof_uploaded");
    assert.equal((await record(w, "proof_uploaded", 100000)).body.task, "short_payment", "EUR 1,000.00 of 2,500.00 so far");
    w.sent.length = 0;
    // The rest, EUR 1,500.00, is GBP 1,275.00; Airwallex converted it to EUR 1,470.00. 1,000.00 + 1,500.00 = paid.
    const rest = await recordGbp(w, "proof_uploaded", "1470.00", "1275.00");
    assert.equal(rest.body.accepted, true, JSON.stringify(rest.body));
    assert.equal(smallBalance(w).length, 0, "no second email 28"); assert.equal((await w.tasks("proof_uploaded"))[0]?.outcome, "paid");
    assert.deepEqual((await flagRows(w)).map(row => !!row.resolved_at), [true], "the flag of the first shortfall ended");
  } finally { await w.proxy.dispose(); }
  const mixed = await world(["proof_uploaded"]);
  try {
    await lockGbp(mixed, "proof_uploaded");
    await record(mixed, "proof_uploaded", 100000);
    // GBP 1,260.00 is EUR 1,482.35: 17.65 short in total, more than the tolerance.
    assert.equal((await recordGbp(mixed, "proof_uploaded", "1470.00", "1260.00")).body.task, "short_payment");
    assert.deepEqual((await flags(mixed)).map(([, details]) => details.balance_minor), [150000, 1765], "the second balance is EUR 17.65: the GBP part counted at the locked rate");
  } finally { await mixed.proxy.dispose(); }
});

test("issue #594: a later instalment paid in GBP at the quote is paid in full though the market conversion fell short (the allowance covers the euros that did not arrive)", async () => {
  const w = await world(["funds_received_split"]);
  try {
    await lockGbp(w, "funds_received_split");
    const second = Number((await w.plan("funds_received_split"))!.next_due_minor ?? (await w.plan("funds_received_split"))!.split_second_minor);
    // The instalment quoted in GBP at 0.85 (rounded up to 5 units), converted to 2% fewer euros.
    const quote = Math.ceil(second * 0.85 / 100 / 5) * 5, euroValue = Math.floor(quote * 100 / 0.85);
    const recorded = await recordGbp(w, "funds_received_split", euros(Math.round(second * 0.98)), quote.toFixed(2), 2);
    assert.equal(recorded.status, 200, JSON.stringify(recorded.body));
    assert.equal(recorded.body.accepted, true); assert.ok(euroValue >= second - 1500);
    assert.equal(smallBalance(w).length, 0); assert.deepEqual(await flags(w), []);
    assert.ok(w.sent.some(mail => /fully paid/i.test(mail.subject)), "email 30: the plan is fully paid");
  } finally { await w.proxy.dispose(); }
});

test("issue #594: GBP below the quote that the market valued at the full amount is short: email 28 goes, the top-up is accepted (by hand and for Airwallex), upload stays open, nothing advances until it is topped up", async () => {
  const state: SeedState = "funds_received_split";
  const custom = await world([state]);
  try {
    await lockGbp(custom, state);
    // A Custom plan: instalment 2 is EUR 750.00 (GBP 637.50 at 0.85, tolerance EUR 7.50), then a third.
    const schedule = [{ amountMinor: 100000, dueOn: "2026-11-20" }, { amountMinor: 75000, dueOn: "2026-12-20" }, { amountMinor: 75000, dueOn: "2027-01-20" }];
    await custom.database.prepare("UPDATE payment_plans SET split_custom = 1, schedule_json = ?, next_seq = 2, next_due_minor = 75000, bt_price_minor = 250000 WHERE submission_id = ?").bind(JSON.stringify(schedule), sub(state)).run();
    // GBP 600.00 is EUR 705.88 at the locked rate (EUR 44.12 short), yet the market gave the full EUR 750.00.
    const short = await recordGbp(custom, state, "750.00", "600.00", 2);
    assert.equal(short.status, 200, JSON.stringify(short.body));
    assert.equal(short.body.accepted, false); assert.equal(short.body.task, "short_payment");
    assert.equal(smallBalance(custom).length, 2, "email 28 to the player and the payer");
    for (const mail of smallBalance(custom)) assert.match(mail.text, /€44\.12/);
    assert.deepEqual(await flags(custom), [["short_payment_over_tolerance", { due_minor: 75000, received_minor: 70588, balance_minor: 4412 }]]);
    let plan = (await loadPlan(custom.database, sub(state)))!;
    assert.equal(plan.next_seq, 2, "the plan did not advance"); assert.equal(plan.next_due_allowance_minor, 0);
    assert.equal((await custom.events(state, "instalment_due_set")).length, 0);
    assert.equal((await secondPayment(custom.database, plan))?.canUpload, true, "the top-up can be uploaded");
    assert.equal(await payableSeq(custom.database, plan, await readTolerance(custom.database)), 2, "an Airwallex deposit still pays instalment 2");
    // The top-up by hand: not "already recorded in full"; it brings the instalment within the tolerance.
    const topUp = await record(custom, state, 5000, 2);
    assert.equal(topUp.status, 200, JSON.stringify(topUp.body)); assert.equal(topUp.body.accepted, true);
    assert.equal((await custom.tasks(state))[0]?.outcome, "paid");
    assert.deepEqual((await flagRows(custom)).map(row => !!row.resolved_at), [true], "the flag is resolved");
    plan = (await loadPlan(custom.database, sub(state)))!;
    assert.equal(plan.next_seq, 3, "now it advances"); assert.equal((await custom.events(state, "instalment_due_set")).length, 1);
  } finally { await custom.proxy.dispose(); }
  const last = await world([state]);
  try {
    await lockGbp(last, state);
    const second = Number((await last.plan(state))!.next_due_minor ?? (await last.plan(state))!.split_second_minor);
    // Short at the locked rate by 3 x the tolerance, whatever the instalment: send the quote less 5% in GBP, booked as the full amount.
    const gbp = Math.floor(second * 0.85 * 0.95 / 100);
    assert.equal((await recordGbp(last, state, euros(second), gbp.toFixed(2), 2)).body.task, "short_payment");
    assert.equal(w_fully(last), 0, "no email 30 while the short task is live"); assert.equal((await last.events(state, "club_outreach_started")).length, 0);
    assert.equal((await last.events(state, "overdue_cleared")).length, 0);
    let plan = (await loadPlan(last.database, sub(state)))!;
    assert.equal((await secondPayment(last.database, plan))?.recordedAt, null, "not shown as recorded in full");
    assert.equal((await record(last, state, euros(second) === "0.00" ? 1 : second - Math.floor(gbp * 100 / 0.85), 2)).body.accepted, true, "the balance at the locked rate is accepted");
    plan = (await loadPlan(last.database, sub(state)))!;
    assert.equal(w_fully(last), 1, "email 30 after the top-up"); assert.equal((await last.events(state, "club_outreach_started")).length, 1);
    assert.equal(await payableSeq(last.database, plan, await readTolerance(last.database)), null);
    assert.equal((await secondPayment(last.database, plan))?.canUpload, false);
  } finally { await last.proxy.dispose(); }
});
const w_fully = (w: World) => w.sent.filter(mail => /fully paid/i.test(mail.subject)).length;

test("issue #594: the write-off is the booked euro shortfall when the instalment is accepted: nothing when the euros arrived in full, whatever the locked-rate verdict", async () => {
  const w = await world(["proof_uploaded"]);
  try {
    await lockGbp(w, "proof_uploaded");
    // GBP 2,120.00 is EUR 2,494.11 at the locked rate (EUR 5.89 short, within the tolerance); the market gave EUR 2,500.00.
    assert.equal((await recordGbp(w, "proof_uploaded", "2500.00", "2120.00")).body.accepted, true);
    assert.deepEqual((await writtenOff(w, "proof_uploaded")).map(row => row.written_off_minor), [null], "no euros are missing, so nothing is written off");
  } finally { await w.proxy.dispose(); }
  const eur = await world(["proof_uploaded"]);
  try {
    assert.equal((await record(eur, "proof_uploaded", 249000)).body.accepted, true);
    assert.deepEqual(await writtenOff(eur, "proof_uploaded"), [{ seq: 1, written_off_minor: 1000, written_off_currency: "EUR" }]);
  } finally { await eur.proxy.dispose(); }
});

test("issue #594: a stale short payment task raises no flag and sends no email 28 (the booked total changed since it was opened)", async () => {
  const w = await world(["proof_uploaded"]);
  try {
    const due = await w.due("proof_uploaded");
    await record(w, "proof_uploaded", due - 5000);
    await w.database.prepare("DELETE FROM admin_flags").run(); await w.database.prepare("DELETE FROM scheduled_sends WHERE key LIKE 'mail:28:%'").run(); w.sent.length = 0;
    const plan = (await loadPlan(w.database, sub("proof_uploaded")))!;
    assert.equal(await quietly(() => shortPaymentNotices(w.flow, plan, { seq: 1, dueMinor: due, eurMinor: due - 8000, currency: null })), 0, "the task states a total that is no longer recorded");
    assert.deepEqual(await flags(w), []); assert.equal(smallBalance(w).length, 0);
    assert.equal(await quietly(() => shortPaymentNotices(w.flow, plan, { seq: 1, dueMinor: due, eurMinor: due - 5000, currency: null })), 2, "the current total still notifies");
    assert.equal((await flags(w)).length, 1);
  } finally { await w.proxy.dispose(); }
});

/* ---------- Issue #594: the flag ends with the shortfall; Void clears the write-off; the job sends what an older release left ---------- */

test("issue #594: the short payment flag is resolved when a top-up brings the instalment within the tolerance, when funds are received and on the approver's override", async () => {
  const topUp = await world(["proof_uploaded"]);
  try {
    const due = await topUp.due("proof_uploaded");
    await record(topUp, "proof_uploaded", due - 3000);
    assert.deepEqual((await flagRows(topUp)).map(row => row.resolved_at), [null], "open while short");
    await record(topUp, "proof_uploaded", 2000);
    const [flag] = await flagRows(topUp);
    assert.ok(flag?.resolved_at); assert.equal(flag?.resolved_by, "lore");
  } finally { await topUp.proxy.dispose(); }
  const override = await world(["proof_uploaded"]);
  try {
    const due = await override.due("proof_uploaded");
    await record(override, "proof_uploaded", due - 5000);
    const [task] = await override.tasks("proof_uploaded");
    assert.equal((await override.task(task!.id, { action: "override", reason: "Bank fee" }, "jaden")).status, 200);
    const [flag] = await flagRows(override);
    assert.ok(flag?.resolved_at); assert.equal(flag?.resolved_by, "jaden");
  } finally { await override.proxy.dispose(); }
  const later = await world(["funds_received_split"]);
  try {
    const schedule = [{ amountMinor: 100000, dueOn: "2026-11-20" }, { amountMinor: 75000, dueOn: "2026-12-20" }, { amountMinor: 75000, dueOn: "2027-01-20" }];
    await later.database.prepare("UPDATE payment_plans SET split_custom = 1, schedule_json = ?, next_seq = 3, next_due_minor = 75000, bt_price_minor = 250000 WHERE submission_id = ?").bind(JSON.stringify(schedule), sub("funds_received_split")).run();
    await record(later, "funds_received_split", 70000, 3);
    assert.deepEqual((await flagRows(later)).map(row => row.resolved_at), [null]);
    const [task] = await later.tasks("funds_received_split");
    assert.equal((await later.task(task!.id, { action: "override", reason: "Bank fee" }, "jaden")).status, 200);
    assert.ok((await flagRows(later))[0]?.resolved_at, "the approver's override on a later instalment");
  } finally { await later.proxy.dispose(); }
});

test("issue #594: Void recorded part clears the write-off on the instalment's other parts (the next recording decides again)", async () => {
  const w = await world(["proof_uploaded"]);
  try {
    await record(w, "proof_uploaded", 248000);
    await record(w, "proof_uploaded", 600);
    assert.deepEqual((await writtenOff(w, "proof_uploaded")).map(row => row.written_off_minor), [null, 1400]);
    const first = await w.database.prepare("SELECT id FROM plan_payments WHERE submission_id = ? AND amount_minor = 248000").bind(sub("proof_uploaded")).first<{ id: string }>();
    assert.equal((await w.act("proof_uploaded", { action: "void_payment", paymentId: first!.id, reason: "Wrong amount" })).status, 200);
    assert.deepEqual((await writtenOff(w, "proof_uploaded")).map(row => row.written_off_minor), [null, null], "the €14.00 write-off is gone with the part it completed (the voided part and the top-up)");
    const review = (await planReview(w.database, sub("proof_uploaded"), { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))!;
    assert.equal(review.payments.some(payment => payment.writtenOff), false);
  } finally { await w.proxy.dispose(); }
});

test("issue #594: the payment jobs send email 28 and raise the flag for an open short payment task an older release left without them, once", async () => {
  const w = await world(["proof_uploaded"]);
  try {
    const due = await w.due("proof_uploaded");
    await record(w, "proof_uploaded", due - 2000);
    // As an older release left it: the task is open, no email 28 was sent and no flag raised.
    await w.database.prepare("DELETE FROM scheduled_sends WHERE key LIKE 'mail:28:%'").run();
    await w.database.prepare("DELETE FROM admin_flags").run();
    w.sent.length = 0;
    const first = await quietly(() => runPaymentJobs(w.flow));
    assert.equal(first.shortBalances, 2, "the player and the payer");
    assert.equal(smallBalance(w).length, 2); assert.deepEqual(await flags(w), [["short_payment_over_tolerance", { due_minor: due, received_minor: due - 2000, balance_minor: 2000 }]]);
    const again = await quietly(() => runPaymentJobs(w.flow));
    assert.equal(again.shortBalances, 0); assert.equal(smallBalance(w).length, 2, "sent once"); assert.equal((await flags(w)).length, 1);
    // A task whose payment is within the tolerance now (a top-up before the job ran) sends nothing.
    await record(w, "proof_uploaded", 1500);
    assert.equal((await quietly(() => runPaymentJobs(w.flow))).shortBalances, 0);
  } finally { await w.proxy.dispose(); }
});
