import assert from "node:assert/strict";
import test from "node:test";
import { cardQueue, evidenceExport, paymentScreen, planAction, planReview, playerRedirect, requestCard, uploadProof } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { CARD_DECLINED_SUBJECT, CARD_LINK_SUBJECT, CARD_RETURNED_SUBJECT } from "../src/lib/payment-flow-mail";
import { ownContactId } from "../src/server/own-contact";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";
import { receiptFile } from "./onboarding-fixtures";

/*
 * Plan 0108, plan 2 (AC 9, 10, 12, 13, 18 card parts): the card request against a local D1, with a recording mailer and no network. The request, both ticks, the switch to pay in full
 * and the split coming back, Approve with the Shopify invoice link, Decline with a reason, Contact first, Invoice cancelled and Return to bank transfer, card Funds received, the
 * reviewer alert, the permission, the payment-screen-only gate in the card statuses and the evidence events.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), INVOICE = "https://fxp.myshopify.com/invoices/abc123";
const REVIEWER = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
const OTHER_ADMIN = { id: "admin-2", role: "admin", status: "active", mustChangePassword: false };
const player = (state: SeedState) => ({ id: `seed-pay-${state}`, role: "player", status: "active" });
const sub = seedSubmissionId;
const jsonRequest = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
const ask = (body: unknown) => jsonRequest("/api/player/payment/card", body);
const VALID = { reason: "fees", tickTerms: true, tickCardholder: true };
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
async function proofRequest() {
  const file = receiptFile(), form = new FormData(); form.set("proof", file, file.name);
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

test("AC12 / AC13: the form's rules, the request switches a split to pay in full, Decline brings the split back, Approve sends the link, card Funds received unlocks the steps", async () => {
  const { proxy, database, sent, flow, status, act } = await setupDb();
  try {
    const split = player("awaiting_payment_split");
    const before = await paymentScreen(flow, split);
    assert.equal(before?.canRequestCard, true); assert.equal(before?.card.split, true, "the form adds the switch notice for a split");

    // AC12: a reason is required, Other needs its text box, both ticks are required.
    for (const body of [{ ...VALID, reason: "" }, { ...VALID, reason: "other" }, { ...VALID, tickTerms: false }, { reason: "fees", tickTerms: true }, { ...VALID, standardPrice: "1" }])
      assert.equal((await requestCard(ask(body), flow, split)).status, 400, JSON.stringify(body));
    assert.equal(await status("awaiting_payment_split"), "awaiting_payment", "nothing changed");
    assert.equal((await requestCard(ask(VALID), flow, { ...split, role: "admin" })).status, 401);

    // AC13 / AC9: the request sets Card requested, switches to pay in full, keeps the split, alerts the reviewer in-app and by email.
    sent.length = 0;
    const done = await requestCard(ask({ reason: "other", otherText: "My bank blocks it", tickTerms: true, tickCardholder: true }), flow, split);
    assert.equal(done.status, 200, await done.clone().text());
    assert.equal(await status("awaiting_payment_split"), "card_requested");
    const plan = await database.prepare("SELECT paid_in_full_card, split_saved_json, split_first_minor FROM payment_plans WHERE submission_id = ?").bind(sub("awaiting_payment_split")).first<{ paid_in_full_card: number; split_saved_json: string; split_first_minor: number }>();
    assert.equal(plan?.paid_in_full_card, 1); assert.deepEqual(JSON.parse(plan!.split_saved_json), { firstMinor: 125000, secondMinor: 125000, dueDate: null }); assert.equal(plan?.split_first_minor, 125000);
    assert.deepEqual(sent.map(mail => [mail.to, mail.subject]), [["lore@example.test", "Card request to review: Pay awaiting payment split"]]);
    assert.match(sent[0].text, /Other: My bank blocks it/);
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM notifications WHERE account_id = 'lore' AND kind = 'payment_card'").first<{ n: number }>())?.n, 1);
    const stored = await database.prepare("SELECT reason, other_text, tick_terms, tick_cardholder FROM card_requests WHERE submission_id = ?").bind(sub("awaiting_payment_split")).first();
    assert.deepEqual(stored, { reason: "other", other_text: "My bank blocks it", tick_terms: 1, tick_cardholder: 1 });

    // In Card requested: only the payment screen; no upload; no second request; Funds received and a bank record refused.
    assert.equal(await playerRedirect(database, split), "/player/payment");
    assert.equal(await ownContactId(database, split.id), null, "the CV and footage APIs refuse");
    const requested = await paymentScreen(flow, split);
    assert.equal(requested?.canUpload, false); assert.equal(requested?.canRequestCard, false); assert.equal(requested?.split, null, "pay in full at the standard price");
    assert.equal((await uploadProof(await proofRequest(), flow, split)).status, 409);
    assert.equal((await requestCard(ask(VALID), flow, split)).status, 409);
    assert.equal((await act("awaiting_payment_split", { action: "funds_received" })).status, 409);
    assert.equal((await act("awaiting_payment_split", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "2500", receivedOn: "2026-11-18" })).status, 409);

    // Only a funds reviewer acts. Contact first keeps Card requested and stamps the first action (12-hour target).
    assert.equal((await act("awaiting_payment_split", { action: "contact_first" }, OTHER_ADMIN)).status, 403);
    assert.equal((await act("awaiting_payment_split", { action: "contact_first" })).status, 200);
    assert.equal(await status("awaiting_payment_split"), "card_requested");
    const contacted = await database.prepare("SELECT action, first_action_at, closed_at FROM card_requests WHERE submission_id = ?").bind(sub("awaiting_payment_split")).first<{ action: string; first_action_at: string; closed_at: string | null }>();
    assert.equal(contacted?.action, "contact_first"); assert.ok(contacted?.first_action_at); assert.equal(contacted?.closed_at, null);
    assert.equal((await cardQueue(database)).length, 1, "still in the queue");

    // Decline: the reason goes to the player (and the separate payer), Awaiting payment, the split comes back, the upload shows again.
    sent.length = 0;
    assert.equal((await act("awaiting_payment_split", { action: "decline_card", reason: "" })).status, 400);
    assert.equal((await act("awaiting_payment_split", { action: "decline_card", reason: "Try Wise for a low-cost transfer" })).status, 200);
    assert.equal(await status("awaiting_payment_split"), "awaiting_payment");
    assert.deepEqual(sent.map(mail => [mail.to, mail.subject]), [["pay-awaiting-payment-split@example.test", CARD_DECLINED_SUBJECT], ["payer@example.test", CARD_DECLINED_SUBJECT]]);
    assert.match(sent[0].text, /Try Wise for a low-cost transfer/);
    const back = await paymentScreen(flow, split);
    assert.equal(back?.split?.first, "€1,250.00", "the split is back"); assert.equal(back?.canUpload, true); assert.equal(back?.card.declined, "Try Wise for a low-cost transfer");
    assert.equal((await database.prepare("SELECT paid_in_full_card FROM payment_plans WHERE submission_id = ?").bind(sub("awaiting_payment_split")).first<{ paid_in_full_card: number }>())?.paid_in_full_card, 0);
    assert.equal((await act("awaiting_payment_split", { action: "decline_card", reason: "again" })).status, 409, "a second click changes nothing");
    assert.equal((await cardQueue(database)).length, 0);

    // A new request, then Approve with the Shopify invoice link: Card link sent, the player sees the link.
    assert.equal((await requestCard(ask(VALID), flow, split)).status, 200);
    sent.length = 0;
    assert.equal((await act("awaiting_payment_split", { action: "approve_card", invoiceUrl: "http://not-secure.test/x" })).status, 400);
    assert.equal((await act("awaiting_payment_split", { action: "approve_card", invoiceUrl: INVOICE })).status, 200);
    assert.equal(await status("awaiting_payment_split"), "card_link_sent");
    assert.equal((await paymentScreen(flow, split))?.card.invoiceUrl, INVOICE);
    assert.equal(sent[0].subject, CARD_LINK_SUBJECT); assert.match(sent[0].text, /€2,630.00/); assert.ok(sent[0].text.includes(INVOICE));
    assert.equal(await playerRedirect(database, split), "/player/payment", "Card link sent: still only the payment screen");

    // Card link sent: a return is refused until the invoice is cancelled; a bank record is refused; card needs the Shopify order number; short card blocked.
    assert.equal((await act("awaiting_payment_split", { action: "return_to_bank" })).status, 409);
    assert.equal((await act("awaiting_payment_split", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "2630", receivedOn: "2026-11-18" })).status, 409);
    assert.equal((await act("awaiting_payment_split", { action: "record_payment", seq: 1, method: "card", amount: "2630", receivedOn: "2026-11-18" })).status, 400);
    assert.equal((await act("awaiting_payment_split", { action: "funds_received" })).status, 409, "nothing recorded");
    assert.equal((await act("awaiting_payment_split", { action: "record_payment", seq: 1, method: "card", amount: "2500", receivedOn: "2026-11-18", shopifyOrder: "#1001" })).status, 200);
    const short = await act("awaiting_payment_split", { action: "funds_received" });
    assert.equal(short.status, 409); assert.equal((await short.json() as { amountStillDue: string }).amountStillDue, "€130.00", "card is the standard price in full");
    // The short card payment is not overwritten (review item 6): the rest is recorded as a second part, and the parts add up.
    assert.equal((await act("awaiting_payment_split", { action: "record_payment", seq: 1, method: "card", amount: "130", receivedOn: "2026-11-18", shopifyOrder: "#1001" })).status, 200);
    assert.equal((await act("awaiting_payment_split", { action: "record_payment", seq: 1, method: "card", amount: "1", receivedOn: "2026-11-18", shopifyOrder: "#1001" })).status, 409, "recorded in full: nothing more");
    assert.equal((await act("awaiting_payment_split", { action: "funds_received" }, OTHER_ADMIN)).status, 403);
    assert.equal((await act("awaiting_payment_split", { action: "funds_received" })).status, 200);
    assert.equal(await status("awaiting_payment_split"), "funds_received");
    const paid = await database.prepare("SELECT method, SUM(amount_minor) AS amount_minor, received_on, shopify_order FROM plan_payments WHERE submission_id = ? AND recorded_at IS NOT NULL").bind(sub("awaiting_payment_split")).first();
    assert.deepEqual(paid, { method: "card", amount_minor: 263000, received_on: "2026-11-18", shopify_order: "#1001" });
    assert.ok((await database.prepare("SELECT closed_at FROM card_requests WHERE submission_id = ? AND action = 'approved'").bind(sub("awaiting_payment_split")).first<{ closed_at: string }>())?.closed_at);
    // Issue #176: the card player meets the invoice details screen first, then Steps 1 to 5 open.
    assert.equal(await playerRedirect(database, split), "/player/invoice-details", "a card player gives the invoice details at Funds received");
    await database.prepare("INSERT INTO invoice_details(submission_id, account_id, legal_name, street, city, postcode, country, email, confirm_text, submitted_at) VALUES (?, ?, 'Pay', '1 St', 'Town', '1', 'US', 'pay@example.test', 'x', '2026-11-18')").bind(sub("awaiting_payment_split"), split.id).run();
    assert.equal(await playerRedirect(database, split), null, "a card player opens Steps 1 to 5 at Funds received");

    // AC18: the export holds the card events with their times, the reason and both ticks.
    const csv = await (await evidenceExport(new Request(`${ORIGIN}/api/approvals/x/evidence?format=json`, { headers: { host: "portal.test" } }), flow, REVIEWER, sub("awaiting_payment_split"))).json() as { events: { kind: string; at: string; detail: string }[] };
    const kinds = csv.events.map(event => event.kind);
    for (const kind of ["card_requested", "card_contact_first", "card_declined", "card_approved", "invoice_sent", "payment_recorded", "funds_received"]) assert.ok(kinds.includes(kind), kind);
    const first = csv.events.find(event => event.kind === "card_requested")!;
    assert.ok(first.at); assert.match(first.detail, /"reason":"other"/); assert.match(first.detail, /"tickTerms":true/); assert.match(first.detail, /"tickCardholder":true/);
    assert.equal(csv.events.filter(event => event.kind === "card_declined").length, 1, "the refused second decline wrote no event");
    assert.match(csv.events.find(event => event.kind === "invoice_sent")!.detail, /"by":"hand"/);
  } finally { await proxy.dispose(); }
});

test("AC13: Return to bank transfer from Card link sent only after Invoice cancelled; the link goes away; no card button after the first payment or after expiry", async () => {
  const { proxy, database, sent, flow, status, act } = await setupDb();
  try {
    const full = player("awaiting_payment");
    assert.equal((await paymentScreen(flow, full))?.card.split, false, "pay in full: no switch notice");
    assert.equal((await requestCard(ask({ reason: "prefer_card", tickTerms: true, tickCardholder: true }), flow, full)).status, 200);
    // A return straight from Card requested works too (a transfer in progress).
    assert.equal((await act("awaiting_payment", { action: "return_to_bank" })).status, 200);
    assert.equal(await status("awaiting_payment"), "awaiting_payment");
    assert.equal((await paymentScreen(flow, full))?.card.returned, true);
    assert.equal((await requestCard(ask(VALID), flow, full)).status, 200);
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
    const review = await planReview(database, sub("awaiting_payment"), { id: "lore", reviewer: true });
    assert.equal(review?.card?.open, false); assert.equal(review?.paidInFullCard, false);
    const kinds = (await database.prepare("SELECT kind FROM plan_events WHERE submission_id = ?").bind(sub("awaiting_payment")).all<{ kind: string }>()).results.map(row => row.kind);
    for (const kind of ["card_returned", "invoice_cancelled", "invoice_sent"]) assert.ok(kinds.includes(kind), kind);

    // After the first payment (proof uploaded) the button does not show and a request is refused.
    assert.equal((await uploadProof(await proofRequest(), flow, full)).status, 200);
    assert.equal((await paymentScreen(flow, full))?.canRequestCard, false);
    assert.equal((await requestCard(ask(VALID), flow, full)).status, 409);

    // After the offer expiry: no card request.
    const late: FlowDeps = { ...flow, now: () => Date.parse("2026-12-02T02:00:00Z") };
    const split = player("awaiting_payment_split");
    assert.equal((await paymentScreen(late, split))?.canRequestCard, false);
    assert.equal((await requestCard(ask(VALID), late, split)).status, 409);
  } finally { await proxy.dispose(); }
});
