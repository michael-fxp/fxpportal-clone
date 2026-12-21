import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { cardQueue, evidenceExport, paymentScreen, planAction, planReview, playerRedirect, requestCard, uploadProof } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { CARD_COVERS, CARD_DECLINED_SUBJECT, CARD_LINK_SUBJECT, CARD_RETURNED_SUBJECT, cardLinkMail } from "../src/lib/payment-flow-mail";
import { MAIL_SAMPLES } from "../scripts/mail-samples";
import { PaymentScreenView } from "../src/components/payment-screen";
import { wordingProblems } from "../src/lib/payment-plan";
import { ownContactId } from "../src/server/own-contact";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";
import { receiptFile } from "./onboarding-fixtures";
import { TERMS_VERSION } from "../src/lib/payment-plan";

/*
 * Plan 0108, plan 2 (AC 9, 10, 13, 18 card parts) and issue #180 against a local D1, with a recording mailer and no network. Issue #180: the player card API refuses every request
 * (410, nothing written); a funds reviewer issues a card link directly (full price + 5%, full payment only, logged with who and why). A card request made before #180 (seeded) still
 * works for staff: the switch to pay in full and the split coming back, Approve with the Shopify invoice link, Decline with a reason, Contact first, Invoice cancelled and Return to
 * bank transfer, card Funds received, the permission, the payment-screen-only gate in the card statuses and the evidence events.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), INVOICE = "https://fxp.myshopify.com/invoices/abc123";
const REVIEWER = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
const OTHER_ADMIN = { id: "admin-2", role: "admin", status: "active", mustChangePassword: false };
const player = (state: SeedState) => ({ id: `seed-pay-${state}`, role: "player", status: "active" });
const sub = seedSubmissionId;
const jsonRequest = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
const ask = (body: unknown) => jsonRequest("/api/player/payment/card", body);
const VALID = { reason: "fees", tickTerms: true, tickCardholder: true };
/** A card request made before issue #180 (the player API no longer takes one): the request row, the switch to pay in full with the split kept, Card requested. */
async function oldRequest(database: D1Database, state: SeedState, reason = "fees", otherText: string | null = null) {
  const id = sub(state), requestId = `old-cr-${crypto.randomUUID()}`;
  await database.batch([
    database.prepare("INSERT INTO card_requests(id, submission_id, reason, other_text, tick_terms, tick_cardholder, requested_at) VALUES (?,?,?,?,1,1,?)").bind(requestId, id, reason, otherText, "2026-11-18T01:00:00.000Z"),
    database.prepare(`UPDATE payment_plans SET paid_in_full_card = 1, split_saved_json = CASE WHEN payment_option = 'split' THEN json_object('firstMinor', split_first_minor, 'secondMinor', split_second_minor, 'dueDate', split_due_date) END WHERE submission_id = ?`).bind(id),
    database.prepare("UPDATE onboarding_submissions SET status = 'card_requested', version = version + 1 WHERE id = ?").bind(id),
    database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) VALUES (?,?,?,?,?,?)").bind(crypto.randomUUID(), id, "2026-11-18T01:00:00.000Z", "card_requested", null, JSON.stringify({ requestId, reason, tickTerms: true, tickCardholder: true })),
  ]);
}
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
async function proofRequest() {
  const file = receiptFile(), form = new FormData(); form.set("proof", file, file.name); form.set("terms", TERMS_VERSION);
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  return new Request(`${ORIGIN}/api/player/payment/proof`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } });
}

async function setupDb() {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('admin-2','Ada','ada@example.test','admin','active',1)"),
  ]);
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const state of ["awaiting_payment", "awaiting_payment_split"] as const) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: "2026-11-17T00:00:00.000Z", offerExpiresOn: "2026-11-30" }));
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "Asia/Manila", now: () => NOW };
  const status = async (state: SeedState) => (await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(sub(state)).first<{ status: string }>())?.status;
  const act = (state: SeedState, body: unknown, user = REVIEWER) => planAction(jsonRequest(`/api/approvals/${sub(state)}/plan`, body), flow, user, sub(state));
  return { ...opened, sent, flow, status, act };
}

test("issue #180: the player card API refuses every request and writes nothing; the player screen has no card option", async () => {
  const { proxy, database, sent, flow, status } = await setupDb();
  try {
    const split = player("awaiting_payment_split");
    const before = await paymentScreen(flow, split);
    assert.ok(before && !("canRequestCard" in before) && !("cardButtonLabel" in before), "no card option on the screen");
    const count = async (sql: string) => (await database.prepare(sql).bind(sub("awaiting_payment_split")).first<{ n: number }>())?.n;
    const events = await count("SELECT COUNT(*) n FROM plan_events WHERE submission_id = ?");
    for (const body of [VALID, { reason: "other", otherText: "My bank blocks it", tickTerms: true, tickCardholder: true }, { reason: "" }, {}]) {
      const response = await requestCard(ask(body), flow, split);
      assert.equal(response.status, 410, JSON.stringify(body));
      assert.doesNotMatch(((await response.json()) as { error: string }).error, /5\s*%|extra/i);
    }
    assert.equal(await status("awaiting_payment_split"), "awaiting_payment", "nothing changed");
    assert.equal(await count("SELECT COUNT(*) n FROM card_requests WHERE submission_id = ?"), 0);
    assert.equal(await count("SELECT COUNT(*) n FROM plan_events WHERE submission_id = ?"), events, "no event");
    assert.equal((await database.prepare("SELECT paid_in_full_card FROM payment_plans WHERE submission_id = ?").bind(sub("awaiting_payment_split")).first<{ paid_in_full_card: number }>())?.paid_in_full_card, 0);
    assert.deepEqual(sent, [], "no alert");
  } finally { await proxy.dispose(); }
});

test("issue #180: a funds reviewer issues a card link directly at the full price (no card fee), full payment only, logged with who and why; the player pays it and is in", async () => {
  const { proxy, database, sent, flow, status, act } = await setupDb();
  try {
    const split = player("awaiting_payment_split"), id = sub("awaiting_payment_split");
    const issue = { action: "issue_card_link", invoiceUrl: INVOICE, reason: "Bank blocks international transfers; agreed on the call" };
    assert.equal((await planReview(database, id, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))?.canIssueCardLink, true);
    assert.equal((await planReview(database, id, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))?.standardPrice, "€2,500.00", "the card price is the program price: no card fee");
    assert.equal((await act("awaiting_payment_split", issue, OTHER_ADMIN)).status, 403, "funds reviewers only");
    assert.equal((await act("awaiting_payment_split", { ...issue, invoiceUrl: "http://not-secure.test/x" })).status, 400);
    assert.equal((await act("awaiting_payment_split", { ...issue, reason: " " })).status, 400, "a reason is required");
    assert.equal((await act("awaiting_payment_split", { ...issue, reason: "x".repeat(1001) })).status, 400);
    assert.equal((await act("awaiting_payment_split", { ...issue, price: "1" })).status, 400, "the price is never taken from the browser");
    sent.length = 0;
    assert.equal((await act("awaiting_payment_split", issue)).status, 200);
    assert.equal(await status("awaiting_payment_split"), "card_link_sent");
    const plan = await database.prepare("SELECT paid_in_full_card, split_saved_json FROM payment_plans WHERE submission_id = ?").bind(id).first<{ paid_in_full_card: number; split_saved_json: string }>();
    assert.equal(plan?.paid_in_full_card, 1, "full payment only");
    assert.deepEqual(JSON.parse(plan!.split_saved_json), { firstMinor: 125000, secondMinor: 125000, dueDate: null }, "the split is kept");
    const link = await database.prepare("SELECT invoice_url, price_minor, reason, issued_by, closed_at FROM card_links WHERE submission_id = ?").bind(id).first();
    assert.deepEqual(link, { invoice_url: INVOICE, price_minor: 250000, reason: issue.reason, issued_by: "lore", closed_at: null });
    const event = await database.prepare("SELECT actor_user_id, detail_json FROM plan_events WHERE submission_id = ? AND kind = 'card_link_issued'").bind(id).first<{ actor_user_id: string; detail_json: string }>();
    assert.equal(event?.actor_user_id, "lore");
    assert.deepEqual((({ by, reason, price }) => ({ by, reason, price }))(JSON.parse(event!.detail_json) as Record<string, unknown>), { by: "lore", reason: issue.reason, price: "€2,500.00" });
    assert.equal((await act("awaiting_payment_split", issue)).status, 409, "one link at a time");
    // On the player record: who issued it, why and the price.
    const review = await planReview(database, id, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() });
    assert.equal(review?.cardLinks.length, 1); assert.equal(review?.cardLinks[0].issuedBy, "Lore"); assert.equal(review?.cardLinks[0].reason, issue.reason); assert.equal(review?.cardLinks[0].price, "€2,500.00");
    assert.equal(review?.canIssueCardLink, false);
    // The player (and the separate payer) get the link: the price, never how it was worked out.
    assert.deepEqual(sent.map(mail => [mail.to, mail.subject]), [["pay-awaiting-payment-split@example.test", CARD_LINK_SUBJECT], ["payer@example.test", CARD_LINK_SUBJECT]]);
    assert.ok(sent[0].text.includes("€2,500.00") && sent[0].text.includes(INVOICE) && !sent[0].text.includes("2,625"));
    assert.match(sent[0].text, /As discussed, we've set up a secure card payment of €2,500\.00\. It covers your program in full and is the same price as bank transfer\./);
    assert.match(sent[0].text, /We confirm your place as soon as the payment shows\. The link is also on your payment screen\./);
    assert.match(sent[0].text, /Program[^]*?Amount[^]*?€2,500\.00/); assert.deepEqual(wordingProblems(sent[0].text, true), []); assert.doesNotMatch(sent[0].text, /5\s*%/);
    const screen = await paymentScreen(flow, split);
    assert.equal(screen?.card.invoiceUrl, INVOICE); assert.equal(screen?.card.price, "€2,500.00", "the card page shows the program price"); assert.equal(screen?.split, null); assert.equal(screen?.canUpload, false);
    assert.equal(await playerRedirect(database, split), "/player/payment");
    // Paid by card in full: Funds received closes the link.
    assert.equal((await act("awaiting_payment_split", { action: "record_payment", seq: 1, method: "card", amount: "2500", receivedOn: "2026-11-18", shopifyOrder: "#2001" })).status, 200);
    assert.equal((await act("awaiting_payment_split", { action: "funds_received" })).status, 200);
    assert.equal(await status("awaiting_payment_split"), "funds_received");
    assert.ok((await database.prepare("SELECT closed_at FROM card_links WHERE submission_id = ?").bind(id).first<{ closed_at: string }>())?.closed_at);
    assert.equal((await paymentScreen(flow, split))?.second, null, "full payment only: no second payment");

    // Not once a proof waits: the player is paying by bank transfer.
    const full = player("awaiting_payment");
    assert.equal((await uploadProof(await proofRequest(), flow, full)).status, 200);
    await database.prepare("UPDATE onboarding_submissions SET status = 'awaiting_payment' WHERE id = ?").bind(sub("awaiting_payment")).run();
    assert.equal((await act("awaiting_payment", issue)).status, 409);
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM card_links WHERE submission_id = ?").bind(sub("awaiting_payment")).first<{ n: number }>())?.n, 0);
  } finally { await proxy.dispose(); }
});

test("issue #180: a staff-issued card link: Invoice cancelled, then Return to bank transfer brings back the bank price", async () => {
  const { proxy, database, sent, flow, status, act } = await setupDb();
  try {
    const full = player("awaiting_payment");
    assert.equal((await act("awaiting_payment", { action: "issue_card_link", invoiceUrl: INVOICE, reason: "Agreed exception" })).status, 200);
    assert.equal((await act("awaiting_payment", { action: "return_to_bank" })).status, 409, "the unpaid invoice is not cancelled yet");
    assert.equal((await act("awaiting_payment", { action: "invoice_cancelled" })).status, 200);
    assert.equal((await act("awaiting_payment", { action: "invoice_cancelled" })).status, 409, "once");
    assert.equal((await paymentScreen(flow, full))?.card.invoiceUrl, null, "a cancelled invoice is not offered");
    sent.length = 0;
    assert.equal((await act("awaiting_payment", { action: "return_to_bank" })).status, 200);
    assert.equal(await status("awaiting_payment"), "awaiting_payment");
    assert.equal(sent[0].subject, CARD_RETURNED_SUBJECT);
    const plan = await database.prepare("SELECT paid_in_full_card FROM payment_plans WHERE submission_id = ?").bind(sub("awaiting_payment")).first();
    assert.deepEqual(plan, { paid_in_full_card: 0 });
    assert.equal((await paymentScreen(flow, full))?.canUpload, true);
    const kinds = (await database.prepare("SELECT kind FROM plan_events WHERE submission_id = ?").bind(sub("awaiting_payment")).all<{ kind: string }>()).results.map(row => row.kind);
    for (const kind of ["card_link_issued", "invoice_cancelled", "card_returned"]) assert.ok(kinds.includes(kind), kind);
  } finally { await proxy.dispose(); }
});

test("AC13 (a card request made before issue #180): the request switches a split to pay in full, Decline brings the split back, Approve sends the link, card Funds received unlocks the steps", async () => {
  const { proxy, database, sent, flow, status, act } = await setupDb();
  try {
    const split = player("awaiting_payment_split");
    assert.equal((await paymentScreen(flow, split))?.card.split, true);
    sent.length = 0;
    await oldRequest(database, "awaiting_payment_split", "other", "My bank blocks it");
    assert.equal(await status("awaiting_payment_split"), "card_requested");
    const plan = await database.prepare("SELECT paid_in_full_card, split_saved_json, split_first_minor FROM payment_plans WHERE submission_id = ?").bind(sub("awaiting_payment_split")).first<{ paid_in_full_card: number; split_saved_json: string; split_first_minor: number }>();
    assert.equal(plan?.paid_in_full_card, 1); assert.deepEqual(JSON.parse(plan!.split_saved_json), { firstMinor: 125000, secondMinor: 125000, dueDate: null }); assert.equal(plan?.split_first_minor, 125000);
    const stored = await database.prepare("SELECT reason, other_text, tick_terms, tick_cardholder FROM card_requests WHERE submission_id = ?").bind(sub("awaiting_payment_split")).first();
    assert.deepEqual(stored, { reason: "other", other_text: "My bank blocks it", tick_terms: 1, tick_cardholder: 1 });

    // In Card requested: only the payment screen; no upload; no second request; Funds received and a bank record refused.
    assert.equal(await playerRedirect(database, split), "/player/payment");
    assert.equal(await ownContactId(database, split.id), null, "the CV and footage APIs refuse");
    const requested = await paymentScreen(flow, split);
    assert.equal(requested?.canUpload, false); assert.equal(requested?.split, null, "pay in full at the standard price"); assert.equal(requested?.card.price, "€2,500.00", "issue #174: the standard price is the Price Book full price");
    assert.equal((await uploadProof(await proofRequest(), flow, split)).status, 409);
    assert.equal((await requestCard(ask(VALID), flow, split)).status, 410);
    assert.equal((await act("awaiting_payment_split", { action: "funds_received" })).status, 409);
    assert.equal((await act("awaiting_payment_split", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "2500", receivedOn: "2026-11-18" })).status, 409);

    // Only a funds reviewer acts. Contact first keeps Card requested and stamps the first action (12-hour target).
    assert.equal((await act("awaiting_payment_split", { action: "contact_first" }, OTHER_ADMIN)).status, 403);
    assert.equal((await act("awaiting_payment_split", { action: "contact_first" })).status, 200);
    assert.equal(await status("awaiting_payment_split"), "card_requested");
    const contacted = await database.prepare("SELECT action, first_action_at, closed_at FROM card_requests WHERE submission_id = ?").bind(sub("awaiting_payment_split")).first<{ action: string; first_action_at: string; closed_at: string | null }>();
    assert.equal(contacted?.action, "contact_first"); assert.ok(contacted?.first_action_at); assert.equal(contacted?.closed_at, null);
    assert.equal((await cardQueue(database)).length, 1, "still in the queue");

    // Decline (issue #361): a reason from the fixed list; the player (and the separate payer) reads only its sentence, never the admin's note. Awaiting payment, the split comes
    // back, the upload shows again.
    sent.length = 0;
    assert.equal((await act("awaiting_payment_split", { action: "decline_card", reason: "" })).status, 400);
    assert.equal((await act("awaiting_payment_split", { action: "decline_card", reason: "Try Wise for a low-cost transfer" })).status, 400, "free text is not a reason");
    assert.equal((await act("awaiting_payment_split", { action: "decline_card", reason: "bank_declined", note: "Use a Wise transfer" })).status, 200);
    assert.equal(await status("awaiting_payment_split"), "awaiting_payment");
    assert.deepEqual(sent.map(mail => [mail.to, mail.subject]), [["pay-awaiting-payment-split@example.test", CARD_DECLINED_SUBJECT], ["payer@example.test", CARD_DECLINED_SUBJECT]]);
    for (const mail of sent) {
      assert.ok(mail.text.includes("Your bank declined the card. Please pay by bank transfer."), "the reason's sentence");
      assert.ok(!/Wise/.test(mail.text) && !/Wise/.test(mail.html ?? ""), "the admin's note is never in the email");
    }
    const back = await paymentScreen(flow, split);
    assert.equal(back?.split?.first, "€1,250.00", "the split is back"); assert.equal(back?.canUpload, true); assert.equal(back?.card.declined, "Your bank declined the card. Please pay by bank transfer.");
    const declined = await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = 'card_declined'").bind(sub("awaiting_payment_split")).first<{ detail_json: string }>();
    const detail = JSON.parse(declined!.detail_json) as Record<string, unknown>;
    assert.ok(detail.requestId, "the request the decline answers");
    delete detail.requestId;
    assert.deepEqual(detail, { reason: "bank_declined", note: "Use a Wise transfer", splitRestored: true }, "the note stays in the team's event log");
    assert.equal((await database.prepare("SELECT paid_in_full_card FROM payment_plans WHERE submission_id = ?").bind(sub("awaiting_payment_split")).first<{ paid_in_full_card: number }>())?.paid_in_full_card, 0);
    assert.equal((await act("awaiting_payment_split", { action: "decline_card", reason: "bank_declined" })).status, 409, "a second click changes nothing");
    assert.equal((await cardQueue(database)).length, 0);

    // A new (older-style) request, then Approve with the Shopify invoice link: Card link sent, the player sees the link.
    await oldRequest(database, "awaiting_payment_split");
    sent.length = 0;
    assert.equal((await act("awaiting_payment_split", { action: "approve_card", invoiceUrl: "http://not-secure.test/x" })).status, 400);
    assert.equal((await act("awaiting_payment_split", { action: "approve_card", invoiceUrl: INVOICE })).status, 200);
    assert.equal(await status("awaiting_payment_split"), "card_link_sent");
    assert.equal((await paymentScreen(flow, split))?.card.invoiceUrl, INVOICE);
    assert.equal(sent[0].subject, CARD_LINK_SUBJECT); assert.match(sent[0].text, /€2,500.00/); assert.ok(sent[0].text.includes(INVOICE));
    assert.doesNotMatch(sent[0].text, /You asked to pay by card/, "13 card link request is retired: approving an older request sends the issued copy");
    assert.equal(await playerRedirect(database, split), "/player/payment", "Card link sent: still only the payment screen");

    // Card link sent: a return is refused until the invoice is cancelled; a bank record is refused; card needs the Shopify order number; short card blocked.
    assert.equal((await act("awaiting_payment_split", { action: "return_to_bank" })).status, 409);
    assert.equal((await act("awaiting_payment_split", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "2630", receivedOn: "2026-11-18" })).status, 409);
    assert.equal((await act("awaiting_payment_split", { action: "record_payment", seq: 1, method: "card", amount: "2630", receivedOn: "2026-11-18" })).status, 400);
    assert.equal((await act("awaiting_payment_split", { action: "funds_received" })).status, 409, "nothing recorded");
    assert.equal((await act("awaiting_payment_split", { action: "record_payment", seq: 1, method: "card", amount: "2400", receivedOn: "2026-11-18", shopifyOrder: "#1001" })).status, 200);
    const short = await act("awaiting_payment_split", { action: "funds_received" });
    assert.equal(short.status, 409); assert.equal((await short.json() as { amountStillDue: string }).amountStillDue, "€100.00", "card is the full price in full (issue #174: the agreed price, no standard price)");
    // The short card payment is not overwritten (review item 6): the rest is recorded as a second part, and the parts add up.
    assert.equal((await act("awaiting_payment_split", { action: "record_payment", seq: 1, method: "card", amount: "100", receivedOn: "2026-11-18", shopifyOrder: "#1001" })).status, 200);
    assert.equal((await act("awaiting_payment_split", { action: "record_payment", seq: 1, method: "card", amount: "1", receivedOn: "2026-11-18", shopifyOrder: "#1001" })).status, 409, "recorded in full: nothing more");
    assert.equal((await act("awaiting_payment_split", { action: "funds_received" }, OTHER_ADMIN)).status, 403);
    assert.equal((await act("awaiting_payment_split", { action: "funds_received" })).status, 200);
    assert.equal(await status("awaiting_payment_split"), "funds_received");
    const paid = await database.prepare("SELECT method, SUM(amount_minor) AS amount_minor, received_on, shopify_order FROM plan_payments WHERE submission_id = ? AND recorded_at IS NOT NULL").bind(sub("awaiting_payment_split")).first();
    assert.deepEqual(paid, { method: "card", amount_minor: 250000, received_on: "2026-11-18", shopify_order: "#1001" });
    assert.ok((await database.prepare("SELECT closed_at FROM card_requests WHERE submission_id = ? AND action = 'approved'").bind(sub("awaiting_payment_split")).first<{ closed_at: string }>())?.closed_at);
    // Issue #176: the card player meets the invoice details screen first, then Steps 1 to 5 open.
    assert.equal(await playerRedirect(database, split), "/player/invoice-details", "a card player gives the invoice details at Funds received");
    await database.prepare("INSERT INTO invoice_details(submission_id, account_id, legal_name, street, city, postcode, country, email, confirm_text, submitted_at) VALUES (?, ?, 'Pay', '1 St', 'Town', '1', 'US', 'pay@example.test', 'x', '2026-11-18')").bind(sub("awaiting_payment_split"), split.id).run();
    assert.equal(await playerRedirect(database, split), null, "a card player opens Steps 1 to 5 at Funds received");

    // AC18: the export holds the card events with their times, the reason and both ticks.
    const csv = await (await evidenceExport(new Request(`${ORIGIN}/api/approvals/x/evidence?format=json`, { headers: { host: "portal.test" } }), flow, REVIEWER, sub("awaiting_payment_split"))).json() as { events: { kind: string; at: string; detail: string }[] };
    const kinds = csv.events.map(event => event.kind);
    for (const kind of ["card_requested", "card_contact_first", "card_declined", "card_approved", "invoice_sent", "payment_recorded", "funds_received"]) assert.ok(kinds.includes(kind), kind);
    assert.ok(!kinds.includes("card_link_issued"));
    const first = csv.events.find(event => event.kind === "card_requested")!;
    assert.ok(first.at); assert.match(first.detail, /"reason":"other"/); assert.match(first.detail, /"tickTerms":true/); assert.match(first.detail, /"tickCardholder":true/);
    assert.equal(csv.events.filter(event => event.kind === "card_declined").length, 1, "the refused second decline wrote no event");
    assert.match(csv.events.find(event => event.kind === "invoice_sent")!.detail, /"by":"hand"/);
  } finally { await proxy.dispose(); }
});

test("AC13 (a card request made before issue #180): Return to bank transfer from Card link sent only after Invoice cancelled; the link goes away; the card API stays closed", async () => {
  const { proxy, database, sent, flow, status, act } = await setupDb();
  try {
    const full = player("awaiting_payment");
    assert.equal((await paymentScreen(flow, full))?.card.split, false, "pay in full: no switch notice");
    await oldRequest(database, "awaiting_payment", "prefer_card");
    // A return straight from Card requested works too (a transfer in progress).
    assert.equal((await act("awaiting_payment", { action: "return_to_bank" })).status, 200);
    assert.equal(await status("awaiting_payment"), "awaiting_payment");
    assert.equal((await paymentScreen(flow, full))?.card.returned, true);
    await oldRequest(database, "awaiting_payment");
    assert.equal((await act("awaiting_payment", { action: "approve_card", invoiceUrl: INVOICE })).status, 200);
    assert.equal((await act("awaiting_payment", { action: "return_to_bank" })).status, 409, "the unpaid invoice is not cancelled yet");
    assert.equal((await act("awaiting_payment", { action: "invoice_cancelled" })).status, 200);
    assert.equal((await act("awaiting_payment", { action: "invoice_cancelled" })).status, 409, "once");
    assert.equal((await paymentScreen(flow, full))?.card.invoiceUrl, null, "a cancelled invoice is not offered");
    sent.length = 0;
    assert.equal((await act("awaiting_payment", { action: "return_to_bank" })).status, 200);
    assert.equal(await status("awaiting_payment"), "awaiting_payment");
    assert.equal(sent[0].subject, CARD_RETURNED_SUBJECT);
    assert.equal((await database.prepare("SELECT invoice_url FROM card_requests WHERE submission_id = ? AND action = 'returned' AND invoice_cancelled_at IS NOT NULL").bind(sub("awaiting_payment")).first<{ invoice_url: string | null }>())?.invoice_url, null, "the link is removed");
    const review = await planReview(database, sub("awaiting_payment"), { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() });
    assert.equal(review?.card?.open, false); assert.equal(review?.paidInFullCard, false);
    const kinds = (await database.prepare("SELECT kind FROM plan_events WHERE submission_id = ?").bind(sub("awaiting_payment")).all<{ kind: string }>()).results.map(row => row.kind);
    for (const kind of ["card_returned", "invoice_cancelled", "invoice_sent"]) assert.ok(kinds.includes(kind), kind);

    // After the first payment (proof uploaded) and after the offer expiry the card API stays closed.
    assert.equal((await uploadProof(await proofRequest(), flow, full)).status, 200);
    assert.equal((await requestCard(ask(VALID), flow, full)).status, 410);
    const late: FlowDeps = { ...flow, now: () => Date.parse("2026-12-02T02:00:00Z") };
    assert.equal((await requestCard(ask(VALID), late, player("awaiting_payment_split"))).status, 410);
  } finally { await proxy.dispose(); }
});

Object.assign(globalThis, { React });
const visible = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");

test("card test (issue #596): a card link for a €2,500.00 program shows €2,500.00 in the email and on the card page; the player's payment screen has no card option before or after", async () => {
  const { proxy, database, sent, flow, act } = await setupDb();
  try {
    const full = player("awaiting_payment");
    const before = visible(renderToStaticMarkup(createElement(PaymentScreenView, { screen: (await paymentScreen(flow, full))!, playerName: "Pia" })));
    assert.deepEqual(wordingProblems(before), [], "no card option, request button or card word on the payment screen");
    assert.doesNotMatch(before, /card|5\s*%/i);
    sent.length = 0;
    assert.equal((await act("awaiting_payment", { action: "issue_card_link", invoiceUrl: INVOICE, reason: "Agreed with the family" })).status, 200);
    const mail = sent.find(row => row.subject === CARD_LINK_SUBJECT)!;
    assert.ok(mail.text.includes("€2,500.00") && !mail.text.includes("2,625"), "the email shows the program price");
    assert.match(mail.text, /It covers your program in full and is the same price as bank transfer\./);
    const page = visible(renderToStaticMarkup(createElement(PaymentScreenView, { screen: (await paymentScreen(flow, full))!, playerName: "Pia" })));
    assert.ok(page.includes("€2,500.00, paid in full") && !page.includes("2,625"), "the card page shows the program price");
    assert.match(renderToStaticMarkup(createElement(PaymentScreenView, { screen: (await paymentScreen(flow, full))!, playerName: "Pia" })), new RegExp(`href="${INVOICE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`), "a card link the team issued still shows");
    assert.equal((await database.prepare("SELECT price_minor FROM card_links WHERE submission_id = ?").bind(sub("awaiting_payment")).first<{ price_minor: number }>())?.price_minor, 250000);
  } finally { await proxy.dispose(); }
});

test("email 13 card link issued (spec 5.4): the copy word for word, the amount of that payment and what it covers; 13 card link request is switched off and never sent", () => {
  const base = { to: "ana@example.test", playerName: "Ana Silva", invoiceUrl: INVOICE, baseUrl: ORIGIN, requested: false, program: "Two Window" };
  const program = cardLinkMail({ ...base, price: "€2,500.00", covers: "program" });
  assert.ok(program.text.includes("As discussed, we've set up a secure card payment of €2,500.00. It covers your program in full and is the same price as bank transfer."));
  assert.ok(program.text.includes("We confirm your place as soon as the payment shows. The link is also on your payment screen."));
  assert.ok(program.text.includes("Program: Two Window\nAmount: €2,500.00"), "rows: Program, Amount");
  const second = cardLinkMail({ ...base, price: "€1,250.00", covers: "second" });
  assert.ok(second.text.includes("secure card payment of €1,250.00. It covers your second payment and"), "a split payment: the amount of that payment");
  assert.deepEqual(Object.values(CARD_COVERS), ["your program in full", "your first payment", "your second payment"]);
  const off = MAIL_SAMPLES.filter(sample => sample.off);
  assert.deepEqual(off.map(sample => sample.file), ["13-card-link-request.html", "x-welcome-pack.html", "x-welcome-pack-parent.html"], "only the retired templates are off (13 card link request, and the two stand-alone Welcome Pack emails of #602)");
  assert.ok(MAIL_SAMPLES.some(sample => sample.file === "13-card-link-issued.html" && !sample.off));
});
