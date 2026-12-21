import assert from "node:assert/strict";
import test from "node:test";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { activatePlan, evidenceRows, paymentScreen, planAction, planReview, requestCard } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { resendPlayerInvitation } from "../src/server/player-invite";
import { listCvQueue } from "../src/server/cv";
import { SETUP_INVITE_INTRO } from "../src/lib/payment-flow-mail";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";

/*
 * Plan 0108, review fixes round 2 of PR #150 (items 1 to 9), against a local D1 with a recording mailer and no network.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z");
const LORE = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
const ADA = { id: "admin-2", role: "admin", status: "active", mustChangePassword: false };
const player = (state: SeedState) => ({ id: `seed-pay-${state}`, role: "player", status: "active" });
const sub = seedSubmissionId;
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const jsonRequest = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
const codes = (responses: Response[]) => responses.map(response => response.status).sort();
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

test("round 2 item 1: activation is recoverable: a transient failure leaves it open, the retry and the job finish it, nothing is sent twice", async () => {
  const { proxy, database, sent, flow, plan } = await setupDb(["awaiting_payment"]);
  try {
    const id = sub("awaiting_payment");
    // Back to just before activation, with no account yet (the address moved away), so the account is made here.
    await database.batch([
      database.prepare("UPDATE payment_plans SET activated_at = NULL, letter_sent_at = NULL, invite_sent_at = NULL WHERE submission_id = ?").bind(id),
      database.prepare("UPDATE onboarding_submissions SET player_account_id = NULL WHERE id = ?").bind(id),
      database.prepare("UPDATE account SET email = 'moved@example.test' WHERE id = 'seed-pay-awaiting_payment'"),
    ]);
    let failId = true;
    const failing: FlowDeps = { ...flow, newId: () => { if (failId) { failId = false; throw new Error("transient"); } return crypto.randomUUID(); } };
    assert.equal(await quietly(() => activatePlan(failing, id)), "failed");
    assert.equal((await plan("awaiting_payment"))?.activated_at, null, "not marked done before the account exists");
    assert.equal(sent.length, 0);

    assert.equal(await quietly(() => activatePlan(failing, id)), "activated", "the retry finishes the setup");
    const linked = await database.prepare("SELECT a.status FROM onboarding_submissions s JOIN account a ON a.id = s.player_account_id WHERE s.id = ?").bind(id).first<{ status: string }>();
    assert.equal(linked?.status, "invited");
    const subjects = () => sent.map(mail => `${mail.to}|${mail.subject}`).sort();
    const first = subjects();
    assert.equal(first.length, 2, "the letter with the login (plan 0109), payer copy");
    assert.ok((await plan("awaiting_payment"))?.activated_at && (await plan("awaiting_payment"))?.letter_sent_at && (await plan("awaiting_payment"))?.invite_sent_at);
    assert.equal(await quietly(() => activatePlan(flow, id)), "done");
    assert.deepEqual(subjects(), first, "a repeat sends nothing");

    // A failure after every send (the final stamp): the next call stamps it and sends nothing again; the scheduled job retries such a plan.
    await database.prepare("UPDATE payment_plans SET activated_at = NULL WHERE submission_id = ?").bind(id).run();
    let failStamp = true;
    const stampFails: FlowDeps = { ...flow, database: hooked(database, (sql, real) => { if (failStamp && sql.includes("SET activated_at")) { failStamp = false; throw new Error("transient"); } return real; }) };
    assert.equal(await quietly(() => activatePlan(stampFails, id)), "failed");
    assert.equal((await plan("awaiting_payment"))?.activated_at, null);
    const counts = await quietly(() => runPaymentJobs(flow));
    assert.equal(counts.activations, 1);
    assert.ok((await plan("awaiting_payment"))?.activated_at);
    assert.deepEqual(subjects(), first, "the job's retry sent nothing twice");

    // A mailer failure on the letter releases its key: the retry sends it.
    await database.prepare("UPDATE payment_plans SET activated_at = NULL WHERE submission_id = ?").bind(id).run();
    await database.prepare("DELETE FROM scheduled_sends WHERE key = ?").bind(`activation:letter:${id}`).run();
    let mailFails = true;
    const flaky: FlowDeps = { ...flow, mailer: async mail => { if (mailFails && mail.to === "pay-awaiting-payment@example.test") { mailFails = false; throw new Error("mail down"); } sent.push(mail); } };
    assert.equal(await quietly(() => activatePlan(flaky, id)), "failed");
    assert.equal(await quietly(() => activatePlan(flaky, id)), "activated");
    assert.equal(sent.filter(mail => mail.to === "pay-awaiting-payment@example.test" && mail.attachments?.length).length, 2, "the letter once before, once on the retry");
  } finally { await proxy.dispose(); }
});

test("round 2 item 2: recorded money cannot be rejected; Void recorded part corrects it (reviewer only, once, with evidence); a first payment after Funds received is refused", async () => {
  const { proxy, database, act, count, flow } = await setupDb(["proof_uploaded", "overdue"]);
  try {
    const proof = "seed-pp-proof-uploaded-1";
    assert.equal((await act("proof_uploaded", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "250", receivedOn: "2026-11-18" })).status, 200, "a mistyped amount");
    assert.equal((await act("proof_uploaded", { action: "reject_proof", paymentId: proof, reason: "No" })).status, 409, "recorded: not rejectable");
    assert.equal(await count("proof_uploaded", "proof_rejected"), 0);
    assert.equal((await act("proof_uploaded", { action: "void_payment", paymentId: proof, reason: "Typed 250, was 2500" }, ADA)).status, 403);
    assert.deepEqual(codes(await Promise.all([1, 2].map(() => act("proof_uploaded", { action: "void_payment", paymentId: proof, reason: "Typed 250, was 2500" })))), [200, 409]);
    assert.equal(await count("proof_uploaded", "payment_voided"), 1);
    const review = await planReview(database, sub("proof_uploaded"), { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() });
    assert.equal(review?.payments[0].voidReason, "Typed 250, was 2500"); assert.ok(review?.payments[0].voidedAt); assert.equal(review?.amountStillDue, null);
    // Round 6, item 7: the only part voided and no proof waiting: back to Awaiting payment. The player sends the proof again (stored directly here), then the right amount is recorded.
    assert.equal(review?.status, "awaiting_payment");
    await database.batch([
      database.prepare("INSERT INTO plan_payments(id, submission_id, seq, file_key, file_type, file_size, uploaded_at, created_at) VALUES ('p-again', ?, 1, 'k', 'application/pdf', 10, ?, ?)").bind(sub("proof_uploaded"), new Date(NOW).toISOString(), new Date(NOW).toISOString()),
      database.prepare("UPDATE onboarding_submissions SET status = 'proof_uploaded', version = version + 1 WHERE id = ?").bind(sub("proof_uploaded")),
    ]);
    assert.equal((await act("proof_uploaded", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "2500", receivedOn: "2026-11-18" })).status, 200, "the right amount, a new part");
    assert.equal((await act("proof_uploaded", { action: "funds_received" })).status, 200);
    const part = (await database.prepare("SELECT id FROM plan_payments WHERE submission_id = ? AND rejected_at IS NULL").bind(sub("proof_uploaded")).first<{ id: string }>())!.id;
    const refused = await act("proof_uploaded", { action: "void_payment", paymentId: part, reason: "x" });
    assert.equal(refused.status, 409); assert.match((await refused.json() as { error: string }).error, /Funds received is ticked/);

    // Second payment: recorded in full clears the overdue flag; voiding it opens the flag again and the payment is due again.
    await quietly(() => runPaymentJobs(flow));
    assert.ok((await database.prepare("SELECT overdue_flag_at FROM payment_plans WHERE submission_id = ?").bind(sub("overdue")).first<{ overdue_flag_at: string | null }>())?.overdue_flag_at);
    assert.equal((await act("overdue", { action: "record_payment", seq: 2, method: "bank_transfer", amount: "1250", receivedOn: "2026-11-18" })).status, 200);
    const second = (await database.prepare("SELECT id FROM plan_payments WHERE submission_id = ? AND seq = 2").bind(sub("overdue")).first<{ id: string }>())!.id;
    assert.equal((await act("overdue", { action: "void_payment", paymentId: second, reason: "Wrong player" })).status, 200);
    assert.equal((await database.prepare("SELECT overdue_cleared_at FROM payment_plans WHERE submission_id = ?").bind(sub("overdue")).first<{ overdue_cleared_at: string | null }>())?.overdue_cleared_at, null);
    assert.equal(await count("overdue", "overdue_reopened"), 1);
    const screen = await paymentScreen(flow, player("overdue"));
    assert.equal(screen?.second?.recorded, false); assert.equal(screen?.second?.canUpload, true); assert.equal(screen?.second?.rejection, null, "a void is not shown as a rejection");
  } finally { await proxy.dispose(); }
});

test("round 2 item 3: the overdue stamp re-checks the balance, so a payment recorded after the job read the row is never flagged", async () => {
  const { proxy, database, flow } = await setupDb(["overdue"]);
  try {
    const id = sub("overdue");
    const pay = () => database.prepare("INSERT INTO plan_payments(id, submission_id, seq, method, amount_minor, received_on, recorded_at, created_at) VALUES ('late-pay', ?, 2, 'bank_transfer', 125000, '2026-11-18', ?, ?)")
      .bind(id, new Date(NOW).toISOString(), new Date(NOW).toISOString()).run();
    const racing: FlowDeps = { ...flow, database: hooked(database, (sql, real) => !sql.includes("SET overdue_flag_at") ? real
      : { bind: (...values: unknown[]) => ({ run: async () => { await pay(); return real.bind(...values).run(); } }) } as unknown as D1PreparedStatement) };
    const counts = await quietly(() => runPaymentJobs(racing));
    assert.equal(counts.overdue, 0);
    assert.equal((await database.prepare("SELECT overdue_flag_at FROM payment_plans WHERE submission_id = ?").bind(id).first<{ overdue_flag_at: string | null }>())?.overdue_flag_at, null);
    assert.equal(await database.prepare("SELECT 1 FROM scheduled_sends WHERE key LIKE 'flag:overdue:%'").first(), null);
  } finally { await proxy.dispose(); }
});

test("round 2 item 4: the second due date counts from the earliest funds date of the first payment", async () => {
  const { proxy, act, plan } = await setupDb(["proof_uploaded"]);
  try {
    assert.equal((await act("proof_uploaded", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "500", receivedOn: "2026-11-18" })).status, 200);
    assert.equal((await act("proof_uploaded", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "2000", receivedOn: "2026-11-10" })).status, 200);
    assert.equal((await act("proof_uploaded", { action: "funds_received" })).status, 200);
    assert.equal((await plan("proof_uploaded"))?.first_funds_on, "2026-11-10");
  } finally { await proxy.dispose(); }
});

test("round 2 item 5: a resent set-password email for a new-flow player uses the setup wording; a legacy player keeps the approval wording", async () => {
  const { proxy, database } = await setupDb(["awaiting_payment"]);
  try {
    const mails: Mail[] = [];
    const deps = { database, mailer: async (mail: Mail) => { mails.push(mail); }, environment: "production" as const, testRecipients: [], baseUrl: ORIGIN };
    await database.prepare("UPDATE account SET status = 'invited' WHERE id = 'seed-pay-awaiting_payment'").run();
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('legacy','Leg Acy','legacy@example.test','player','invited',0)").run();
    assert.equal(await quietly(() => resendPlayerInvitation(deps, "seed-pay-awaiting_payment")), "sent");
    assert.equal(await quietly(() => resendPlayerInvitation(deps, "legacy")), "sent");
    assert.ok(mails[0].text.includes(SETUP_INVITE_INTRO)); assert.ok(!/registration is approved/i.test(mails[0].text + mails[0].html));
    assert.ok(mails[1].text.includes("Your FUTXPERFORM registration is approved."));
  } finally { await proxy.dispose(); }
});

test("round 2 item 6: the evidence export holds the player-visible CV and video messages with text, actor and time", async () => {
  const { proxy, database } = await setupDb(["funds_received"]);
  try {
    const contact = seedContactId("funds_received");
    await database.batch([
      database.prepare("INSERT INTO player_cv_events(contact_id, actor_account_id, from_status, to_status, note, created_at) VALUES (?, 'lore', 'own_check', 'own_failed', 'Your CV photo is too small.', '2026-11-18T03:00:00Z')").bind(contact),
      database.prepare("INSERT INTO player_cv_events(contact_id, actor_account_id, from_status, to_status, note, created_at) VALUES (?, 'lore', 'ready_for_player', 'revision_requested', 'Change my club name.', '2026-11-18T04:00:00Z')").bind(contact),
      database.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES ('vid-1', ?, 'Pay', 'files_missing', '2026-11-18', '2026-11-18')").bind(contact),
      database.prepare("INSERT INTO player_video_events(id, video_id, actor_id, from_status, to_status, note, created_at) VALUES ('ve-1', 'vid-1', 'lore', 'admin_review', 'files_missing', 'Second photo is blurred.', '2026-11-18T05:00:00Z')"),
      database.prepare("INSERT INTO player_video_events(id, video_id, actor_id, from_status, to_status, note, created_at) VALUES ('ve-2', 'vid-1', 'lore', 'player_review', 'revision', 'Cut the first clip.', '2026-11-18T06:00:00Z')"),
    ]);
    const rows = (await evidenceRows(database, sub("funds_received")))!;
    const pick = (kind: string) => rows.find(row => row.kind === kind);
    assert.deepEqual(pick("cv_own_failed"), { at: "2026-11-18T03:00:00Z", kind: "cv_own_failed", actor: "Lore", detail: "Your CV photo is too small.", source: "cv" });
    assert.equal(pick("cv_revision_requested")?.detail, "Change my club name.");
    assert.equal(pick("video_files_missing")?.detail, "Second photo is blurred."); assert.equal(pick("video_files_missing")?.actor, "Lore");
    assert.equal(pick("video_revision")?.detail, "Cut the first clip.");
  } finally { await proxy.dispose(); }
});

test("round 2 item 7: only the newest registration holds a player: an old rejected one does not hide a player who is in", async () => {
  const { proxy, database } = await setupDb(["funds_received", "proof_uploaded"]);
  try {
    await database.prepare(`INSERT INTO onboarding_submissions (id, created_at, submitted_at, updated_at, player_email, answers_json, files_json, status, version, submitted_by_email, player_account_id, flow_version)
      VALUES ('old-rejected', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 'old@example.test', '{}', '[]', 'rejected', 1, 'seed', 'seed-pay-funds_received', 2)`).run();
    const cv = (contact: string, account: string) => database.prepare("INSERT INTO player_cvs(contact_id, player_account_id, player_name, source, status, created_at, updated_at) VALUES (?, ?, 'P', 'own', 'own_check', '2026-11-01', '2026-11-01')").bind(contact, account).run();
    await cv("c-in", "seed-pay-funds_received");
    await cv("c-held", "seed-pay-proof_uploaded");
    // Issue #366: a Proof uploaded player is held only until the invoice details are in.
    await database.prepare("DELETE FROM invoice_details WHERE submission_id = 'seed-sub-proof-uploaded'").run();
    const queue = (await listCvQueue(database)).map(row => row.contactId);
    assert.ok(queue.includes("c-in"), "the newest registration is Funds received");
    assert.ok(!queue.includes("c-held"), "a newest registration whose work is not open still holds");
  } finally { await proxy.dispose(); }
});

test("round 2 item 8: approve_split and proof_checked check the status and write the change and its evidence once", async () => {
  const { proxy, database, act, count } = await setupDb(["awaiting_payment_split", "proof_uploaded", "second_proof_uploaded"]);
  try {
    await database.prepare("UPDATE payment_plans SET split_custom = 1, activated_at = NULL WHERE submission_id IN (?, ?)").bind(sub("awaiting_payment_split"), sub("proof_uploaded")).run();
    assert.equal((await act("proof_uploaded", { action: "approve_split" })).status, 409, "not Awaiting payment");
    assert.equal(await count("proof_uploaded", "split_approved"), 0);
    assert.deepEqual(codes(await quietly(() => Promise.all([1, 2].map(() => act("awaiting_payment_split", { action: "approve_split" }))))), [200, 409]);
    assert.equal(await count("awaiting_payment_split", "split_approved"), 1);

    const proof = "seed-pp-proof-uploaded-1";
    await database.prepare("UPDATE onboarding_submissions SET status = 'awaiting_payment' WHERE id = ?").bind(sub("proof_uploaded")).run();
    assert.equal((await act("proof_uploaded", { action: "proof_checked", paymentId: proof })).status, 409, "a first proof only at Proof uploaded");
    await database.prepare("UPDATE onboarding_submissions SET status = 'proof_uploaded' WHERE id = ?").bind(sub("proof_uploaded")).run();
    assert.deepEqual(codes(await Promise.all([1, 2].map(() => act("proof_uploaded", { action: "proof_checked", paymentId: proof })))), [200, 409]);
    assert.equal(await count("proof_uploaded", "proof_checked"), 1);
    assert.equal((await act("second_proof_uploaded", { action: "proof_checked", paymentId: "seed-pp-second-proof-uploaded-2" })).status, 200, "a second proof at Funds received");
  } finally { await proxy.dispose(); }
});

test("round 2 item 9: in Card link sent only card parts count; a card request is refused once a bank part is recorded", async () => {
  const { proxy, database, act, flow } = await setupDb(["card_link_sent", "awaiting_payment"]);
  try {
    const bank = (id: string, state: SeedState, amount: number) => database.prepare("INSERT INTO plan_payments(id, submission_id, seq, method, amount_minor, received_on, recorded_at, created_at) VALUES (?, ?, 1, 'bank_transfer', ?, '2026-11-17', '2026-11-17T00:00:00Z', '2026-11-17T00:00:00Z')")
      .bind(id, sub(state), amount).run();
    await bank("bank-1", "card_link_sent", 263000);
    assert.equal((await act("card_link_sent", { action: "record_payment", seq: 1, method: "card", amount: "100", receivedOn: "2026-11-18", shopifyOrder: "#9" })).status, 200, "the bank part does not cover the card payment");
    const short = await act("card_link_sent", { action: "funds_received" });
    assert.equal(short.status, 409); assert.match((await short.json() as { error: string }).error, /short/);
    assert.equal((await planReview(database, sub("card_link_sent"), { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))?.canFundsReceived, false);

    await bank("bank-2", "awaiting_payment", 50000);
    // Issue #180: the player card API is closed (410), and a funds reviewer cannot issue a card link once a bank part is recorded.
    const refused = await requestCard(jsonRequest("/api/player/payment/card", { reason: "fees", tickTerms: true, tickCardholder: true }), flow, player("awaiting_payment"));
    assert.equal(refused.status, 410);
    assert.equal((await act("awaiting_payment", { action: "issue_card_link", invoiceUrl: "https://fxp.myshopify.com/invoices/x", reason: "Agreed" })).status, 409);
  } finally { await proxy.dispose(); }
});
