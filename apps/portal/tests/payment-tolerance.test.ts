import assert from "node:assert/strict";
import test from "node:test";
import { ACTIONS, can } from "../src/lib/permissions";
import { euro } from "../src/lib/payment-plan";
import { buildNav } from "../src/lib/nav";
import { canWithSettings } from "../src/server/permissions";
import { DEFAULT_TOLERANCE_MINOR, LAST_APPROVER, effectiveTolerance, isFundsApprover, loadPlan, paymentScreen, paymentSettingsRoute, planAction, planReview, readPaymentSettings, readTolerance, setFundsApprover, setFundsReviewer, toleranceAccepts } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { listPaymentTasks, openTaskCount, paymentTaskAction } from "../src/server/payment-tasks";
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

test("the tolerance is €15 (1500) by default; Settings › Payment shows it and auto convert (off)", async () => {
  const w = await world([]);
  try {
    assert.equal(DEFAULT_TOLERANCE_MINOR, 1500);
    assert.equal(await readTolerance(w.database), 1500);
    const settings = await readPaymentSettings(w.database);
    assert.equal(settings.toleranceMinor, 1500);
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
    const settings = saved.body.settings as { toleranceMinor: number; autoConvert: boolean };
    assert.equal(settings.toleranceMinor, 1000); assert.equal(settings.autoConvert, true);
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
    const review = (await planReview(w.database, sub("proof_uploaded"), { id: "lore", reviewer: true }))!;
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
    assert.equal((await planReview(w.database, sub("proof_uploaded"), { id: "lore", reviewer: true }))!.acceptAsPaid, true);
    assert.equal((await w.act("proof_uploaded", { action: "funds_received" })).status, 200);
    assert.equal((await w.events("proof_uploaded", "fx_variance"))[0]?.variance, "+€10.00");
    assert.deepEqual(await w.tasks("proof_uploaded"), []);
  } finally { await w.proxy.dispose(); }
});

test("an exact payment logs no FX variance and keeps the plain Funds received button", async () => {
  const w = await world(["proof_uploaded"]);
  try {
    assert.equal((await record(w, "proof_uploaded", await w.due("proof_uploaded"))).status, 200);
    assert.equal((await planReview(w.database, sub("proof_uploaded"), { id: "lore", reviewer: true }))!.acceptAsPaid, false);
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
    const review = (await planReview(w.database, sub("funds_received_split"), { id: "lore", reviewer: true }))!;
    assert.equal(review.second?.recorded, true, "the second payment shows as recorded in full");
    assert.equal(plan.next_due_allowance_minor, 1000);
    assert.equal((await record(w, "funds_received_split", 1000, 2)).status, 409, "already recorded in full");
  } finally { await w.proxy.dispose(); }
});

test("QA F3: the effective tolerance is never more than half the amount due, and €0 or less is never accepted: a €100 tolerance on a €50 instalment refuses €0.01, accepts €25", async () => {
  assert.equal(effectiveTolerance(10000, 5000), 2500);
  assert.equal(effectiveTolerance(1500, 250000), 1500);
  assert.equal(toleranceAccepts(1, 5000, 10000), false);
  assert.equal(toleranceAccepts(2500, 5000, 10000), true);
  assert.equal(toleranceAccepts(0, 0, 1500), false, "€0 is never accepted");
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
    const topUp = await record(w, "funds_received_split", 2499, 2);
    assert.equal(topUp.body.accepted, true, "€25.00 in total is within the effective €25 tolerance");
    assert.equal((await w.events("funds_received_split", "fx_variance"))[0]?.variance, "-€25.00");
    assert.equal((await w.tasks("funds_received_split")).find(row => row.kind === "short_payment")?.outcome, "paid");
  } finally { await w.proxy.dispose(); }
});

/* ---------- Short by more than the tolerance ---------- */

test("a first payment €20 short makes a funds reviewer task and sends nothing; Funds received stays blocked; the player sees no balance until Request balance", async () => {
  const w = await world(["proof_uploaded"]);
  try {
    const due = await w.due("proof_uploaded");
    const recorded = await record(w, "proof_uploaded", due - 2000);
    assert.equal(recorded.body.task, "short_payment");
    const [task] = await w.tasks("proof_uploaded");
    assert.equal(task?.kind, "short_payment"); assert.equal(task?.status, "open"); assert.equal(task?.eur_minor, due - 2000); assert.equal(task?.due_minor, due);
    assert.equal(smallBalance(w).length, 0, "no email until Request balance");
    assert.equal((await w.events("proof_uploaded", "payment_task_opened")).length, 1, "logged");
    assert.equal((await w.act("proof_uploaded", { action: "funds_received" })).status, 409);
    assert.equal((await planReview(w.database, sub("proof_uploaded"), { id: "lore", reviewer: true }))!.canFundsReceived, false);
    const player = { id: "seed-pay-proof_uploaded", role: "player", status: "active" };
    assert.equal((await paymentScreen(w.flow, player))!.amountStillDue, null, "no Balance due on the player's screen yet");
    // Request balance (a funds reviewer): email 28 once, with the same reference; then the player sees the balance.
    const asked = await w.task(task!.id, { action: "request_balance" });
    assert.equal(asked.status, 200, JSON.stringify(asked.body));
    assert.equal(smallBalance(w).length, 1);
    assert.match(smallBalance(w)[0]!.text, /€20\.00/);
    assert.ok(smallBalance(w)[0]!.text.includes(String((await w.plan("proof_uploaded"))!.reference)), "the same reference");
    assert.equal((await w.task(task!.id, { action: "request_balance" })).status, 409, "once");
    assert.equal(smallBalance(w).length, 1);
    assert.equal((await w.tasks("proof_uploaded"))[0]?.outcome, "balance_requested");
    assert.equal((await w.events("proof_uploaded", "balance_requested")).length, 1, "logged");
    assert.equal((await paymentScreen(w.flow, player))!.amountStillDue, "€20.00");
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
    assert.equal(smallBalance(w).length, 0);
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
    assert.equal((await planReview(w.database, sub("proof_uploaded"), { id: "lore", reviewer: true }))!.acceptAsPaid, false, "over the tolerance: the plain button");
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
    const letters = w.sent.filter(mail => mail.attachments?.some(file => /Acceptance-Letter-V\d+\.pdf$/.test(file.filename)));
    assert.deepEqual([...new Set(letters.flatMap(mail => mail.attachments!.map(file => file.filename)))], ["FUTXPERFORM-Acceptance-Letter-V2.pdf"], "email 27 for version 2 only");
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
