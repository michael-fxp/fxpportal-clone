import assert from "node:assert/strict";
import test from "node:test";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { canSetFundsReviewer, paymentScreen, planAction, planReview, setFundsReviewer, uploadProof } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { bootstrapFundsReviewerSql, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { listCvQueue } from "../src/server/cv";
import { listApprovals } from "../src/server/player-approvals";
import { getCloserPlayer, listCloserPlayers } from "../src/server/closers";
import { completePlayerTask, playerTasks } from "../src/server/player-tasks";
import { REDACTED_LINK, logPlayerMail, redactMailText, withMailEvidence } from "../src/server/player-mail-evidence";
import { PLAYER_RULES, RULES_VERSION } from "../src/lib/player-tasks";
import { onboardingPhase, playerWizardSteps, wizardSteps } from "../src/lib/player-wizard";
import { cvFailedMail } from "../src/lib/cv-mail";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";
import { receiptFile, seedOldCardRequest } from "./onboarding-fixtures";
import { TERMS_VERSION } from "../src/lib/payment-plan";

/*
 * Plan 0108, the review fixes of PR #150, against a local D1 with a recording mailer and no network: the funds reviewer permission (1), a short second payment (2), concurrent card
 * actions (3), evidence only for the change that happened (4), no return to bank transfer after a card payment (5), no overwrite of a recorded payment (6), the board filter with a
 * NULL contact (7), the Payments to check tab (8), closer tabs and money (9), Steps 1 to 5 (10) and the email evidence (11).
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), DAY = 86_400_000;
const LORE = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
const ADA = { id: "admin-2", role: "admin", status: "active", mustChangePassword: false };
const player = (state: SeedState) => ({ id: `seed-pay-${state}`, role: "player", status: "active" });
const sub = seedSubmissionId;
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const jsonRequest = (path: string, body: unknown, method = "POST") => new Request(`${ORIGIN}${path}`, { method, headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
async function proofRequest() {
  const file = receiptFile(), form = new FormData(); form.set("proof", file, file.name); form.set("terms", TERMS_VERSION);
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  return new Request(`${ORIGIN}/api/player/payment/proof`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } });
}
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };

async function setupDb(states: readonly SeedState[]) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('admin-2','Ada','ada@example.test','admin','active',1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('admin-3','Ben','ben@example.test','admin','active',1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('cl','Cleo','cleo@example.test','closer','active',1)"),
  ]);
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const state of states) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-30", closerEmail: "cleo@example.test" }));
  let clock = NOW;
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock };
  const act = (state: SeedState, body: unknown, user = LORE) => planAction(jsonRequest(`/api/approvals/${sub(state)}/plan`, body), flow, user, sub(state));
  const status = async (state: SeedState) => (await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(sub(state)).first<{ status: string }>())?.status;
  const count = async (state: SeedState, kind: string) => (await database.prepare("SELECT COUNT(*) AS n FROM plan_events WHERE submission_id = ? AND kind = ?").bind(sub(state), kind).first<{ n: number }>())?.n ?? 0;
  return { ...opened, sent, flow, act, status, count, jobs: () => quietly(() => runPaymentJobs(flow)), setClock: (ms: number) => { clock = ms; } };
}
const codes = (responses: Response[]) => responses.map(response => response.status).sort();

test("item 1: only another funds reviewer grants or removes the flag; nobody changes their own; the first one comes from the bootstrap", async () => {
  const { proxy, database } = await setupDb([]);
  try {
    const put = (id: string, enabled: boolean) => jsonRequest(`/api/users/${id}/funds-reviewer`, { enabled }, "PUT");
    const flag = async (id: string) => (await database.prepare("SELECT is_funds_reviewer AS f FROM account WHERE id = ?").bind(id).first<{ f: number }>())?.f;
    assert.equal((await setFundsReviewer(put("admin-2", true), database, ADA, "admin-2")).status, 403, "an admin cannot grant it to themselves");
    assert.equal((await setFundsReviewer(put("admin-3", true), database, ADA, "admin-3")).status, 403, "an admin who is not a reviewer cannot grant it");
    assert.equal((await setFundsReviewer(put("lore", false), database, LORE, "lore")).status, 403, "a reviewer cannot change their own flag");
    assert.equal(await flag("lore"), 1); assert.equal(await flag("admin-3"), 0);
    assert.equal((await setFundsReviewer(put("admin-3", true), database, LORE, "admin-3")).status, 200);
    assert.equal(await flag("admin-3"), 1);
    assert.equal((await setFundsReviewer(put("cl", true), database, LORE, "cl")).status, 409, "only an active admin can hold it");
    assert.equal(await canSetFundsReviewer(database, "lore", "lore"), false); assert.equal(await canSetFundsReviewer(database, "lore", "admin-2"), true); assert.equal(await canSetFundsReviewer(database, "admin-2", "lore"), false);

    // The bootstrap: only while no active funds reviewer exists, and only for an active admin.
    await database.prepare("UPDATE account SET is_funds_reviewer = 0").run();
    assert.equal((await database.prepare(bootstrapFundsReviewerSql("cleo@example.test")).run()).meta.changes, 0, "not a closer");
    assert.equal((await database.prepare(bootstrapFundsReviewerSql("ADA@example.test")).run()).meta.changes, 1);
    assert.equal((await database.prepare(bootstrapFundsReviewerSql("ben@example.test")).run()).meta.changes, 0, "a reviewer exists: no second bootstrap");
  } finally { await proxy.dispose(); }
});

test("item 2: a short second payment stays due: amount on the screen, reminders, overdue and 3-day funds flags go on, another proof is taken; recorded in full it clears", async () => {
  const { proxy, database, sent, act, jobs, setClock, flow } = await setupDb(["funds_received_split", "overdue", "second_proof_uploaded"]);
  try {
    // Short recording without a proof: €500.00 of €1,250.00.
    assert.equal((await act("funds_received_split", { action: "record_payment", seq: 2, method: "bank_transfer", amount: "500", receivedOn: "2026-11-18" })).status, 200);
    const screen = await paymentScreen(flow, player("funds_received_split"));
    // Issue #344, #594: "Balance due" shows on the player's screen once email 28 went (at once, over the tolerance). The scheduled due-date reminders are unchanged.
    assert.equal(screen?.second?.stillDue, "€750.00"); assert.equal(screen?.second?.recorded, false); assert.equal(screen?.second?.canUpload, true);
    assert.equal((await planReview(database, sub("funds_received_split"), { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))?.second?.stillDue, "€750.00");
    assert.equal((await act("overdue", { action: "record_payment", seq: 2, method: "bank_transfer", amount: "500", receivedOn: "2026-11-18" })).status, 200);
    // The pending second proof is recorded short.
    assert.equal((await act("second_proof_uploaded", { action: "record_payment", seq: 2, method: "bank_transfer", amount: "1000", receivedOn: "2026-11-18" })).status, 200);

    const counts = await jobs();
    // Issue #758: email 28 already went to this payer today (one second-payment email a day), so the 7-day reminder waits for the next day.
    assert.equal(counts.secondReminders, 0);
    assert.equal(counts.overdue, 1, "the short overdue payment is still flagged");
    setClock(NOW + DAY);
    const before = sent.length;
    assert.equal((await jobs()).secondReminders, 2, "the 7-day reminder still goes for the short payment, and the other short plan reaches its 7-day window");
    assert.ok(sent.slice(before).some(mail => mail.to === "payer@example.test" && /second FUTXPERFORM payment is due/.test(mail.subject) && mail.text.includes("€750.00")), "the reminder asks for the amount still due");
    setClock(NOW + 3 * DAY);
    await jobs();
    assert.ok(await database.prepare("SELECT 1 FROM scheduled_sends WHERE key = 'flag:funds:seed-pp-second-proof-uploaded-2'").first(), "the 3-day funds flag for the partly recorded proof");
    setClock(NOW);

    // Another proof for the rest; only one waits at a time.
    const payer = player("funds_received_split");
    assert.equal((await uploadProof(await proofRequest(), flow, payer)).status, 200);
    assert.equal((await uploadProof(await proofRequest(), flow, payer)).status, 409);
    assert.equal((await act("funds_received_split", { action: "record_payment", seq: 2, method: "bank_transfer", amount: "750", receivedOn: "2026-11-19" })).status, 200);
    const done = await paymentScreen(flow, payer);
    assert.equal(done?.second?.recorded, true); assert.equal(done?.second?.stillDue, null); assert.equal(done?.second?.canUpload, false);
    assert.equal((await act("funds_received_split", { action: "record_payment", seq: 2, method: "bank_transfer", amount: "1", receivedOn: "2026-11-19" })).status, 409, "recorded in full");

    // The overdue flag clears only when the payment is covered.
    assert.equal((await database.prepare("SELECT overdue_cleared_at FROM payment_plans WHERE submission_id = ?").bind(sub("overdue")).first<{ overdue_cleared_at: string | null }>())?.overdue_cleared_at, null);
    assert.equal((await act("overdue", { action: "record_payment", seq: 2, method: "bank_transfer", amount: "750", receivedOn: "2026-11-19" })).status, 200);
    assert.ok((await database.prepare("SELECT overdue_cleared_at FROM payment_plans WHERE submission_id = ?").bind(sub("overdue")).first<{ overdue_cleared_at: string | null }>())?.overdue_cleared_at);
  } finally { await proxy.dispose(); }
});

test("item 3: approve and decline at the same time: one wins, the other changes nothing (no mixed state); two declines write one event", async () => {
  const { proxy, database, act, status, count } = await setupDb(["awaiting_payment_split", "awaiting_payment"]);
  try {
    // Card requests made before issue #180 (the player API now answers 410).
    for (const state of ["awaiting_payment_split", "awaiting_payment"] as const) await seedOldCardRequest(database, sub(state));
    const both = await Promise.all([act("awaiting_payment_split", { action: "approve_card", invoiceUrl: "https://fxp.myshopify.com/invoices/x" }), act("awaiting_payment_split", { action: "decline_card", reason: "card_unavailable" })]);
    assert.deepEqual(codes(both), [200, 409]);
    const row = await database.prepare("SELECT s.status, p.paid_in_full_card, c.action, c.closed_at FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id JOIN card_requests c ON c.submission_id = s.id WHERE s.id = ?")
      .bind(sub("awaiting_payment_split")).first<{ status: string; paid_in_full_card: number; action: string; closed_at: string | null }>();
    const state = { status: row?.status, paidInFullCard: row?.paid_in_full_card, action: row?.action, closed: !!row?.closed_at };
    assert.deepEqual(state, both[0].status === 200
      ? { status: "card_link_sent", paidInFullCard: 1, action: "approved", closed: false }
      : { status: "awaiting_payment", paidInFullCard: 0, action: "declined", closed: true });
    assert.equal(await count("awaiting_payment_split", "card_approved") + await count("awaiting_payment_split", "card_declined"), 1, "the losing action wrote no evidence");

    const twice = await Promise.all([act("awaiting_payment", { action: "decline_card", reason: "card_unavailable" }), act("awaiting_payment", { action: "decline_card", reason: "card_unavailable" })]);
    assert.deepEqual(codes(twice), [200, 409]);
    assert.equal(await count("awaiting_payment", "card_declined"), 1);
    assert.equal(await status("awaiting_payment"), "awaiting_payment");
  } finally { await proxy.dispose(); }
});

test("items 4 and 6: concurrent uploads, rejects, recordings, Funds received and split declines each write one change and one event", async () => {
  const { proxy, database, flow, act, status, count } = await setupDb(["awaiting_payment", "proof_uploaded", "awaiting_payment_split"]);
  try {
    const payer = player("awaiting_payment");
    assert.deepEqual(codes(await Promise.all([uploadProof(await proofRequest(), flow, payer), uploadProof(await proofRequest(), flow, payer)])), [200, 409]);
    assert.equal(await count("awaiting_payment", "proof_uploaded"), 1);
    const proof = (await database.prepare("SELECT id FROM plan_payments WHERE submission_id = ?").bind(sub("awaiting_payment")).first<{ id: string }>())!;
    assert.deepEqual(codes(await Promise.all([1, 2].map(() => act("awaiting_payment", { action: "reject_proof", paymentId: proof.id, reason: "Not found" })))), [200, 409]);
    assert.equal(await count("awaiting_payment", "proof_rejected"), 1);

    // Item 6: two recordings of the same proof: one is stored, never overwritten.
    assert.deepEqual(codes(await Promise.all(["2500", "2000"].map(amount => act("proof_uploaded", { action: "record_payment", seq: 1, method: "bank_transfer", amount, receivedOn: "2026-11-18" })))), [200, 409]);
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM plan_payments WHERE submission_id = ? AND recorded_at IS NOT NULL").bind(sub("proof_uploaded")).first<{ n: number }>())?.n, 1);
    assert.equal(await count("proof_uploaded", "payment_recorded"), 1);
    const recorded = (await database.prepare("SELECT amount_minor FROM plan_payments WHERE submission_id = ?").bind(sub("proof_uploaded")).first<{ amount_minor: number }>())!.amount_minor;
    if (recorded < 250000) assert.equal((await act("proof_uploaded", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "500", receivedOn: "2026-11-18" })).status, 200);
    assert.deepEqual(codes(await Promise.all([1, 2].map(() => act("proof_uploaded", { action: "funds_received" })))), [200, 409]);
    assert.equal(await count("proof_uploaded", "funds_received"), 1);

    await database.prepare("UPDATE payment_plans SET split_custom = 1, activated_at = NULL WHERE submission_id = ?").bind(sub("awaiting_payment_split")).run();
    assert.deepEqual(codes(await Promise.all([1, 2].map(() => act("awaiting_payment_split", { action: "decline_split", reason: "Too late" })))), [200, 409]);
    assert.equal(await count("awaiting_payment_split", "split_declined"), 1);
    assert.equal(await status("awaiting_payment_split"), "rejected");
  } finally { await proxy.dispose(); }
});

test("item 5: no return to bank transfer once a card payment is recorded", async () => {
  const { proxy, act, status } = await setupDb(["card_link_sent"]);
  try {
    assert.equal((await act("card_link_sent", { action: "invoice_cancelled" })).status, 200);
    assert.equal((await act("card_link_sent", { action: "record_payment", seq: 1, method: "card", amount: "2630", receivedOn: "2026-11-18", shopifyOrder: "#77" })).status, 200);
    const refused = await act("card_link_sent", { action: "return_to_bank" });
    assert.equal(refused.status, 409); assert.match((await refused.json() as { error: string }).error, /card payment is recorded/);
    assert.equal(await status("card_link_sent"), "card_link_sent");
    assert.equal((await act("card_link_sent", { action: "funds_received" })).status, 200, "Funds received is the way out");
  } finally { await proxy.dispose(); }
});

test("item 7: a CV row with no contact on a held player does not hide the whole board", async () => {
  const { proxy, database } = await setupDb(["proof_uploaded"]);
  try {
    const cv = (contact: string | null, account: string) => database.prepare("INSERT INTO player_cvs(contact_id, player_account_id, player_name, source, status, created_at, updated_at) VALUES (?, ?, 'P', 'own', 'own_check', '2026-11-01', '2026-11-01')").bind(contact, account).run();
    await cv(null, "seed-pay-proof_uploaded");
    await cv("c-old", "old-account");
    // Before the fix, NOT IN with that NULL made every row unknown and the board empty.
    assert.ok((await listCvQueue(database)).some(row => row.contactId === "c-old"));
  } finally { await proxy.dispose(); }
});

test("items 8 and 9: the Payments to check tab, and closer tabs, labels and money for the new flow", async () => {
  const states: SeedState[] = ["awaiting_payment", "proof_uploaded", "card_requested", "funds_received", "funds_received_split", "second_proof_uploaded"];
  const { proxy, database } = await setupDb(states);
  try {
    const viewer = { id: "lore", email: "lore@example.test", name: "Lore", role: "admin", status: "active", mustChangePassword: false, hubs: [], isPlayerApprover: true };
    const approvals = { database, files: undefined, session: async () => viewer, ghl: async () => { throw new Error("no GHL"); }, now: () => NOW };
    const get = (path: string) => new Request(`${ORIGIN}${path}`, { headers: { host: "portal.test", "sec-fetch-site": "same-origin" } });
    const listing = await (await listApprovals(get("/api/approvals?view=payments_to_check"), approvals)).json() as { rows: { id: string; status: string; currency: string; totalPrice: string }[]; counts: Record<string, number> };
    assert.deepEqual(listing.rows.map(row => row.id).sort(), [sub("proof_uploaded"), sub("second_proof_uploaded")]);
    assert.equal(listing.counts.payments_to_check, 2);
    assert.deepEqual(listing.rows.map(row => [row.currency, row.totalPrice]), [["EUR", "2500.00"], ["EUR", "2500.00"]]);

    const closers = { database, session: async () => ({ ...viewer, mustChangePassword: false }), now: () => NOW };
    const tab = async (name: string) => await (await listCloserPlayers(get(`/api/closers/players?tab=${name}`), closers)).json() as { rows: { id: string; remaining: number | null; currency: string }[]; counts: Record<string, number> };
    const pending = await tab("pending"), approved = await tab("approved"), outstanding = await tab("outstanding");
    assert.deepEqual(pending.rows.map(row => row.id).sort(), [sub("card_requested"), sub("proof_uploaded")].sort());
    assert.deepEqual(approved.rows.map(row => row.id).sort(), [sub("funds_received"), sub("funds_received_split"), sub("second_proof_uploaded")].sort());
    assert.deepEqual(outstanding.rows.map(row => row.id).sort(), [sub("funds_received_split"), sub("second_proof_uploaded")].sort(), "the second split payment is outstanding");
    assert.equal(approved.rows.find(row => row.id === sub("funds_received"))?.remaining, 0);
    assert.equal(approved.rows.find(row => row.id === sub("funds_received_split"))?.remaining, 1250);
    assert.equal(approved.counts.outstanding, 2);
    const detail = await (await getCloserPlayer(get(`/api/closers/players/${sub("funds_received_split")}`), closers, sub("funds_received_split"))).json() as { remaining: number; currency: string; paymentLink: { canSend: boolean } };
    assert.equal(detail.remaining, 1250); assert.equal(detail.currency, "EUR"); assert.equal(detail.paymentLink.canSend, false, "no old payment link for a new-flow record");
  } finally { await proxy.dispose(); }
});

test("item 10: the work steps for a new-flow player at Proof uploaded, stored with the time; the old steps stay for everyone else", async () => {
  const pure = wizardSteps({ onboarding: "proof_uploaded", cv: null, video: null, tasks: { details: null } });
  // UI refresh: Payment stays step 1 (done) inside the portal, then the work steps. Issue #179: the welcome video is always done (no "I watched" button). Issue #365: no Rules step.
  assert.deepEqual(pure.map(step => [step.id, step.phase]), [["onboarding", "done"], ["welcome", "done"], ["details", "action"], ["cv", "action"], ["video", "action"]]);
  assert.equal(onboardingPhase("proof_uploaded"), "done", "never waiting"); assert.equal(onboardingPhase("funds_received"), "done");
  assert.deepEqual(wizardSteps({ onboarding: "proof_uploaded", cv: null, video: null }).map(step => step.phase).slice(0, 3), ["done", "action", "action"], "without tasks, CV and footage are still open");
  assert.equal(playerWizardSteps({ journey: { onboarding: "approved", video: null }, cv: null, player: {} })[0].id, "onboarding", "the old flow keeps its steps");

  const { proxy, database, count } = await setupDb(["proof_uploaded", "awaiting_payment"]);
  try {
    const ready = player("proof_uploaded"), deps = { database, now: () => NOW };
    assert.equal(await playerTasks(database, player("awaiting_payment").id), null, "before the payment check: the payment screen, no tasks");
    await database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES ('welcome_video_url', 'https://player.vimeo.com/video/1', '2026-11-01', 'lore')").run();
    const before = await playerTasks(database, ready.id);
    assert.deepEqual({ details: before?.details, rules: before?.rules, videoUrl: before?.videoUrl }, { details: null, rules: null, videoUrl: "https://player.vimeo.com/video/1" });
    assert.equal(before?.confirm.find(row => row.label === "Email")?.value, "pay-proof-uploaded@example.test");

    const post = (body: unknown, user = ready) => completePlayerTask(jsonRequest("/api/player/tasks", body), deps, user);
    // Issue #365: no step asks for the rules any more, but the API still accepts (and stores once, with evidence) a rules tick sent by an older page.
    assert.equal((await post({ task: "rules", version: RULES_VERSION, ticked: PLAYER_RULES.slice(1).map(rule => rule.id) })).status, 400, "every rule must be ticked");
    assert.equal((await post({ task: "confirm_details" }, player("awaiting_payment"))).status, 409);
    assert.equal((await post({ task: "welcome_video" })).status, 400, "issue #179: the welcome video is no task");
    for (const body of [{ task: "confirm_details" }, { task: "rules", version: RULES_VERSION, ticked: PLAYER_RULES.map(rule => rule.id) }]) assert.equal((await post(body)).status, 200);
    assert.deepEqual(await (await post({ task: "confirm_details" })).json(), { ok: true, task: "confirm_details", stored: false }, "stored once");
    const after = await playerTasks(database, ready.id);
    assert.ok(after?.details && after.rules);
    assert.equal(JSON.parse((await database.prepare("SELECT detail_json FROM player_tasks WHERE task = 'rules'").first<{ detail_json: string }>())!.detail_json).version, RULES_VERSION);
    assert.equal(await count("proof_uploaded", "task_completed"), 2);
    assert.deepEqual(wizardSteps({ onboarding: "proof_uploaded", cv: null, video: null, tasks: after }).map(step => step.phase).slice(0, 3), ["done", "done", "done"]);
  } finally { await proxy.dispose(); }
});

test("item 11: every email to a new-flow player or payer is in the evidence with subject and text, sign-in links removed", async () => {
  assert.equal(redactMailText("Set it here: https://portal.test/accept-invite?token=abc123 then https://portal.test/player/home"), `Set it here: ${REDACTED_LINK} then https://portal.test/player/home`);
  const { proxy, database } = await setupDb(["funds_received"]);
  try {
    const cvMail = cvFailedMail({ to: "pay-funds-received@example.test", firstName: "Pay", baseUrl: ORIGIN });
    assert.equal(await logPlayerMail(database, cvMail, "cv_failed", "2026-11-18T03:00:00.000Z"), 1);
    assert.equal(await logPlayerMail(database, { to: "someone.else@example.test", subject: "x", text: "y" }, "cv_failed"), 0, "not a new-flow player or payer");
    const sent: Mail[] = [], mailer = withMailEvidence(database, async mail => { sent.push(mail); }, "set_password")!;
    await mailer({ to: "payer@example.test", subject: "Set your password", text: "Open https://portal.test/accept-invite?token=s3cret", html: "" });
    const { results } = await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = 'email_sent' ORDER BY rowid").bind(sub("funds_received")).all<{ detail_json: string }>();
    const details = results.map(row => JSON.parse(row.detail_json) as { template: string; recipient: string; subject: string; text: string });
    assert.deepEqual(details.map(detail => [detail.template, detail.recipient, detail.subject]), [["cv_failed", "player", cvMail.subject], ["set_password", "payer", "Set your password"]]);
    assert.equal(details[0].text, cvMail.text);
    assert.ok(!JSON.stringify(details).includes("s3cret"), "the token is never stored"); assert.ok(details[1].text.includes(REDACTED_LINK));
    assert.equal(sent.length, 1);
  } finally { await proxy.dispose(); }
});
