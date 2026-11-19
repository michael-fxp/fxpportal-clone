import assert from "node:assert/strict";
import test from "node:test";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { activatePlan, paymentScreen, planAction, requestCard, welcome } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { bankBlocks } from "../src/lib/payment-plan";
import type { BankCurrency, BankDetails } from "../src/lib/payment-plan";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";

/*
 * Plan 0108, review fixes round 3 of PR #150 (items 1 to 7), against a local D1 with a recording mailer and no network.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z");
const LORE = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
const player = (state: SeedState) => ({ id: `seed-pay-${state}`, role: "player", status: "active" });
const sub = seedSubmissionId;
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const jsonRequest = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
/** A D1 whose `prepare` can be intercepted (a transient failure, or a write that lands between a read and a stamp). */
function hooked(database: D1Database, hook: (sql: string, real: D1PreparedStatement) => D1PreparedStatement) {
  return new Proxy(database, {
    get(target, key) {
      if (key === "prepare") return (sql: string) => hook(sql, target.prepare(sql));
      const value = (target as unknown as Record<string | symbol, unknown>)[key];
      return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

async function setupDb(states: readonly SeedState[]) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('admin-2','Ada','ada@example.test','admin','active',1)"),
  ]);
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const state of states) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-30" }));
  let clock = NOW;
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock };
  const act = (state: SeedState, body: unknown, user = LORE) => planAction(jsonRequest(`/api/approvals/${sub(state)}/plan`, body), flow, user, sub(state));
  const count = async (state: SeedState, kind: string) => (await database.prepare("SELECT COUNT(*) AS n FROM plan_events WHERE submission_id = ? AND kind = ?").bind(sub(state), kind).first<{ n: number }>())?.n ?? 0;
  const plan = (state: SeedState) => database.prepare("SELECT * FROM payment_plans WHERE submission_id = ?").bind(sub(state)).first<Record<string, string | number | null>>();
  return { ...opened, sent, flow, act, count, plan, setClock: (ms: number) => { clock = ms; } };
}


const MIN = 60_000;
const resetActivation = (database: D1Database, ids: string[]) => database.batch(ids.map(id => database.prepare("UPDATE payment_plans SET activated_at = NULL, letter_sent_at = NULL, invite_sent_at = NULL WHERE submission_id = ?").bind(id)));
const planCol = async (database: D1Database, id: string, column: string) => (await database.prepare(`SELECT ${column} AS v FROM payment_plans WHERE submission_id = ?`).bind(id).first<{ v: string | number | null }>())?.v ?? null;

test("round 3 item 1: a step claimed by another call is not done: no activated_at while a send is unfinished; a failed send leaves it for the retry; an abandoned claim is taken over after the lease", async () => {
  const { proxy, database, sent, flow, setClock } = await setupDb(["awaiting_payment"]);
  try {
    const id = sub("awaiting_payment"), playerMail = "pay-awaiting-payment@example.test";
    await resetActivation(database, [id]);
    // Call A's letter send hangs, then fails; call B runs meanwhile and finds the letter claimed but not completed.
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let entered!: () => void;
    const inLetter = new Promise<void>(resolve => { entered = resolve; });
    const slow: FlowDeps = { ...flow, mailer: async mail => { if (mail.to === playerMail && mail.attachments?.length) { entered(); await gate; throw new Error("mail down"); } sent.push(mail); } };
    const a = quietly(() => activatePlan(slow, id));
    await inLetter;
    assert.equal(await quietly(() => activatePlan(flow, id)), "failed", "B: the letter is still in flight");
    assert.equal(await planCol(database, id, "activated_at"), null, "B did not stamp activated_at");
    release();
    assert.equal(await a, "failed");
    assert.equal(await planCol(database, id, "activated_at"), null);
    assert.equal(sent.filter(mail => mail.to === playerMail && mail.attachments?.length).length, 0);
    assert.equal(await database.prepare("SELECT 1 FROM scheduled_sends WHERE key = ?").bind(`activation:letter:${id}`).first(), null, "the failed send released its key");
    assert.equal(await quietly(() => activatePlan(flow, id)), "activated", "the retry sends the letter");
    assert.equal(sent.filter(mail => mail.to === playerMail && mail.attachments?.length).length, 1);

    // A claim left by a crash (never completed): not done inside the lease, taken over after it.
    await resetActivation(database, [id]);
    await database.prepare("UPDATE scheduled_sends SET completed_at = NULL, sent_at = ? WHERE key = ?").bind(new Date(NOW).toISOString(), `activation:letter:${id}`).run();
    assert.equal(await quietly(() => activatePlan(flow, id)), "failed");
    assert.equal(await planCol(database, id, "activated_at"), null);
    setClock(NOW + 11 * MIN);
    assert.equal(await quietly(() => activatePlan(flow, id)), "activated");
    assert.equal(sent.filter(mail => mail.to === playerMail && mail.attachments?.length).length, 2, "the abandoned letter sent by the takeover");
    assert.equal(sent.filter(mail => mail.to === "payer@example.test").length, 1, "completed steps are never sent again");
  } finally { await proxy.dispose(); }
});

test("round 3 item 2: the activation job counts attempts, gives up after 5 failures or at once on a permanent failure, with evidence and a reviewer notice; a stuck plan does not starve another", async () => {
  const { proxy, database, sent, flow, count } = await setupDb(["awaiting_payment", "awaiting_payment_split", "terms"]);
  try {
    const blocked = sub("awaiting_payment"), stuck = sub("awaiting_payment_split"), healthy = sub("terms");
    await resetActivation(database, [blocked, stuck, healthy]);
    await database.prepare("UPDATE payment_plans SET created_at = '2026-11-01T00:00:00Z' WHERE submission_id IN (?, ?, ?)").bind(blocked, stuck, healthy).run();
    // Permanent: the player's email belongs to an admin. Transient forever: every mail to the split player fails.
    await database.prepare("UPDATE onboarding_submissions SET player_email = 'lore@example.test', player_account_id = NULL WHERE id = ?").bind(blocked).run();
    const failing: FlowDeps = { ...flow, mailer: async mail => { if (mail.to === "pay-awaiting-payment-split@example.test") throw new Error("mail down"); sent.push(mail); } };
    const first = await quietly(() => runPaymentJobs(failing));
    assert.equal(first.activations, 1, "the healthy plan is activated in the same run");
    assert.ok(await planCol(database, healthy, "activated_at"));
    assert.equal(first.activationFailures, 1, "the permanent failure stops at once");
    assert.ok(await planCol(database, blocked, "activation_failed_at"));
    assert.equal(await count("awaiting_payment", "activation_failed"), 1);
    const notice = await database.prepare("SELECT title FROM notifications WHERE account_id = 'lore' AND kind = 'payment_activation_failed'").all<{ title: string }>();
    assert.equal(notice.results.length, 1);
    for (let run = 2; run <= 5; run++) await quietly(() => runPaymentJobs(failing));
    assert.equal(await planCol(database, stuck, "activation_attempts"), 5);
    assert.ok(await planCol(database, stuck, "activation_failed_at"), "given up after 5 failures");
    assert.equal(await count("awaiting_payment_split", "activation_failed"), 1);
    const after = await quietly(() => runPaymentJobs(failing));
    assert.equal(after.activationFailures, 0);
    assert.equal(await planCol(database, stuck, "activation_attempts"), 5, "no more attempts");
    assert.equal(await planCol(database, blocked, "activation_attempts"), 1);
  } finally { await proxy.dispose(); }
});

test("round 3 item 3: welcome_sent_at is stamped only when every delivery completed; the job retries the unfinished one without repeating the others", async () => {
  const { proxy, database, sent, flow, count } = await setupDb(["funds_received"]);
  try {
    const id = sub("funds_received");
    await database.prepare("UPDATE payment_plans SET welcome_sent_at = NULL WHERE submission_id = ?").bind(id).run();
    const payerFails: FlowDeps = { ...flow, mailer: async mail => { if (mail.to === "payer@example.test") throw new Error("mail down"); sent.push(mail); } };
    assert.equal(await quietly(() => welcome(payerFails, id)), false);
    assert.equal(await planCol(database, id, "welcome_sent_at"), null, "not stamped while the payer copy is unfinished");
    const youreIn = (to: string) => sent.filter(mail => mail.to === to).length;
    assert.equal(youreIn("pay-funds-received@example.test"), 1);
    assert.equal(youreIn("payer@example.test"), 0);
    const first = await quietly(() => runPaymentJobs(flow));
    assert.equal(first.welcomes, 1);
    assert.ok(await planCol(database, id, "welcome_sent_at"));
    assert.equal(youreIn("pay-funds-received@example.test"), 1, "the player's email is not sent again");
    assert.equal(youreIn("payer@example.test"), 1);
    assert.equal(await count("funds_received", "welcome_pack"), 1);
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM notifications WHERE kind = 'payment_funds_received'").first<{ n: number }>())?.n, 1);
    assert.equal((await quietly(() => runPaymentJobs(flow))).welcomes, 0);
  } finally { await proxy.dispose(); }
});

test("round 3 item 4: a void that lands while a payment is being recorded makes the recording a 409; the overdue flag clears only when the balance after the write covers the second amount", async () => {
  const { proxy, database, flow, act, count } = await setupDb(["overdue"]);
  try {
    const id = sub("overdue");
    await quietly(() => runPaymentJobs(flow));
    assert.ok(await planCol(database, id, "overdue_flag_at"));
    assert.equal((await act("overdue", { action: "record_payment", seq: 2, method: "bank_transfer", amount: "500", receivedOn: "2026-11-18" })).status, 200);
    const part = (await database.prepare("SELECT id FROM plan_payments WHERE submission_id = ? AND seq = 2").bind(id).first<{ id: string }>())!.id;
    // A second proof waits (the €750 recording records it); the recording reads €500 recorded; the €500 is voided before its batch runs.
    await database.prepare("INSERT INTO plan_payments(id, submission_id, seq, file_key, file_type, file_size, uploaded_at, created_at) VALUES ('second-proof', ?, 2, 'k', 'application/pdf', 1, '2026-11-18T01:00:00Z', '2026-11-18T01:00:00Z')").bind(id).run();
    let raced = false;
    const racing: FlowDeps = { ...flow, database: hooked(database, (sql, real) => !sql.startsWith("SELECT id, seq, amount_minor, rejected_at, reject_reason, uploaded_at, recorded_at FROM plan_payments") ? real
      : { bind: (...values: unknown[]) => ({ all: async () => {
        const rows = await real.bind(...values).all();
        if (!raced) { raced = true; assert.equal((await act("overdue", { action: "void_payment", paymentId: part, reason: "Wrong player" })).status, 200); }
        return rows;
      } }) } as unknown as D1PreparedStatement) };
    const recording = await planAction(jsonRequest(`/api/approvals/${id}/plan`, { action: "record_payment", seq: 2, method: "bank_transfer", amount: "750", receivedOn: "2026-11-18" }), racing, LORE, id);
    assert.ok(raced);
    assert.equal(recording.status, 409, "the recorded total changed under it");
    assert.equal(await planCol(database, id, "overdue_cleared_at"), null, "money is still due: the flag stays");
    assert.equal(await count("overdue", "overdue_cleared"), 0);
    // In order: €750 leaves €500 due (flag stays); €500 more covers it (flag clears).
    assert.equal((await act("overdue", { action: "record_payment", seq: 2, method: "bank_transfer", amount: "750", receivedOn: "2026-11-18" })).status, 200);
    assert.equal(await planCol(database, id, "overdue_cleared_at"), null);
    assert.equal((await act("overdue", { action: "record_payment", seq: 2, method: "bank_transfer", amount: "500", receivedOn: "2026-11-18" })).status, 200);
    assert.ok(await planCol(database, id, "overdue_cleared_at"));
    assert.equal(await count("overdue", "overdue_cleared"), 1);
  } finally { await proxy.dispose(); }
});

test("round 3 item 5: after a short recorded part the bank instructions show the remaining balance in EUR and at the fixed rate, rounded up", async () => {
  const { proxy, database, flow, act } = await setupDb(["proof_uploaded", "overdue"]);
  try {
    const banks = async () => {
      const { results } = await database.prepare("SELECT key, value FROM portal_settings WHERE key LIKE 'bank:%'").all<{ key: string; value: string }>();
      return Object.fromEntries(results.map(row => [row.key.slice(5), JSON.parse(row.value) as BankDetails])) as Partial<Record<BankCurrency, BankDetails>>;
    };
    const expected = async (state: "proof_uploaded" | "overdue", amountsMinor: number[]) => {
      const row = await database.prepare("SELECT settlement_currency, fx_currency, fx_rate FROM payment_plans WHERE submission_id = ?").bind(sub(state)).first<{ settlement_currency: string; fx_currency: string | null; fx_rate: string | null }>();
      return bankBlocks(await banks(), { settlement: row!.settlement_currency, fxRate: row!.fx_currency ? row!.fx_rate : null, amountsMinor });
    };
    await paymentScreen(flow, player("proof_uploaded"));
    assert.equal((await act("proof_uploaded", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "500", receivedOn: "2026-11-18" })).status, 200);
    const due = Number(await planCol(database, sub("proof_uploaded"), "bt_price_minor"));
    const screen = await paymentScreen(flow, player("proof_uploaded"));
    assert.deepEqual(screen?.banks, await expected("proof_uploaded", [due - 50000]));
    assert.notDeepEqual(screen?.banks, await expected("proof_uploaded", [due]));
    assert.ok(screen?.banks.some(block => block.currency !== "EUR" && block.amounts.length), "a converted local amount is shown");

    await paymentScreen(flow, player("overdue"));
    assert.equal((await act("overdue", { action: "record_payment", seq: 2, method: "bank_transfer", amount: "500", receivedOn: "2026-11-18" })).status, 200);
    const second = (await paymentScreen(flow, player("overdue")))?.second;
    assert.deepEqual(second?.banks, await expected("overdue", [125000 - 50000]));
  } finally { await proxy.dispose(); }
});

test("round 3 item 6: a bank part recorded after the card request's read still refuses it (the insert re-checks)", async () => {
  const { proxy, database, flow } = await setupDb(["awaiting_payment"]);
  try {
    const id = sub("awaiting_payment");
    const racing: FlowDeps = { ...flow, database: hooked(database, (sql, real) => !(sql.startsWith("SELECT 1 FROM plan_payments") && sql.includes("method = 'bank_transfer'")) ? real
      : { bind: (...values: unknown[]) => ({ first: async () => {
        const found = await real.bind(...values).first();
        await database.prepare("INSERT INTO plan_payments(id, submission_id, seq, method, amount_minor, received_on, recorded_at, created_at) VALUES ('late-bank', ?, 1, 'bank_transfer', 50000, '2026-11-18', '2026-11-18T00:00:00Z', '2026-11-18T00:00:00Z')").bind(id).run();
        return found;
      } }) } as unknown as D1PreparedStatement) };
    const response = await quietly(() => requestCard(jsonRequest("/api/player/payment/card", { reason: "fees", tickTerms: true, tickCardholder: true }), racing, player("awaiting_payment")));
    assert.equal(response.status, 409);
    assert.equal(await database.prepare("SELECT 1 FROM card_requests WHERE submission_id = ?").bind(id).first(), null);
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(id).first<{ status: string }>())?.status, "awaiting_payment");
  } finally { await proxy.dispose(); }
});

test("round 3 item 7: after a second-payment void only the overdue flag reopens; reminders and flags already sent are not sent again", async () => {
  const { proxy, database, flow, act, count } = await setupDb(["overdue"]);
  try {
    const id = sub("overdue");
    await quietly(() => runPaymentJobs(flow));
    const flags = await count("overdue", "flag_raised"), reminders = await count("overdue", "reminder_sent");
    assert.equal((await act("overdue", { action: "record_payment", seq: 2, method: "bank_transfer", amount: "1250", receivedOn: "2026-11-18" })).status, 200);
    const part = (await database.prepare("SELECT id FROM plan_payments WHERE submission_id = ? AND seq = 2").bind(id).first<{ id: string }>())!.id;
    assert.equal((await act("overdue", { action: "void_payment", paymentId: part, reason: "Wrong player" })).status, 200);
    assert.equal(await planCol(database, id, "overdue_cleared_at"), null);
    assert.equal(await count("overdue", "overdue_reopened"), 1);
    const again = await quietly(() => runPaymentJobs(flow));
    assert.equal(again.overdue, 0); assert.equal(again.secondReminders, 0);
    assert.equal(await count("overdue", "flag_raised"), flags);
    assert.equal(await count("overdue", "reminder_sent"), reminders);
  } finally { await proxy.dispose(); }
});
