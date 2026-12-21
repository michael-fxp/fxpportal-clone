import assert from "node:assert/strict";
import test from "node:test";
import { PICK_RANGE, PICK_REQUIRED, paymentScreen, planAction, planReview, requestDueDate, uploadProof } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { TERMS_VERSION, secondPaymentOverdue } from "../src/lib/payment-plan";
import { openPortalDb } from "./portal-db";
import { receiptFile, seedTestPriceList } from "./onboarding-fixtures";

/*
 * Issue #186: the player picks the second payment date of a Split plan. Local D1 and R2, a fixed clock (18 November 2026), no network. The tests the issue asks for: an existing
 * plan keeps its date, the picker bounds, no picker for Custom (or paid in full), a date is required, an admin-approved change, and the overdue flag (the Opportunities Apply lock
 * is not built yet, so the flag itself is tested).
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), DAY = 86_400_000;
const REVIEWER = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
const player = (state: SeedState) => ({ id: `seed-pay-${state}`, role: "player", status: "active" });
const sub = seedSubmissionId;
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const jsonRequest = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
async function proofRequest(fields: Record<string, string> = {}) {
  const file = receiptFile(), form = new FormData(); form.set("proof", file, file.name); form.set("terms", TERMS_VERSION);
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  return new Request(`${ORIGIN}/api/player/payment/proof`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } });
}
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };

async function seeded(state: SeedState, pickRequired: boolean) {
  const opened = await openPortalDb(), { database } = opened;
  await seedTestPriceList(database);
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)").run();
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-25" }));
  if (pickRequired) await database.prepare("INSERT INTO payment_plan_extras(submission_id, second_due_pick_required) VALUES (?, 1)").bind(sub(state)).run();
  let clock = NOW;
  const flow: FlowDeps = { database, files: opened.files, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock };
  const plan = () => database.prepare(`SELECT p.split_due_date, x.second_due_picked_at, p.second_reminder_7d_at, p.second_reminder_2d_at, p.overdue_flag_at FROM payment_plans p
    LEFT JOIN payment_plan_extras x ON x.submission_id = p.submission_id WHERE p.submission_id = ?`).bind(sub(state))
    .first<{ split_due_date: string | null; second_due_picked_at: string | null; second_reminder_7d_at: string | null; second_reminder_2d_at: string | null; overdue_flag_at: string | null }>();
  const events = async (kind: string) => (await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = ? ORDER BY at, rowid").bind(sub(state), kind).all<{ detail_json: string }>()).results.map(row => JSON.parse(row.detail_json) as Record<string, unknown>);
  const upload = async (fields: Record<string, string> = {}) => { const request = await proofRequest(fields); return quietly(() => uploadProof(request, flow, player(state))); };
  const act = (body: unknown) => quietly(() => planAction(jsonRequest(`/api/approvals/${sub(state)}/plan`, body), flow, REVIEWER, sub(state)));
  return { ...opened, flow, plan, events, upload, act, screen: () => paymentScreen(flow, player(state)), setClock: (ms: number) => { clock = ms; } };
}

test("an existing plan keeps the date it shows: the stored date, else the first funds + 28 days, and no picker", async () => {
  const funded = await seeded("funds_received_split", false);
  try {
    // First funds 24 days before 18 November: due 22 November (28 days), as before.
    const screen = await funded.screen();
    assert.equal(screen?.second?.dueText, "€1,250.00 due on 22/11/2026");
    assert.equal(screen?.secondPick, null);
  } finally { await funded.proxy.dispose(); }
  const waiting = await seeded("awaiting_payment_split", false);
  try {
    const screen = await waiting.screen();
    assert.equal(screen?.secondPick, null, "an older plan has no picker");
    assert.equal(screen?.split?.secondText, "€1,250.00 due 28 days after we receive your first payment");
    assert.equal((await waiting.upload()).status, 200, "its proof needs no date");
    assert.equal((await waiting.plan())?.split_due_date, null);
  } finally { await waiting.proxy.dispose(); }
});

test("the picker runs from tomorrow to 6 weeks (4 weeks highlighted); the server refuses today and day 43; a rejected proof keeps the date", async () => {
  const { proxy, upload, screen, plan, events, act, database } = await seeded("awaiting_payment_split", true);
  try {
    const shown = await screen();
    assert.deepEqual(shown?.secondPick, { min: "2026-11-19", max: "2026-12-30", highlight: "2026-12-16", value: "", amount: "€1,250.00" });
    assert.equal(shown?.split?.secondText, "€1,250.00 due on a date you choose in your portal, within 6 weeks");
    for (const day of ["2026-11-18", "2026-12-31"]) {
      const response = await upload({ secondDueOn: day });
      assert.equal(response.status, 400, day);
      assert.equal((await response.json() as { error: string }).error, PICK_RANGE);
    }
    assert.equal((await upload({ secondDueOn: "2026-11-19" })).status, 200, "tomorrow");
    assert.equal((await plan())?.split_due_date, "2026-11-19");
    assert.ok((await plan())?.second_due_picked_at);
    const proof = (await planReview(database, sub("awaiting_payment_split"), { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))!.payments.find(payment => payment.seq === 1 && !payment.rejectedAt)!;
    assert.equal((await act({ action: "reject_proof", paymentId: proof.id, reason: "No transfer yet" })).status, 200);
    assert.equal((await screen())?.secondPick?.value, "2026-11-19", "prefilled after the rejection");
    assert.equal((await upload({ secondDueOn: "2026-12-30" })).status, 200, "6 weeks");
    assert.equal((await plan())?.split_due_date, "2026-12-30");
    assert.deepEqual((await events("instalment_due_set")).map(event => [event.seq, event.amount, event.dueOn, event.source]),
      [[2, "€1,250.00", "2026-11-19", "player_pick"], [2, "€1,250.00", "2026-12-30", "player_pick"]]);
  } finally { await proxy.dispose(); }
});

test("no picker for a Custom plan or when paying in full; a Custom plan refuses a date", async () => {
  const custom = await seeded("awaiting_payment_split", true);
  try {
    await custom.database.prepare("UPDATE payment_plans SET schedule_json = ? WHERE submission_id = ?").bind(JSON.stringify([{ amountMinor: 125000, dueOn: "2026-11-20" }, { amountMinor: 125000, dueOn: "2027-01-10" }]), sub("awaiting_payment_split")).run();
    assert.equal((await custom.screen())?.secondPick, null);
    assert.equal((await custom.upload({ secondDueOn: "2026-12-01" })).status, 409);
    assert.equal((await custom.upload()).status, 200, "the schedule holds the dates");
  } finally { await custom.proxy.dispose(); }
  const full = await seeded("awaiting_payment_split", true);
  try {
    assert.equal((await full.upload({ payInFull: "1", secondDueOn: "2026-12-01" })).status, 409, "no date with I paid in full");
    assert.equal((await full.upload({ payInFull: "1" })).status, 200, "paid in full needs no date");
    assert.equal((await full.plan())?.split_due_date, null);
  } finally { await full.proxy.dispose(); }
});

test("a new Split plan cannot send its first proof without a second payment date", async () => {
  const { proxy, upload, database } = await seeded("awaiting_payment_split", true);
  try {
    const response = await upload();
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: PICK_REQUIRED, fields: { secondDueOn: PICK_REQUIRED } });
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM plan_payments WHERE submission_id = ?").bind(sub("awaiting_payment_split")).first<{ n: number }>())?.n, 0);
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(sub("awaiting_payment_split")).first<{ status: string }>())?.status, "awaiting_payment");
  } finally { await proxy.dispose(); }
});

test("an admin-approved date change moves the due date, resets the reminders and the overdue stamps, and logs it", async () => {
  const { proxy, flow, plan, events, act, screen, database } = await seeded("funds_received_split", false);
  try {
    const id = sub("funds_received_split");
    await database.prepare("UPDATE payment_plans SET second_reminder_7d_at = ?, second_reminder_2d_at = ?, overdue_flag_at = ? WHERE submission_id = ?").bind("2026-11-15T09:00:00Z", "2026-11-17T09:00:00Z", "2026-11-17T09:00:00Z", id).run();
    const ask = (body: unknown) => quietly(() => requestDueDate(jsonRequest("/api/player/payment/due-date", body), flow, player("funds_received_split")));
    assert.equal((await ask({ date: "2026-12-10", reason: "" })).status, 400, "a reason is required");
    assert.equal((await ask({ date: "2026-12-10", reason: "My salary arrives on the 9th." })).status, 200);
    assert.equal((await ask({ date: "2026-12-12", reason: "Another one" })).status, 409, "one open request at a time");
    const review = await planReview(database, id, { id: "lore", reviewer: true, approver: false }, { nowMs: NOW, zone: "UTC" });
    assert.equal(review?.dueDateRequest?.status, "open"); assert.equal(review?.canActDueDate, true);
    assert.equal((await act({ action: "approve_due_date", requestId: review!.dueDateRequest!.id })).status, 200);
    assert.deepEqual(await plan(), { split_due_date: "2026-12-10", second_due_picked_at: null, second_reminder_7d_at: null, second_reminder_2d_at: null, overdue_flag_at: null });
    assert.equal((await screen())?.second?.dueText, "€1,250.00 due on 10/12/2026");
    assert.deepEqual((await events("instalment_due_set")).map(event => [event.dueOn, event.source]), [["2026-12-10", "change_approved"]]);
    assert.equal((await events("due_date_change_requested")).length, 1);
    assert.equal((await events("due_date_change_approved")).length, 1);
    assert.equal((await act({ action: "approve_due_date", requestId: review!.dueDateRequest!.id })).status, 409, "not twice");
  } finally { await proxy.dispose(); }
});

test("the second payment is overdue from the day after its due date until it is recorded in full", async () => {
  const second = (dueOn: string | null, recorded = false) => ({ second: { dueOn, recorded } });
  assert.equal(secondPaymentOverdue(second("2026-11-22"), "2026-11-22"), false, "the due day itself");
  assert.equal(secondPaymentOverdue(second("2026-11-22"), "2026-11-23"), true, "the next day");
  assert.equal(secondPaymentOverdue(second("2026-11-22", true), "2026-11-30"), false, "recorded in full");
  assert.equal(secondPaymentOverdue({ second: null }, "2026-11-30"), false, "no second payment");
  // Exposed on the player's payment data and the Approvals review (seeded: due 22 November).
  const { proxy, screen, setClock, database, act } = await seeded("funds_received_split", false);
  try {
    assert.equal((await screen())?.second?.overdue, false);
    setClock(NOW + 5 * DAY);
    assert.equal((await screen())?.second?.overdue, true);
    assert.equal((await planReview(database, sub("funds_received_split"), { id: "lore", reviewer: true, approver: false }, { nowMs: NOW + 5 * DAY, zone: "UTC" }))?.secondOverdue, true);
    assert.equal((await act({ action: "record_payment", seq: 2, method: "bank_transfer", amount: "1250", receivedOn: "2026-11-23" })).status, 200);
    assert.equal((await planReview(database, sub("funds_received_split"), { id: "lore", reviewer: true, approver: false }, { nowMs: NOW + 5 * DAY, zone: "UTC" }))?.secondOverdue, false);
  } finally { await proxy.dispose(); }
});
