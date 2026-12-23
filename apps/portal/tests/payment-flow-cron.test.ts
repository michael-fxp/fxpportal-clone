import assert from "node:assert/strict";
import test from "node:test";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { evidenceRows, paymentScreen, planAction, planReview, playerRedirect, requestCard, setOfferExpiry, uploadProof } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { POST as cronRoute } from "../src/app/api/payment-flow/cron/route";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";
import { receiptFile } from "./onboarding-fixtures";
import { TERMS_VERSION } from "../src/lib/payment-plan";

/*
 * Plan 0108, phase 3 (AC 14, 15, 16, 17): the scheduled jobs against a local D1 with a recording mailer, no network and a fixed clock. Every job runs twice and the sends are
 * counted: the second run sends nothing. Also the expired offer, the new expiry date, the second split payment and the overdue flag.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), HOUR = 3_600_000, DAY = 24 * HOUR;
const REVIEWER = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
const CLOSER = { id: "cl", role: "closer", status: "active", mustChangePassword: false };
const player = (state: SeedState) => ({ id: `seed-pay-${state}`, role: "player", status: "active" });
const sub = seedSubmissionId;
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const jsonRequest = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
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
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('cl','Cleo','cleo@example.test','closer','active',1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('cl-2','Cole','cole@example.test','closer','active',1)"),
  ]);
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const state of states) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-25", closerEmail: "cleo@example.test" }));
  let clock = NOW;
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock };
  const jobs = () => quietly(() => runPaymentJobs(flow));
  const status = async (state: SeedState) => (await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(sub(state)).first<{ status: string }>())?.status;
  const events = async (state: SeedState, kind: string) => (await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = ? ORDER BY at, rowid").bind(sub(state), kind).all<{ detail_json: string }>()).results.map(row => JSON.parse(row.detail_json) as Record<string, unknown>);
  const act = (state: SeedState, body: unknown) => planAction(jsonRequest(`/api/approvals/${sub(state)}/plan`, body), flow, REVIEWER, sub(state));
  return { ...opened, sent, flow, jobs, status, events, act, setClock: (ms: number) => { clock = ms; } };
}

const ALL: readonly SeedState[] = ["terms", "awaiting_payment", "awaiting_payment_split", "expired", "proof_uploaded", "card_requested", "card_link_sent", "funds_received", "funds_received_split", "second_proof_uploaded", "overdue"];

test("AC14 / AC15 / AC16 / AC17: each job sends once; a second run sends nothing; reminders go to the payer, the closer flag to the closer only", async () => {
  const { proxy, database, sent, jobs, events } = await setupDb(ALL);
  try {
    const first = await jobs();
    // 1-day reminders: Awaiting payment, Card requested and Card link sent (link 26 hours and 2 days ago); 3-day: the split (4 days); 24 hours before the end: Card requested.
    // Issue #337 (PR B): the Card requested player also gets the offer-ends-soon email (their payer is someone else).
    assert.deepEqual(first, { reminders: 5, closerFlags: 1, paymentScreenFlags: 0, checkFlags: 2, fundsFlags: 0, cardFlags: 1, expiredInvoiceFlags: 0, secondExpiryFlags: 0, secondReminders: 1, overdue: 1, programPauses: 0, contacts: 0, activations: 0, activationFailures: 0, welcomes: 0, welcomeFailures: 0, whatsappRetries: 0, invoices: 0, reopens: 0, reminderCopies: 1, offerEnded: 0, shortBalances: 0 });
    assert.deepEqual((await events("card_requested", "reminder_sent")).map(event => event.kind), ["1d", "expiry"], "Card requested keeps the reminders");
    const mails = sent.length;
    const second = await jobs();
    assert.deepEqual(second, { reminders: 0, closerFlags: 0, paymentScreenFlags: 0, checkFlags: 0, fundsFlags: 0, cardFlags: 0, expiredInvoiceFlags: 0, secondExpiryFlags: 0, secondReminders: 0, overdue: 0, programPauses: 0, contacts: 0, activations: 0, activationFailures: 0, welcomes: 0, welcomeFailures: 0, whatsappRetries: 0, invoices: 0, reopens: 0, reminderCopies: 0, offerEnded: 0, shortBalances: 0 }, "AC17: nothing twice");
    assert.equal(sent.length, mails, "AC17: no second email");
    // Two runs at the same time claim each key once.
    await database.prepare("DELETE FROM scheduled_sends WHERE key LIKE 'reminder:1d:%'").run();
    await database.prepare("UPDATE payment_plans SET reminder_1d_at = NULL").run();
    const [a, b] = await Promise.all([jobs(), jobs()]);
    assert.equal(a.reminders + b.reminders, 3, "concurrent runs: three 1-day reminders in total, not six");

    // AC15: reminders go to the payer; nothing for a paid or proof-uploaded player, or an expired offer.
    const reminders = sent.filter(mail => /FUTXPERFORM place is waiting$|^Your FUTXPERFORM offer ends soon$|second FUTXPERFORM payment is due \d{2}\/\d{2}\/\d{4}$/.test(mail.subject));
    // Issue #337 (PR B): the offer-ends-soon email (24) also goes to the player; every other reminder goes to the payer only.
    assert.ok(reminders.every(mail => mail.to === "payer@example.test" || (mail.subject === "Your FUTXPERFORM offer ends soon" && mail.to === "pay-card-requested@example.test")));
    assert.deepEqual(reminders.filter(mail => mail.subject === "Your FUTXPERFORM offer ends soon").map(mail => mail.to).sort(), ["pay-card-requested@example.test", "payer@example.test"]);
    for (const state of ["proof_uploaded", "funds_received", "expired", "terms"] as const) assert.deepEqual((await events(state, "reminder_sent")).filter(event => !String(event.kind).startsWith("second")), [], state);
    // Issue #361: the split in its 7-day window gets the 7-day reminder; a second proof already sent stops the reminders.
    assert.deepEqual((await events("funds_received_split", "reminder_sent")).map(event => event.kind), ["second_7d"]);
    assert.deepEqual(await events("second_proof_uploaded", "reminder_sent"), [], "a proof already sent stops the second-payment reminders");
    // The closer flag: in-app and email to the closer, not to the funds reviewers.
    const closer = (await database.prepare("SELECT account_id FROM notifications WHERE kind = 'payment_flag_closer'").all<{ account_id: string }>()).results;
    assert.deepEqual(closer.map(row => row.account_id), ["cl"]);
    assert.ok(sent.some(mail => mail.to === "cleo@example.test" && /Offer ends in 24 hours/.test(mail.subject)));
    // AC14: proof flags per payment (first and second), the card flag; reviewers in-app and by email.
    const flags = (await database.prepare("SELECT kind, account_id FROM notifications WHERE kind LIKE 'payment_flag_%' AND kind != 'payment_flag_closer' ORDER BY kind").all<{ kind: string; account_id: string }>()).results;
    assert.deepEqual(flags.map(row => row.kind), ["payment_flag_card", "payment_flag_check", "payment_flag_check", "payment_flag_second_payment_overdue"]);
    assert.ok(flags.every(row => row.account_id === "lore"));
    assert.deepEqual((await events("second_proof_uploaded", "flag_raised")).map(event => [event.kind, event.seq]), [["check", 2]], "the second payment's own 24-hour flag");
    // AC16: the 7-day reminder for the split at Funds received; the overdue flag at 4 days.
    assert.deepEqual((await events("funds_received_split", "reminder_sent")).map(event => event.kind), ["second_7d"]);
    assert.ok((await database.prepare("SELECT overdue_flag_at FROM payment_plans WHERE submission_id = ?").bind(sub("overdue")).first<{ overdue_flag_at: string | null }>())?.overdue_flag_at);
    // WhatsApp through GHL: requested (stubbed here, no GHL) with the template and the time, in the evidence log.
    const whatsapp = await events("awaiting_payment", "whatsapp_requested");
    assert.equal(whatsapp[0]?.template, "reminder_1d"); assert.equal(whatsapp[0]?.result, "stubbed"); assert.ok(whatsapp[0]?.requestedAt);
  } finally { await proxy.dispose(); }
});

test("AC14: funds flag at 3 days per payment; no proof flag in the card statuses; Contact first counts as acting on a card request", async () => {
  const { proxy, database, jobs, events, setClock } = await setupDb(["proof_uploaded", "card_requested", "card_link_sent", "second_proof_uploaded"]);
  try {
    // A stray proof row in Card link sent (the upload is not offered there) never flags.
    await database.prepare("INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, created_at) VALUES ('stray', ?, 1, ?, ?)").bind(sub("card_link_sent"), new Date(NOW - 5 * DAY).toISOString(), new Date(NOW - 5 * DAY).toISOString()).run();
    await database.prepare("UPDATE card_requests SET first_action_at = ?, action = 'contact_first' WHERE submission_id = ?").bind(new Date(NOW - HOUR).toISOString(), sub("card_requested")).run();
    const first = await jobs();
    assert.equal(first.cardFlags, 0, "Contact first counts");
    assert.equal(first.checkFlags, 2);
    assert.deepEqual(await events("card_link_sent", "flag_raised"), []);
    setClock(NOW + 2.5 * DAY);
    const later = await jobs();
    assert.equal(later.fundsFlags, 2, "first payment (Proof uploaded) and second payment (Funds received), each its own");
    assert.deepEqual((await events("proof_uploaded", "flag_raised")).map(event => event.kind), ["check", "funds"]);
    assert.deepEqual((await events("second_proof_uploaded", "flag_raised")).map(event => [event.kind, event.seq]), [["check", 2], ["funds", 2]]);
    assert.equal((await jobs()).fundsFlags, 0);
  } finally { await proxy.dispose(); }
});

test("AC15: reminders stop at a proof upload; an expired offer shows Offer expired, refuses a proof and a card request; the closer sets a new date; card link at expiry", async () => {
  const { proxy, database, flow, jobs, events, status, act, setClock } = await setupDb(["awaiting_payment_split", "expired", "card_link_sent"]);
  try {
    // The split's 3-day reminder, then a proof: no 24-hour expiry reminder later.
    assert.equal((await jobs()).reminders, 2);
    await run(database, "UPDATE payment_plans SET offer_expires_on = '2026-11-19' WHERE submission_id = 'seed-sub-awaiting-payment-split'");
    assert.equal((await uploadProof(await proofRequest(), flow, player("awaiting_payment_split"))).status, 200);
    setClock(NOW + 6 * HOUR);
    assert.equal((await jobs()).reminders, 0, "Proof uploaded stops the reminders");
    assert.deepEqual((await events("awaiting_payment_split", "reminder_sent")).map(event => event.kind), ["3d"]);

    // Expired: screen, upload and card request refused; nothing scheduled for it.
    const screen = await paymentScreen(flow, player("expired"));
    assert.equal(screen?.expired, true); assert.equal(screen?.canUpload, false);
    assert.equal((await uploadProof(await proofRequest(), flow, player("expired"))).status, 409);
    assert.equal((await requestCard(jsonRequest("/api/player/payment/card", { reason: "fees", tickTerms: true, tickCardholder: true }), flow, player("expired"))).status, 410, "issue #180: no card on request");
    assert.equal(await status("expired"), "awaiting_payment", "never rejected automatically");

    // A new expiry date: only the closer who sent it (or an admin), today or later.
    const expiry = (user: typeof CLOSER, date: string) => setOfferExpiry(jsonRequest(`/api/approvals/${sub("expired")}/expiry`, { offerExpiresOn: date }), flow, user, sub("expired"));
    assert.equal((await expiry({ ...CLOSER, id: "cl-2" }, "2026-11-30")).status, 404, "another closer's player");
    assert.equal((await expiry(CLOSER, "2026-11-01")).status, 400, "a past date");
    assert.equal((await expiry({ ...CLOSER, role: "player" }, "2026-11-30")).status, 403);
    assert.equal((await expiry(CLOSER, "2026-11-30")).status, 200);
    const reopened = await paymentScreen(flow, player("expired"));
    assert.equal(reopened?.expired, false); assert.equal(reopened?.canUpload, true);
    assert.deepEqual((await events("expired", "offer_expiry_changed")).map(event => event.to), ["2026-11-30"]);
    assert.equal((await planReview(database, sub("expired"), { id: "cl", reviewer: false, owner: "cl", approver: false }, { zone: "UTC", nowMs: Date.now() }))?.canSetExpiry, true);

    // Card link sent at expiry: the admins are told to cancel the invoice (once); Invoice cancelled removes the link from the screen.
    await run(database, "UPDATE payment_plans SET offer_expires_on = '2026-11-17' WHERE submission_id = 'seed-sub-card-link-sent'");
    assert.equal((await jobs()).expiredInvoiceFlags, 1);
    assert.equal((await jobs()).expiredInvoiceFlags, 0);
    assert.ok((await paymentScreen(flow, player("card_link_sent")))?.expired);
    assert.equal((await act("card_link_sent", { action: "invoice_cancelled" })).status, 200);
    assert.equal((await paymentScreen(flow, player("card_link_sent")))?.card.invoiceUrl, null);
  } finally { await proxy.dispose(); }
});

test("AC16: the second split payment: upload from the payment screen, own alert, status stays Funds received with access, reject keeps access, record clears overdue", async () => {
  const { proxy, database, flow, sent, jobs, events, status, act } = await setupDb(["funds_received_split", "overdue"]);
  try {
    const screen = await paymentScreen(flow, player("funds_received_split"));
    assert.ok(screen && !("canRequestCard" in screen), "no card button");
    assert.equal(screen?.second?.canUpload, true);
    // First funds on 2026-10-25 (24 days before), default due date 28 days later.
    assert.match(screen?.second?.dueText ?? "", /due on 22\/11\/2026/);
    const upload = await uploadProof(await proofRequest(), flow, player("funds_received_split"));
    assert.equal(upload.status, 200); assert.equal((await upload.json() as { seq: number }).seq, 2);
    assert.equal(await status("funds_received_split"), "funds_received");
    assert.equal(await playerRedirect(database, player("funds_received_split")), null, "access kept during the check");
    assert.ok(sent.some(mail => mail.to === "lore@example.test" && /Second payment proof to check/.test(mail.subject)));
    assert.equal((await uploadProof(await proofRequest(), flow, player("funds_received_split"))).status, 409, "one open second proof");

    // Reject the second proof: access kept, a new proof can be sent.
    const review = await planReview(database, sub("funds_received_split"), { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() });
    const secondProof = review!.payments.find(payment => payment.seq === 2)!;
    assert.equal((await act("funds_received_split", { action: "reject_proof", paymentId: secondProof.id, reason: "Wrong amount" })).status, 200);
    assert.equal(await status("funds_received_split"), "funds_received");
    assert.equal((await paymentScreen(flow, player("funds_received_split")))?.second?.rejection, "Wrong amount");
    assert.equal((await uploadProof(await proofRequest(), flow, player("funds_received_split"))).status, 200);
    assert.equal((await act("funds_received_split", { action: "record_payment", seq: 2, method: "card", amount: "1250", receivedOn: "2026-11-18", shopifyOrder: "1" })).status, 409, "split is bank transfer only");
    assert.equal((await act("funds_received_split", { action: "record_payment", seq: 2, method: "bank_transfer", amount: "1250", receivedOn: "2026-11-18" })).status, 200);
    assert.equal((await paymentScreen(flow, player("funds_received_split")))?.second?.recorded, true);
    assert.equal(await status("funds_received_split"), "funds_received");

    // Overdue: flagged at 4 days, cleared when the second payment is recorded; no reminder after that.
    await jobs();
    assert.equal((await events("overdue", "overdue_set")).length, 1);
    assert.equal((await act("overdue", { action: "record_payment", seq: 2, method: "bank_transfer", amount: "1250", receivedOn: "2026-11-18" })).status, 200);
    const plan = await database.prepare("SELECT overdue_flag_at, overdue_cleared_at FROM payment_plans WHERE submission_id = ?").bind(sub("overdue")).first<{ overdue_flag_at: string; overdue_cleared_at: string | null }>();
    assert.ok(plan?.overdue_cleared_at);
    assert.equal((await events("overdue", "overdue_cleared")).length, 1);
    assert.deepEqual(await jobs(), { reminders: 0, closerFlags: 0, paymentScreenFlags: 0, checkFlags: 0, fundsFlags: 0, cardFlags: 0, expiredInvoiceFlags: 0, secondExpiryFlags: 0, secondReminders: 0, overdue: 0, programPauses: 0, contacts: 0, activations: 0, activationFailures: 0, welcomes: 0, welcomeFailures: 0, whatsappRetries: 0, invoices: 0, reopens: 0, reminderCopies: 0, offerEnded: 0, shortBalances: 0 });

    // AC18: the evidence export carries the new events with their times.
    const kinds = new Set((await evidenceRows(database, sub("overdue")))!.map(row => row.kind));
    for (const kind of ["overdue_set", "flag_raised", "overdue_cleared", "payment_recorded"]) assert.ok(kinds.has(kind), kind);
    const split = new Set((await evidenceRows(database, sub("funds_received_split")))!.map(row => row.kind));
    for (const kind of ["proof_uploaded", "proof_rejected", "payment_recorded", "email_sent"]) assert.ok(split.has(kind), kind);
  } finally { await proxy.dispose(); }
});

test("the cron route refuses a call without the shared secret", async () => {
  const response = await cronRoute(new Request("https://portal.internal/api/payment-flow/cron", { method: "POST" }));
  assert.equal(response.status, 401);
  const wrong = await quietly(() => cronRoute(new Request("https://portal.internal/api/payment-flow/cron", { method: "POST", headers: { "x-fxp-cron": "wrong" } })));
  assert.equal(wrong.status, 401);
});
