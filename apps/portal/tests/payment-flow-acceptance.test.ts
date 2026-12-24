import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { evidenceRows, paymentScreen, planAction, planReview, settingStatement, uploadProof } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { handleOnboarding } from "../src/server/onboarding";
import type { OnboardingActor } from "../src/server/onboarding";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { CLOSER_CARD_LINE, TERMS_VERSION, emptySetup, moneyMinor, quoteMinor, wordingProblems } from "../src/lib/payment-plan";
import { namedLetterSubject, playerLetterSubject } from "../src/lib/payment-flow-mail";

/** Issue #337: the reminder subjects (designs 10, 24 and 29). */
const REMINDER = /FUTXPERFORM place is waiting$|^Your FUTXPERFORM offer ends soon$|second FUTXPERFORM payment is due \d{2}\/\d{2}\/\d{4}$/;
const SECOND = /second FUTXPERFORM payment is due/;
import { PaymentSetupSection, SETUP_SECTION } from "../src/components/payment-setup-section";
import { listCvQueue, readCvReview } from "../src/server/cv";
import { listAdminVideos } from "../src/server/videos";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";
import { LETTER_SETUP, receiptFile, seedOldCardRequest, validAnswers, TEST_PRICE_ROW, seedTestPriceList } from "./onboarding-fixtures";

/*
 * Plan 0108, acceptance coverage (audit of PR #150): one test per criterion sub-point that the other files covered only in part. Local D1 and R2, a recording mailer, a fixed clock,
 * no network (GHL is stubbed: portal-only contacts).
 */
Object.assign(globalThis, { React });
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), DAY = 86_400_000;
const REVIEWER = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
const CLOSER: OnboardingActor = { id: "closer-1", email: "closer@example.test", role: "closer", status: "active", mustChangePassword: false, name: "Cara Closer" };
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

/** Seeded players (the payment-flow-cron shape): one per state, a funds reviewer, the closer. */
async function seeded(states: readonly SeedState[]) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await seedTestPriceList(database);
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('cl','Cleo','cleo@example.test','closer','active',1)"),
  ]);
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const state of states) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-25", closerEmail: "cleo@example.test" }));
  let clock = NOW;
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock };
  const events = async (state: SeedState, kind: string) => (await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = ? ORDER BY at, rowid").bind(sub(state), kind).all<{ detail_json: string }>()).results.map(row => JSON.parse(row.detail_json) as Record<string, unknown>);
  const act = (state: SeedState, body: unknown) => planAction(jsonRequest(`/api/approvals/${sub(state)}/plan`, body), flow, REVIEWER, sub(state));
  return { ...opened, sent, flow, events, act, jobs: () => quietly(() => runPaymentJobs(flow)), setClock: (ms: number) => { clock = ms; } };
}

/** The closer's onboarding form through the API (the payment-flow-api shape). */
const setupFields = (patch: Record<string, string> = {}) => ({
  package: "one_window", windows: "Winter 2027", paymentOption: "split", priceRowId: TEST_PRICE_ROW, splitFirst: "", splitSecond: "", splitDueDate: "", offerExpiresOn: "2026-11-30", country: "US",
  payerName: "Pat Parent", payerEmail: "parent@example.test", payerPhoneCountry: "us", payerWhatsappNational: "202 555 0148", ...LETTER_SETUP, ...patch,
});
async function viaApi() {
  const { proxy, database, files } = await openPortalDb(), sent: Mail[] = [];
  await seedTestPriceList(database);
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    settingStatement(database, "bank:EUR", JSON.stringify({ accountName: "FXP Ltd", bankName: "EU Bank", accountNumber: "DE00", routing: "X", address: "" }), "2026-11-01", "lore"),
    settingStatement(database, "bank:USD", JSON.stringify({ accountName: "FXP Ltd", bankName: "US Bank", accountNumber: "1", routing: "2", address: "" }), "2026-11-01", "lore"),
    settingStatement(database, "fx:USD", "1.08", "2026-11-01", "lore"),
  ]);
  const flow: FlowDeps = { database, files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW };
  const deps = { database, session: async () => CLOSER, newFlow: true, flowDeps: async () => flow, zone: "UTC", now: () => NOW };
  const onboard = async (email: string, patch: Record<string, string> = {}) => {
    const form = new FormData();
    form.set("answers", JSON.stringify(validAnswers({ playerEmail: email, program: "" })));
    form.set("setup", JSON.stringify(setupFields(patch)));
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
    const response = await quietly(() => handleOnboarding(new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }), deps));
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json() as { id: string }).id;
  };
  return { proxy, database, flow, sent, onboard };
}

test("AC16 (issue #361): the payer gets the second-payment reminders 7 days and 1 day before the due date, once each; no 2-day and no due-day email", async () => {
  // First funds 24 days before NOW: the default due date is November 22, 2026 (28 days).
  const { proxy, sent, jobs, events, setClock } = await seeded(["funds_received_split"]);
  try {
    assert.equal((await jobs()).secondReminders, 1, "the 7-day reminder (4 days before, in its window)");
    const subjects = () => sent.filter(mail => mail.to === "payer@example.test").map(mail => mail.subject);
    setClock(NOW + 2 * DAY);
    assert.equal((await jobs()).secondReminders, 0, "no 2-day reminder");
    setClock(NOW + 3 * DAY);
    assert.equal((await jobs()).secondReminders, 1, "1 day before");
    assert.equal((await jobs()).secondReminders, 0, "not twice");
    setClock(NOW + 4 * DAY);
    assert.equal((await jobs()).secondReminders, 0, "no due-day reminder");
    setClock(NOW + 5 * DAY);
    assert.equal((await jobs()).secondReminders, 0, "nothing after the due date");
    // Issue #599: the day after the due date email 8.2 goes once (the second job run of that day sends nothing more).
    const overdue = subjects().filter(subject => /second payment is overdue$/.test(subject));
    assert.equal(overdue.length, 1);
    assert.equal(subjects().length, 3);
    for (const subject of subjects().filter(subject => !overdue.includes(subject))) assert.match(subject, /second FUTXPERFORM payment is due 22\/11\/2026$/, "issue #337, design 29: one subject with the due date for both sends");
    assert.deepEqual((await events("funds_received_split", "reminder_sent")).map(event => [event.kind, event.recipient, event.date]),
      [["second_7d", "payer", "2026-11-22"], ["second_1d", "payer", "2026-11-22"]]);
    assert.ok(sent.filter(mail => mail.to === "payer@example.test").every(mail => /1,250/.test(mail.text) && mail.text.includes("22/11/2026")), "the second amount and the DD/MM/YYYY due date");
  } finally { await proxy.dispose(); }
});

test("issue #361: a late run sends only the current reminder; a plan that already had the old 2-day reminder gets no 1-day one", async () => {
  const { proxy, jobs, events, setClock } = await seeded(["funds_received_split"]);
  try {
    // The job did not run in the 7-day window: on the day before, only the 1-day reminder goes.
    setClock(NOW + 3 * DAY);
    assert.equal((await jobs()).secondReminders, 1);
    assert.deepEqual((await events("funds_received_split", "reminder_sent")).map(event => event.kind), ["second_1d"]);
  } finally { await proxy.dispose(); }
  const inFlight = await seeded(["funds_received_split"]);
  try {
    // In flight: the old job already sent the 2-day reminder for this due date.
    await inFlight.database.prepare("UPDATE payment_plans SET second_reminder_7d_at = ?, second_reminder_2d_at = ? WHERE submission_id = ?").bind("2026-11-15T02:00:00Z", "2026-11-20T02:00:00Z", sub("funds_received_split")).run();
    inFlight.setClock(NOW + 3 * DAY);
    assert.equal((await inFlight.jobs()).secondReminders, 0, "no duplicate near-due email");
    assert.equal(inFlight.sent.filter(mail => SECOND.test(mail.subject)).length, 0);
  } finally { await inFlight.proxy.dispose(); }
});

test("AC2: a default split (default amounts) sends the letter and the set-password link at once, with no approval wait", async () => {
  const { proxy, database, sent, onboard } = await viaApi();
  try {
    const id = await onboard("dana.default@example.test");
    const plan = await database.prepare("SELECT payment_option, split_custom, split_first_minor, split_second_minor, split_due_date, activated_at, letter_sent_at FROM payment_plans WHERE submission_id = ?").bind(id)
      .first<{ payment_option: string; split_custom: number; split_first_minor: number; split_second_minor: number; split_due_date: string | null; activated_at: string | null; letter_sent_at: string | null }>();
    assert.equal(plan?.payment_option, "split"); assert.equal(plan?.split_custom, 0); assert.equal(plan?.split_first_minor, 125000); assert.equal(plan?.split_second_minor, 125000); assert.equal(plan?.split_due_date, null);
    assert.ok(plan?.activated_at); assert.ok(plan?.letter_sent_at);
    assert.deepEqual(sent.map(mail => [mail.to, mail.subject]), [
      ["dana.default@example.test", playerLetterSubject("Test")], ["parent@example.test", namedLetterSubject("Test")],
    ], "no reviewer alert, nothing waits; one setup email carries the letter and the login (plan 0109)");
    assert.match(sent[0].text, /Open your portal: /);
    // Issue #758: the second payment is due after the highlight video is approved.
    // Issue #359: in the agreed currency, as the payment screen shows it (USD at the locked 1.08).
    const usd = moneyMinor(quoteMinor(125000, "USD", { USD: "1.08" })!, "USD");
    assert.ok(sent[0].text.includes(`First payment: ${usd} now\nSecond payment: ${usd} due 7 days after you approve your highlight video`), sent[0].text);
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM notifications WHERE kind = 'payment_split'").first<{ n: number }>())?.n, 0);
  } finally { await proxy.dispose(); }
});

test("AC5 (issue #186, a player registered before #758): the closer's old due date is ignored (no approval wait); the date the player picks with the first proof shows on the payment screen as the date", async () => {
  const { proxy, database, flow, onboard } = await viaApi();
  try {
    const id = await onboard("dora.date@example.test", { splitDueDate: "2027-01-15" });
    const plan = await database.prepare("SELECT p.split_custom, p.split_due_date, p.activated_at, x.second_due_after_video FROM payment_plans p JOIN payment_plan_extras x ON x.submission_id = p.submission_id WHERE p.submission_id = ?").bind(id)
      .first<{ split_custom: number; split_due_date: string | null; activated_at: string | null; second_due_after_video: number }>();
    assert.deepEqual({ ...plan, activated_at: !!plan?.activated_at }, { split_custom: 0, split_due_date: null, activated_at: true, second_due_after_video: 1 });
    await database.prepare("UPDATE payment_plan_extras SET second_due_after_video = 0, second_due_pick_required = 1 WHERE submission_id = ?").bind(id).run();
    const account = (await database.prepare("SELECT id FROM account WHERE email = 'dora.date@example.test'").first<{ id: string }>())!;
    await database.prepare("UPDATE account SET status = 'active' WHERE id = ?").bind(account.id).run();
    const user = { id: account.id, role: "player", status: "active" };
    const before = await paymentScreen(flow, user);
    assert.equal(before?.split?.secondText, "€1,250.00 due on a date you choose in your portal, within 6 weeks");
    assert.equal(before?.secondPick?.max, "2026-12-29", "6 weeks from 17 November, the offer zone's day (US)");
    const request = await proofRequest(), form = await request.formData();
    form.set("secondDueOn", "2026-12-15");
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
    const sent = new Request(`${ORIGIN}/api/player/payment/proof`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } });
    assert.equal((await quietly(() => uploadProof(sent, flow, user))).status, 200);
    const screen = await paymentScreen(flow, user);
    assert.equal(screen?.split?.secondText, "€1,250.00 by 15/12/2026");
    assert.doesNotMatch(JSON.stringify(screen), /28 days after|choose in your portal/);
  } finally { await proxy.dispose(); }
});

test("AC6: the ordinary closer setup copy never mentions card; only the closer line for a player who asks does", () => {
  const visible = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
  for (const paymentOption of ["full", "split"]) {
    const markup = renderToStaticMarkup(createElement(PaymentSetupSection, { setup: { ...emptySetup(), paymentOption, btPrice: "2500" }, errors: {}, onChange: () => undefined }));
    const text = visible(markup);
    assert.ok(text.includes(CLOSER_CARD_LINE), "the allowed closer line is there");
    const ordinary = text.replace(CLOSER_CARD_LINE, "");
    assert.deepEqual(wordingProblems(ordinary), [], `${paymentOption}: ${ordinary.match(/.{0,60}\bcard\b.{0,60}/i)?.[0] ?? ""}`);
  }
  assert.deepEqual(wordingProblems(`${SETUP_SECTION.title} ${SETUP_SECTION.description}`), []);
});

test("AC8: after a first-payment proof is rejected, the CV information and footage the player sent stay stored", async () => {
  const { proxy, database, files, act } = await seeded(["proof_uploaded"]);
  try {
    const contact = seedContactId("proof_uploaded"), account = player("proof_uploaded").id;
    const cvKey = `cvs/${contact}/own-cv.pdf`, clipKey = `videos/vid-ac8/clip-1.mp4`, photoKey = `videos/vid-ac8/photo-1.jpg`;
    await files.put(cvKey, "%PDF-1.4 cv"); await files.put(clipKey, "clip bytes"); await files.put(photoKey, "photo bytes");
    await database.batch([
      database.prepare("INSERT INTO player_cvs(contact_id, player_account_id, player_name, source, status, file_key, file_name, created_at, updated_at) VALUES (?, ?, 'Pay', 'own', 'own_check', ?, 'own-cv.pdf', '2026-11-18', '2026-11-18')").bind(contact, account, cvKey),
      database.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES ('vid-ac8', ?, 'Pay', 'admin_review', '2026-11-18', '2026-11-18')").bind(contact),
      database.prepare("INSERT INTO player_video_files(id, video_id, kind, url, file_key, title, created_at) VALUES ('vf-ac8-clip', 'vid-ac8', 'clip', 'https://portal.test/files/clip-1.mp4', ?, 'Goal', '2026-11-18')").bind(clipKey),
      database.prepare("INSERT INTO player_video_files(id, video_id, kind, url, file_key, created_at) VALUES ('vf-ac8-photo', 'vid-ac8', 'photo', 'https://portal.test/files/photo-1.jpg', ?, '2026-11-18')").bind(photoKey),
    ]);
    const snapshot = async () => ({
      submission: await database.prepare("SELECT answers_json, files_json FROM onboarding_submissions WHERE id = ?").bind(sub("proof_uploaded")).first(),
      cv: await database.prepare("SELECT * FROM player_cvs WHERE contact_id = ?").bind(contact).first(),
      video: await database.prepare("SELECT * FROM player_videos WHERE ghl_contact_id = ?").bind(contact).first(),
      videoFiles: (await database.prepare("SELECT * FROM player_video_files WHERE video_id = 'vid-ac8' ORDER BY id").all()).results,
    });
    const before = await snapshot();
    const proof = (await planReview(database, sub("proof_uploaded"), { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))!.payments.find(payment => payment.seq === 1)!;
    assert.equal((await act("proof_uploaded", { action: "reject_proof", paymentId: proof.id, reason: "No transfer with this reference" })).status, 200);
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(sub("proof_uploaded")).first<{ status: string }>())?.status, "awaiting_payment");
    assert.deepEqual(await snapshot(), before, "registration answers, CV row, video row and file links unchanged");
    assert.equal(before.videoFiles.length, 2);
    for (const [key, body] of [[cvKey, "%PDF-1.4 cv"], [clipKey, "clip bytes"], [photoKey, "photo bytes"]]) {
      const object = await files.get(key);
      assert.ok(object, `${key} still stored`); assert.equal(await object.text(), body);
    }
  } finally { await proxy.dispose(); }
});

test("AC11: Funds received requests the \"You're in\" WhatsApp (youre_in); a CV sent at Proof uploaded shows waiting for funds (issue #366), and footage sent after Funds received appears on the Videos board", async () => {
  const { proxy, database, act, events } = await seeded(["proof_uploaded"]);
  try {
    // Issue #366: a CV sent at Proof uploaded (invoice details in) is on the CV Review board at once, waiting for funds.
    const contact = seedContactId("proof_uploaded");
    await database.prepare("INSERT INTO player_cvs(contact_id, player_account_id, player_name, source, status, created_at, updated_at) VALUES (?, ?, 'Pay', 'own', 'own_check', '2026-11-18', '2026-11-18')").bind(contact, player("proof_uploaded").id).run();
    assert.ok((await listCvQueue(database)).some(row => row.contactId === contact), "shown before Funds received");
    assert.equal((await readCvReview(database, contact))?.waitingForFunds, true);
    assert.equal((await act("proof_uploaded", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "2500", receivedOn: "2026-11-18" })).status, 200);
    assert.equal((await quietly(() => act("proof_uploaded", { action: "funds_received" }))).status, 200);
    const whatsapp = (await events("proof_uploaded", "whatsapp_requested")).filter(event => event.template === "youre_in");
    assert.equal(whatsapp.length, 1); assert.equal(whatsapp[0].recipient, "player"); assert.equal(whatsapp[0].result, "stubbed"); assert.ok(whatsapp[0].requestedAt);

    assert.ok((await listCvQueue(database)).some(row => row.contactId === contact), "CV Review still shows the CV once funds are received");
    assert.equal((await readCvReview(database, contact))?.waitingForFunds, undefined, "no longer waiting");
    await database.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES ('vid-ac11', ?, 'Pay', 'admin_review', '2026-11-19', '2026-11-19')").bind(contact).run();
    assert.ok((await listAdminVideos(database)).some(row => row.contactId === contact), "Videos shows the later footage");
  } finally { await proxy.dispose(); }
});

test("AC13: a card request by a split player stops the split reminders (no split amount, no second-payment reminder) in Card requested and Card link sent", async () => {
  const { proxy, database, sent, jobs, events, setClock } = await seeded(["awaiting_payment_split"]);
  try {
    // A card request made before issue #180 (the player API now answers 410).
    await seedOldCardRequest(database, sub("awaiting_payment_split"));
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(sub("awaiting_payment_split")).first<{ status: string }>())?.status, "card_requested");
    const payerMails = () => sent.filter(mail => mail.to === "payer@example.test" && REMINDER.test(mail.subject));
    const checkPhase = (mails: Mail[], label: string) => {
      assert.equal(mails.length, 1, `${label}: one reminder`);
      for (const mail of mails) {
        assert.doesNotMatch(mail.subject, SECOND, `${label}: not a second-payment reminder`);
        assert.match(mail.text, /€2,500.00/, `${label}: the card standard price`); assert.doesNotMatch(mail.text, /1,250/, `${label}: no split amount`);
      }
    };
    // The set-password link went out at NOW with no reminder sent yet, so each phase below has its own reminder due.
    await database.prepare("UPDATE payment_plans SET invite_sent_at = ?, activated_at = ?, reminder_1d_at = NULL, reminder_3d_at = NULL, reminder_expiry_at = NULL WHERE submission_id = ?")
      .bind(new Date(NOW).toISOString(), new Date(NOW).toISOString(), sub("awaiting_payment_split")).run();
    // Card requested: 1.5 days after the set-password link the 1-day reminder is due.
    const beforeRequested = payerMails().length;
    setClock(NOW + 1.5 * DAY);
    const requested = await jobs();
    assert.equal(requested.reminders, 1); assert.equal(requested.secondReminders, 0);
    checkPhase(payerMails().slice(beforeRequested), "card_requested");
    assert.match(payerMails()[beforeRequested].subject, /FUTXPERFORM place is waiting$/);
    // Card link sent: 3 days after the link the 3-day reminder is due.
    await database.prepare("UPDATE onboarding_submissions SET status = 'card_link_sent' WHERE id = ?").bind(sub("awaiting_payment_split")).run();
    const beforeLinkSent = payerMails().length;
    setClock(NOW + 3 * DAY);
    const linkSent = await jobs();
    assert.equal(linkSent.reminders, 1); assert.equal(linkSent.secondReminders, 0);
    checkPhase(payerMails().slice(beforeLinkSent), "card_link_sent");
    assert.match(payerMails()[beforeLinkSent].subject, /FUTXPERFORM place is waiting$/);
    assert.deepEqual((await events("awaiting_payment_split", "reminder_sent")).filter(event => String(event.kind).startsWith("second")), [], "no second-payment reminder");
  } finally { await proxy.dispose(); }
});

test("AC15: after the offer expiry date the second split payment stays payable", async () => {
  const { proxy, database, flow, jobs } = await seeded(["funds_received_split"]);
  try {
    await database.prepare("UPDATE payment_plans SET offer_expires_on = '2026-11-01' WHERE submission_id = ?").bind(sub("funds_received_split")).run();
    const screen = await paymentScreen(flow, player("funds_received_split"));
    assert.equal(screen?.second?.canUpload, true);
    const upload = await uploadProof(await proofRequest(), flow, player("funds_received_split"));
    assert.equal(upload.status, 200, await upload.clone().text()); assert.equal((await upload.json() as { seq: number }).seq, 2);
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(sub("funds_received_split")).first<{ status: string }>())?.status, "funds_received");
    // The reminders for the second payment ignore the offer date too (a fresh plan without the proof).
    await database.prepare("DELETE FROM plan_payments WHERE submission_id = ? AND seq = 2").bind(sub("funds_received_split")).run();
    assert.equal((await jobs()).secondReminders, 1);
  } finally { await proxy.dispose(); }
});

test("AC18: the evidence export holds the CV approval and the video approval with their times", async () => {
  const { proxy, database } = await seeded(["funds_received"]);
  try {
    const contact = seedContactId("funds_received");
    await database.batch([
      database.prepare("INSERT INTO player_cv_events(contact_id, actor_account_id, from_status, to_status, note, created_at) VALUES (?, ?, 'ready_for_player', 'approved', '', '2026-11-20T09:00:00Z')").bind(contact, player("funds_received").id),
      database.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES ('vid-ac18', ?, 'Pay', 'done', '2026-11-18', '2026-11-21')").bind(contact),
      database.prepare("INSERT INTO player_video_events(id, video_id, actor_id, from_status, to_status, note, created_at) VALUES ('ve-ac18', 'vid-ac18', ?, 'player_review', 'done', NULL, '2026-11-21T10:00:00Z')").bind(player("funds_received").id),
    ]);
    const rows = (await evidenceRows(database, sub("funds_received")))!;
    const cv = rows.find(row => row.kind === "cv_approved"), video = rows.find(row => row.kind === "video_done");
    assert.deepEqual([cv?.source, cv?.at, cv?.actor], ["cv", "2026-11-20T09:00:00Z", "Pay funds received"]);
    assert.deepEqual([video?.source, video?.at, video?.actor], ["video", "2026-11-21T10:00:00Z", "Pay funds received"]);
    assert.ok(rows.indexOf(cv!) < rows.indexOf(video!), "oldest first");
  } finally { await proxy.dispose(); }
});
