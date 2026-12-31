import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { activatePlan, paymentScreen, planAction, planReview, uploadProof, welcome } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { resetFieldCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { PaymentScreenView } from "../src/components/payment-screen";
import { payerReminderMail, staffFlagMail } from "../src/lib/payment-flow-mail";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";
import { receiptFile } from "./onboarding-fixtures";
import { TERMS_VERSION } from "../src/lib/payment-plan";

/*
 * Plan 0108, review fixes round 6 of PR #150 (items 1 to 7), against a local D1 with a recording mailer and no network.
 */
Object.assign(globalThis, { React });
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), MIN = 60_000, HOUR = 60 * MIN;
const LORE = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
const player = (state: SeedState) => ({ id: `seed-pay-${state}`, role: "player", status: "active" });
const sub = seedSubmissionId;
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const jsonRequest = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error, warn = console.warn; console.log = console.error = console.warn = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; console.warn = warn; } };
async function proofRequest() {
  const file = receiptFile(), form = new FormData(); form.set("proof", file, file.name); form.set("terms", TERMS_VERSION);
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  return new Request(`${ORIGIN}/api/player/payment/proof`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } });
}
const downGhl: GhlConfig = { token: "t", locationId: "L", contactType: "customer", fetchImpl: (async () => new Response("down", { status: 500 })) as typeof fetch, baseUrl: "http://127.0.0.1:9" };

async function setupDb(states: readonly SeedState[]) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)").run();
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const state of states) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-30" }));
  let clock = NOW;
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock };
  const act = (state: SeedState, body: unknown) => planAction(jsonRequest(`/api/approvals/${sub(state)}/plan`, body), flow, LORE, sub(state));
  const count = async (state: SeedState, kind: string) => (await database.prepare("SELECT COUNT(*) AS n FROM plan_events WHERE submission_id = ? AND kind = ?").bind(sub(state), kind).first<{ n: number }>())?.n ?? 0;
  const col = async (state: SeedState, column: string) => (await database.prepare(`SELECT ${column} AS v FROM payment_plans WHERE submission_id = ?`).bind(sub(state)).first<{ v: string | number | null }>())?.v ?? null;
  const key = async (name: string) => await database.prepare("SELECT completed_at FROM scheduled_sends WHERE key = ?").bind(name).first<{ completed_at: string | null }>();
  const status = async (state: SeedState) => (await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(sub(state)).first<{ status: string }>())?.status;
  return { ...opened, sent, flow, act, count, col, key, status, setClock: (ms: number) => { clock = ms; } };
}
const resetActivation = (database: D1Database, id: string) => database.prepare("UPDATE payment_plans SET activated_at = NULL, letter_sent_at = NULL, invite_sent_at = NULL, created_at = '2026-11-01T00:00:00Z' WHERE submission_id = ?").bind(id).run();
const resetWelcome = (database: D1Database, id: string) => database.prepare("UPDATE payment_plans SET welcome_sent_at = NULL, funds_received_at = '2026-11-15T00:00:00Z' WHERE submission_id = ?").bind(id).run();

test("round 6 item 1: without a mailer in production the invite, letter and welcome steps fail and are retried; the non-production skip still completes", async () => {
  const { proxy, database, flow, key, col, count } = await setupDb(["awaiting_payment", "funds_received"]);
  try {
    const id = sub("awaiting_payment"), paid = sub("funds_received");
    await resetActivation(database, id);
    await database.prepare("UPDATE account SET status = 'invited' WHERE id = ?").bind(player("awaiting_payment").id).run();
    const noMail: FlowDeps = { ...flow, mailer: undefined };
    assert.equal(await quietly(() => activatePlan(noMail, id)), "failed");
    assert.equal(await col("awaiting_payment", "activated_at"), null);
    assert.equal(await key(`activation:letter:${id}`), null, "letter released");
    assert.ok(await count("awaiting_payment", "email_failed") >= 1);
    assert.equal(await quietly(() => activatePlan(flow, id)), "activated", "the retry with a mailer finishes it");
    await resetWelcome(database, paid);
    assert.equal(await quietly(() => welcome(noMail, paid)), false);
    assert.equal(await key(`welcome:youre_in:${paid}`), null);
    assert.equal(await quietly(() => welcome(flow, paid)), true);
    // Staging: the mail guard's skip is on purpose and completes.
    await resetActivation(database, id);
    await database.prepare("DELETE FROM scheduled_sends").run();
    assert.equal(await quietly(() => activatePlan({ ...flow, environment: "staging", testRecipients: ["delivered@resend.dev"] }, id)), "activated");
  } finally { await proxy.dispose(); }
});

test("round 6 item 2: the expiry reminder and the closer flag name the date or say today, never tomorrow", async () => {
  const base = { to: "p@example.test", kind: "expiry" as const, playerName: "Pia", payer: true, amount: "€1,250", date: "2026-11-18", baseUrl: ORIGIN };
  const sameDay = payerReminderMail({ ...base, today: "2026-11-18" }), dayBefore = payerReminderMail({ ...base, today: "2026-11-17" });
  // Issue #337 (design 24): one subject; the body keeps the date or "today" ("held until the end of ...").
  assert.equal(sameDay.subject, "Your FUTXPERFORM offer ends soon"); assert.equal(dayBefore.subject, "Your FUTXPERFORM offer ends soon");
  assert.ok(sameDay.text.includes("Pia's place on the") === false && sameDay.text.includes("Pia's place is held until the end of today, 18/11/2026."));
  assert.ok(dayBefore.text.includes("Pia's place is held until the end of 18/11/2026."));
  for (const mail of [sameDay, dayBefore, payerReminderMail(base)]) assert.ok(!/tomorrow/i.test(`${mail.subject}\n${mail.text}`));
  const flag = staffFlagMail({ to: "c@example.test", kind: "closer", playerName: "Pia", reviewUrl: `${ORIGIN}/approvals/x`, expiry: { date: "2026-11-18", today: "2026-11-18" } });
  assert.ok(flag.text.includes("end of today, 18/11/2026"));
  assert.ok(!/tomorrow/i.test(staffFlagMail({ to: "c@example.test", kind: "closer", playerName: "Pia", reviewUrl: `${ORIGIN}/approvals/x` }).text));

  // Through the job: run on the expiry date itself (UTC 02:00) the reminder says today.
  const { proxy, database, sent, flow } = await setupDb(["awaiting_payment"]);
  try {
    await database.prepare("UPDATE payment_plans SET offer_expires_on = '2026-11-18' WHERE submission_id = ?").bind(sub("awaiting_payment")).run();
    await quietly(() => runPaymentJobs(flow));
    const reminder = sent.find(mail => /offer ends/.test(mail.subject));
    assert.equal(reminder?.subject, "Your FUTXPERFORM offer ends soon");
    assert.match(reminder!.text, /held until the end of today, 18\/11\/2026\./);
    const notice = await database.prepare("SELECT body FROM notifications WHERE kind = 'payment_flag_closer'").first<{ body: string }>();
    if (notice) assert.ok(notice.body.includes("today, 18/11/2026"));
  } finally { await proxy.dispose(); }
});

test("round 6 item 3: a rejected top-up proof shows the reason beside the replacement upload, not \"we're verifying\"", async () => {
  const { proxy, flow, act, database } = await setupDb(["proof_uploaded"]);
  try {
    const id = sub("proof_uploaded"), payer = player("proof_uploaded");
    await paymentScreen(flow, payer);
    assert.equal((await act("proof_uploaded", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "500", receivedOn: "2026-11-18" })).status, 200);
    assert.equal((await quietly(async () => uploadProof(await proofRequest(), flow, payer))).status, 200);
    const topUp = (await database.prepare("SELECT id FROM plan_payments WHERE submission_id = ? AND recorded_at IS NULL AND rejected_at IS NULL").bind(id).first<{ id: string }>())!.id;
    assert.equal((await act("proof_uploaded", { action: "reject_proof", paymentId: topUp, reason: "Blurry receipt" })).status, 200);
    const html = renderToStaticMarkup(createElement(PaymentScreenView, { screen: (await paymentScreen(flow, payer))!, playerName: "Pay" }));
    assert.ok(html.includes("Blurry receipt"));
    assert.ok(html.includes("Pay the rest"));
    assert.ok(!html.includes("we&#x27;re verifying") && !html.includes("we're verifying"));
    assert.ok(html.indexOf("Blurry receipt") < html.indexOf("Upload"), "the reason sits above the replacement upload");
  } finally { await proxy.dispose(); }
});

test("round 6 item 4: the second due date counts from the valid recorded parts once the first amount is covered, and clears on a void", async () => {
  const { proxy, database, flow, act, col } = await setupDb(["awaiting_payment_split"]);
  try {
    const id = sub("awaiting_payment_split"), payer = player("awaiting_payment_split");
    await database.prepare("UPDATE payment_plans SET split_due_date = NULL, first_funds_on = NULL WHERE submission_id = ?").bind(id).run();
    await paymentScreen(flow, payer);
    assert.equal((await quietly(async () => uploadProof(await proofRequest(), flow, payer))).status, 200);
    const first = Number(await col("awaiting_payment_split", "split_first_minor"));
    assert.equal((await act("awaiting_payment_split", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "100", receivedOn: "2026-11-10" })).status, 200);
    assert.equal(await col("awaiting_payment_split", "first_funds_on"), null, "short: not yet");
    assert.equal((await act("awaiting_payment_split", { action: "record_payment", seq: 1, method: "bank_transfer", amount: String((first - 10000) / 100), receivedOn: "2026-11-12" })).status, 200);
    assert.equal(await col("awaiting_payment_split", "first_funds_on"), "2026-11-10", "earliest valid part");
    assert.ok((await paymentScreen(flow, payer))?.split?.secondText.includes("22/12/2026"));
    // Void the earliest part: short again, the date clears.
    const early = (await database.prepare("SELECT id FROM plan_payments WHERE submission_id = ? AND received_on = '2026-11-10'").bind(id).first<{ id: string }>())!.id;
    assert.equal((await act("awaiting_payment_split", { action: "void_payment", paymentId: early, reason: "Typo" })).status, 200);
    assert.equal(await col("awaiting_payment_split", "first_funds_on"), null);
    // Recorded again with a later date: the date follows the valid parts.
    assert.equal((await act("awaiting_payment_split", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "100", receivedOn: "2026-11-14" })).status, 200);
    assert.equal(await col("awaiting_payment_split", "first_funds_on"), "2026-11-12");
  } finally { await proxy.dispose(); }
});

test("round 6 item 5, issue #155: a no_contact failure is not counted toward the attempts; after 24 hours the WhatsApp alone is given up and the setup completes", async () => {
  const { proxy, database, flow, col, setClock } = await setupDb(["awaiting_payment"]);
  try {
    resetFieldCache();
    const id = sub("awaiting_payment"), down: FlowDeps = { ...flow, ghl: async () => downGhl };
    await resetActivation(database, id);
    await database.prepare("UPDATE payment_plans SET created_at = ? WHERE submission_id = ?").bind(new Date(NOW - HOUR).toISOString(), id).run();
    await database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = NULL WHERE id = ?").bind(id).run();
    for (let attempt = 0; attempt < 6; attempt++) await quietly(() => runPaymentJobs(down));
    assert.equal(await col("awaiting_payment", "activation_attempts"), 0, "no_contact tries are not counted");
    assert.equal(await col("awaiting_payment", "activation_failed_at"), null);
    // After a day still without a contact (round 7, item 3: counted from the first no_contact try). Issue #155, item 2: only the WhatsApp step is open, so it closes as given up
    // (reason no_contact) and the setup completes: no activation failure, no reviewer notice.
    setClock(NOW + 25 * HOUR);
    await quietly(() => runPaymentJobs(down));
    assert.equal(await col("awaiting_payment", "activation_failed_at"), null);
    assert.ok(await col("awaiting_payment", "activated_at"), "the setup completes");
    const given = await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = 'whatsapp_given_up'").bind(id).all<{ detail_json: string }>();
    assert.deepEqual(given.results.map(row => JSON.parse(row.detail_json)), [{ template: "acceptance_letter", reason: "no_contact" }]);
    assert.equal(await database.prepare("SELECT 1 FROM notifications WHERE kind = 'payment_activation_failed'").first(), null);
  } finally { await proxy.dispose(); }
});

test("round 6 item 6: once Funds received is set the letter steps complete as skipped and no letter goes out", async () => {
  const { proxy, database, sent, flow, key, count } = await setupDb(["funds_received"]);
  try {
    const id = sub("funds_received");
    await resetActivation(database, id);
    assert.equal(await quietly(() => activatePlan(flow, id)), "activated");
    assert.equal(sent.filter(mail => mail.attachments?.length).length, 0, "no Acceptance Letter");
    assert.ok((await key(`activation:letter:${id}`))?.completed_at);
    assert.ok((await key(`activation:whatsapp_letter:${id}`))?.completed_at);
    assert.ok(await count("funds_received", "letter_skipped") >= 2);
    assert.equal(await count("funds_received", "letter_generated"), 0);
  } finally { await proxy.dispose(); }
});

test("round 6 item 7: voiding the only recorded part with no proof waiting goes back to Awaiting payment; upload and card open again", async () => {
  const { proxy, database, flow, act, status } = await setupDb(["proof_uploaded"]);
  try {
    const id = sub("proof_uploaded"), payer = player("proof_uploaded");
    await paymentScreen(flow, payer);
    // The seeded proof is recorded short, so nothing waits.
    assert.equal((await act("proof_uploaded", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "500", receivedOn: "2026-11-18" })).status, 200);
    const part = (await database.prepare("SELECT id FROM plan_payments WHERE submission_id = ? AND recorded_at IS NOT NULL").bind(id).first<{ id: string }>())!.id;
    assert.equal((await act("proof_uploaded", { action: "void_payment", paymentId: part, reason: "Wrong player" })).status, 200);
    assert.equal(await status("proof_uploaded"), "awaiting_payment");
    const screen = await paymentScreen(flow, payer);
    assert.equal(screen?.canUpload, true);
    assert.equal((await planReview(database, id, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))?.canIssueCardLink, true, "nothing paid or waiting: staff may issue a card link again");
  } finally { await proxy.dispose(); }
});

test("round 6 item 7: a void that leaves a proof waiting keeps Proof uploaded", async () => {
  const { proxy, database, flow, act, status } = await setupDb(["proof_uploaded"]);
  try {
    const id = sub("proof_uploaded"), payer = player("proof_uploaded");
    await paymentScreen(flow, payer);
    assert.equal((await act("proof_uploaded", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "500", receivedOn: "2026-11-18" })).status, 200);
    assert.equal((await quietly(async () => uploadProof(await proofRequest(), flow, payer))).status, 200);
    const part = (await database.prepare("SELECT id FROM plan_payments WHERE submission_id = ? AND recorded_at IS NOT NULL").bind(id).first<{ id: string }>())!.id;
    assert.equal((await act("proof_uploaded", { action: "void_payment", paymentId: part, reason: "Typo" })).status, 200);
    assert.equal(await status("proof_uploaded"), "proof_uploaded");
  } finally { await proxy.dispose(); }
});
