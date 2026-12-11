import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ParentPage } from "../src/components/parent-page";
import { PaymentScreenView } from "../src/components/payment-screen";
import { PARENT_COPY, parentAgreedLine, parentOpenLine } from "../src/lib/parent-view";
import { PARENT_PICK_WHEN, PICK_WHEN, TERMS_VERSION } from "../src/lib/payment-plan";
import { submitInvoiceDetails } from "../src/server/invoice-details";
import { DUE_HELP, PARENT_DUE_HELP, PAY_HREF, PLAYER_PAYMENT_TARGET, parentPaymentTarget, parentProofPath } from "../src/lib/payment-target";
import { PAY_HREF as UNPAID_PAY_HREF } from "../src/components/unpaid-home";
import { PARENT_TERMS_AGREED, PARENT_TERMS_LATER, PARENT_TERMS_WITH_PROOF, parentAcceptTerms, parentActions, parentCanPay, parentPayablePlan, parentPaymentScreen, parentUploadProof, parentView } from "../src/server/parent-view";
import { PARENT_PROOF_NOTICE_TITLE, PARENT_TERMS_NOTICE_TITLE, evidenceRows, paymentScreen, planAction, planReview, uploadProof } from "../src/server/payment-flow";
import { proofSenderLabel, rejectedNotice } from "../src/components/payment-plan-review";
import type { Mail } from "../src/lib/approval-notice";
import type { FlowDeps } from "../src/server/payment-flow";
import { requestPlanChange } from "../src/server/plan-change-request";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { receiptFile } from "./onboarding-fixtures";
import { openPortalDb } from "./portal-db";

/*
 * Issue #502 (PR B), decision 7 and criterion 6: a parent of an unpaid new-flow registration gets the player's payment screen for that child and can send the proof. The server allows it
 * only for a parent linked to that child, on that child's own plan, while the plan is unpaid; every other parent, plan or state is refused with 403. The proof's events name the parent.
 * Nothing else opens: no plan edit, no plan action, no player route. A paid child's and a migrated child's parent keep the read-only page. Local D1 and R2, a fixed clock, no network.
 */
Object.assign(globalThis, { React });
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-25T10:00:00Z"), AT = new Date(NOW).toISOString();
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error, warn = console.warn; console.log = console.error = console.warn = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; console.warn = warn; } };
const child = (state: SeedState) => `seed-pay-${state}`;
const PARENT = { id: "parent-1", role: "parent", status: "active", mustChangePassword: false };
const OTHER_PARENT = { id: "parent-2", role: "parent", status: "active", mustChangePassword: false };
const MIGRATED = "migrated-kid";

async function seeded(states: SeedState[]) {
  const opened = await openPortalDb(), { database, files } = opened, sent: Mail[] = [];
  await run(database, seedSettingsSql(AT));
  for (const state of states) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: AT, offerExpiresOn: "2026-11-30" }));
  const account = (id: string, name: string, role: string) => database.prepare("INSERT INTO account (id, name, email, emailVerified, role, status, password_reset_required, must_change_password) VALUES (?, ?, ?, 1, ?, 'active', 0, 0)")
    .bind(id, name, `${id}@example.test`, role);
  await database.batch([account("parent-1", "Gina Guardian", "parent"), account("parent-2", "Otto Other", "parent"), account("admin-1", "Ada Admin", "admin"), account(MIGRATED, "Mia Migrated", "player")]);
  const link = (parentId: string, state: SeedState) => database.batch([
    database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES (?, ?)").bind(parentId, child(state)),
    database.prepare("UPDATE payment_plans SET parent_account_id = ? WHERE submission_id = ?").bind(parentId, seedSubmissionId(state)),
  ]);
  const flow: FlowDeps = { database, files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW, flowEnabled: async () => true };
  const proof = async (childId: string, user: Parameters<typeof parentUploadProof>[2], headers: Record<string, string> = { origin: ORIGIN }, parts: Record<string, string> = {}) => {
    const form = new FormData(); form.set("proof", receiptFile(), "proof.png"); form.set("terms", TERMS_VERSION);
    for (const [key, value] of Object.entries(parts)) form.set(key, value);
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
    const request = new Request(`${ORIGIN}${parentProofPath(childId)}`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), host: "portal.test", ...headers } });
    return quietly(() => parentUploadProof(request, flow, user, childId));
  };
  const events = async (state: SeedState, kind: string) => (await database.prepare("SELECT actor_user_id, detail_json FROM plan_events WHERE submission_id = ? AND kind = ? ORDER BY at, rowid")
    .bind(seedSubmissionId(state), kind).all<{ actor_user_id: string | null; detail_json: string }>()).results;
  const status = async (state: SeedState) => (await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(seedSubmissionId(state)).first<{ status: string }>())?.status;
  const playerProof = async (state: SeedState, parts: Record<string, string> = {}) => {
    const form = new FormData(); form.set("proof", receiptFile(), "proof.png"); form.set("terms", TERMS_VERSION);
    for (const [key, value] of Object.entries(parts)) form.set(key, value);
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
    const request = new Request(`${ORIGIN}/api/player/payment/proof`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), host: "portal.test", origin: ORIGIN } });
    return quietly(() => uploadProof(request, flow, { id: child(state), role: "player", status: "active" }));
  };
  await database.prepare("UPDATE account SET is_funds_reviewer = 1 WHERE id = 'admin-1'").run();
  const reject = (state: SeedState, paymentId: string, reason: string) => quietly(() => planAction(new Request(`${ORIGIN}/api/approvals/${seedSubmissionId(state)}/plan`, {
    method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify({ action: "reject_proof", paymentId, reason }) }),
  flow, { id: "admin-1", role: "admin", status: "active", mustChangePassword: false }, seedSubmissionId(state)));
  return { ...opened, flow, link, proof, events, status, sent, playerProof, reject };
}

test("a parent of an unpaid new-flow child sees the player's payment screen and sends the proof; the events name the parent", async () => {
  const s = await seeded(["awaiting_payment"]);
  try {
    await s.link("parent-1", "awaiting_payment");
    const screen = await quietly(() => parentPaymentScreen(s.flow, PARENT, child("awaiting_payment")));
    const players = await quietly(() => paymentScreen(s.flow, { id: child("awaiting_payment"), role: "player", status: "active" }));
    assert.ok(screen, "the screen shows");
    assert.deepEqual([screen.status, screen.canUpload, screen.reference, screen.price], [players?.status, true, players?.reference, players?.price], "the player's own screen: amount, reference");
    assert.deepEqual(screen.banks, players?.banks, "the same bank details");

    const sent = await s.proof(child("awaiting_payment"), PARENT);
    assert.equal(sent.status, 200, await sent.clone().text());
    assert.equal(await s.status("awaiting_payment"), "proof_uploaded");
    const uploaded = await s.events("awaiting_payment", "proof_uploaded");
    assert.equal(uploaded.length, 1);
    assert.equal(uploaded[0].actor_user_id, "parent-1", "the audit row names the parent");
    assert.equal(JSON.parse(uploaded[0].detail_json).by, "parent");
    assert.equal(JSON.parse(uploaded[0].detail_json).terms, TERMS_VERSION, "the parent's tick carries the Terms version");
    const stored = await s.database.prepare("SELECT file_key FROM plan_payments WHERE submission_id = ? AND seq = 1").bind(seedSubmissionId("awaiting_payment")).first<{ file_key: string }>();
    assert.ok(stored && await s.files.get(stored.file_key), "the file is in the private bucket");

    // On review now: the parent page is read only again, and a second proof is refused.
    assert.equal(await quietly(() => parentPaymentScreen(s.flow, PARENT, child("awaiting_payment"))), null);
    assert.equal((await s.proof(child("awaiting_payment"), PARENT)).status, 409, "done already: 409, nothing written");
  } finally { await s.proxy.dispose(); }
});

test("every other parent, plan, state or session is refused: another child's parent gets 403 for the same child, an unconfirmed link 403, a removed link 403", async () => {
  const s = await seeded(["awaiting_payment", "awaiting_payment_split"]);
  try {
    await s.link("parent-1", "awaiting_payment");
    await s.link("parent-2", "awaiting_payment_split");
    // A parent of a different child, for this child's plan.
    assert.equal((await s.proof(child("awaiting_payment"), OTHER_PARENT)).status, 403);
    assert.equal(await quietly(() => parentPaymentScreen(s.flow, OTHER_PARENT, child("awaiting_payment"))), null);
    // Linked in parent_links but the plan does not name this parent (not confirmed for this registration).
    await s.database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES ('parent-2', ?)").bind(child("awaiting_payment")).run();
    assert.equal(await parentPayablePlan(s.database, "parent-2", child("awaiting_payment")), null);
    assert.equal((await s.proof(child("awaiting_payment"), OTHER_PARENT)).status, 403);
    // Unknown and malformed ids.
    assert.equal((await s.proof("no-such-child", PARENT)).status, 403);
    assert.equal((await s.proof("../etc", PARENT)).status, 403);
    // Sessions: only an active parent who has set a password, same origin.
    assert.equal((await s.proof(child("awaiting_payment"), null)).status, 401);
    assert.equal((await s.proof(child("awaiting_payment"), { ...PARENT, mustChangePassword: true })).status, 401, "the password is not set yet");
    assert.equal((await s.proof(child("awaiting_payment"), { ...PARENT, status: "disabled" })).status, 401);
    assert.equal((await s.proof(child("awaiting_payment"), { id: child("awaiting_payment"), role: "player", status: "active" })).status, 403, "the player uses their own route");
    assert.equal((await s.proof(child("awaiting_payment"), { id: "admin-1", role: "admin", status: "active" })).status, 403);
    assert.equal((await s.proof(child("awaiting_payment"), PARENT, { origin: "https://evil.test" })).status, 403, "cross-site");
    assert.equal(await s.status("awaiting_payment"), "awaiting_payment", "nothing was written");
    assert.equal((await s.events("awaiting_payment", "proof_uploaded")).length, 0);
    // The link removed: access ends at the next request.
    await s.database.prepare("DELETE FROM parent_links WHERE parent_account_id = 'parent-1'").run();
    assert.equal((await s.proof(child("awaiting_payment"), PARENT)).status, 403);
    assert.equal(await quietly(() => parentPaymentScreen(s.flow, PARENT, child("awaiting_payment"))), null);
  } finally { await s.proxy.dispose(); }
});

test("a parent cannot edit, approve or act on the plan, and the player's own routes stay closed to a parent", async () => {
  const s = await seeded(["awaiting_payment"]);
  try {
    await s.link("parent-1", "awaiting_payment");
    const id = seedSubmissionId("awaiting_payment");
    const json = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
    for (const body of [{ action: "approve_split" }, { action: "record_payment", seq: 1, method: "bank_transfer", amount: "100", currency: "EUR", receivedOn: "2026-11-25" }, { action: "change_plan" }])
      assert.equal((await quietly(() => planAction(json(`/api/approvals/${id}/plan`, body), s.flow, PARENT, id))).status, 403, JSON.stringify(body));
    assert.equal((await quietly(() => requestPlanChange(json("/api/player/payment/plan-change-request", { message: "Please change it" }), s.flow, PARENT))).status, 401, "plan change requests stay the player's");
    const form = new FormData(); form.set("proof", receiptFile(), "proof.png"); form.set("terms", TERMS_VERSION);
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
    const viaPlayerRoute = new Request(`${ORIGIN}/api/player/payment/proof`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, origin: ORIGIN, host: "portal.test" } });
    assert.equal((await quietly(() => uploadProof(viaPlayerRoute, s.flow, PARENT))).status, 401, "the player's proof route refuses a parent");
    assert.equal(await s.status("awaiting_payment"), "awaiting_payment");
  } finally { await s.proxy.dispose(); }
});

test("a paid child's parent and a migrated child's parent keep the read-only page and cannot send a proof", async () => {
  const s = await seeded(["funds_received", "card_link_sent", "expired"]);
  try {
    await s.link("parent-1", "funds_received");
    await s.link("parent-1", "expired");
    await s.link("parent-2", "card_link_sent");
    await s.database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES ('parent-1', ?)").bind(MIGRATED).run();
    for (const id of [child("funds_received"), child("expired"), MIGRATED]) {
      assert.equal(await quietly(() => parentPaymentScreen(s.flow, PARENT, id)), null, id);
      assert.equal((await s.proof(id, PARENT)).status, id === MIGRATED ? 403 : 409, id);
    }
    // The page data is the same read-only view as before (#270): the migrated child has no plan, the paid child shows Paid.
    const view = await quietly(() => parentView({ database: s.database, zone: "UTC", now: () => NOW }, "parent-1"));
    assert.equal(view.find(row => row.id === MIGRATED)?.payment, null);
    assert.match(view.find(row => row.id === child("funds_received"))?.payment?.label ?? "", /paid/i);
    // Card link sent: the screen shows (the Shopify link to pay by card), but no proof can be sent.
    const card = await quietly(() => parentPaymentScreen(s.flow, OTHER_PARENT, child("card_link_sent")));
    assert.equal(card?.status, "card_link_sent");
    assert.equal((await s.proof(child("card_link_sent"), OTHER_PARENT)).status, 409);
  } finally { await s.proxy.dispose(); }
});

test("the markup: /parent shows the player's payment screen for that child, posting to the parent's route, without the plan change request; others stay read only", async () => {
  assert.equal(PAY_HREF, UNPAID_PAY_HREF);
  assert.deepEqual(PLAYER_PAYMENT_TARGET, { proofUrl: "/api/player/payment/proof", homeHref: "/player/home", doneHref: "/player/home?step=onboarding" });
  assert.deepEqual(parentPaymentTarget("kid 1"), { proofUrl: "/api/parent/children/kid%201/payment/proof", homeHref: "/parent", doneHref: "/parent", parent: true });
  const s = await seeded(["awaiting_payment"]);
  try {
    await s.link("parent-1", "awaiting_payment");
    const screen = (await quietly(() => parentPaymentScreen(s.flow, PARENT, child("awaiting_payment"))))!;
    const items = await quietly(() => parentView({ database: s.database, zone: "UTC", now: () => NOW }, "parent-1"));
    const pay = { [child("awaiting_payment")]: createElement(PaymentScreenView, { screen, parent: parentPaymentTarget(child("awaiting_payment")) }) };
    const html = renderToStaticMarkup(createElement(ParentPage, { parentName: "Gina Guardian", invoicing: true, items, pay, actions: parentActions(screen) }));
    assert.match(html, /ds-player-shell/);
    assert.ok(html.includes(PARENT_COPY.payOpen.replace("'", "&#x27;")));
    assert.ok(html.includes(screen.reference), "the reference");
    assert.match(html, /href="\/parent"/, "the wizard's back tile goes to /parent");
    assert.doesNotMatch(html, /Request a change to my plan/);
    assert.doesNotMatch(html, new RegExp(`>${PARENT_COPY.payments}</h2>`), "the payment line is replaced by the screen");
    const player = renderToStaticMarkup(createElement(PaymentScreenView, { screen, embedded: true }));
    assert.match(player, /Request a change to my plan/, "the player's screen keeps it");
    const readOnly = renderToStaticMarkup(createElement(ParentPage, { parentName: "Gina Guardian", invoicing: true, items }));
    assert.ok(readOnly.includes(PARENT_COPY.readOnly));
    assert.ok(!readOnly.includes(screen.reference));
  } finally { await s.proxy.dispose(); }
});

test("QA check 1: staff see the parent as the actor of a parent's proof (payment line and evidence log); a player's proof still says Player", async () => {
  const s = await seeded(["awaiting_payment", "awaiting_payment_split"]);
  try {
    await s.link("parent-1", "awaiting_payment");
    assert.equal((await s.proof(child("awaiting_payment"), PARENT)).status, 200);
    assert.equal((await s.playerProof("awaiting_payment_split")).status, 200);
    const viewer = { id: "admin-1", reviewer: true, admin: true };
    const parents = (await planReview(s.database, seedSubmissionId("awaiting_payment"), viewer))!, players = (await planReview(s.database, seedSubmissionId("awaiting_payment_split"), viewer))!;
    assert.equal(parents.payments[0].sentBy, "parent");
    assert.equal(players.payments[0].sentBy, "player");
    assert.equal(`${proofSenderLabel(parents.payments[0].sentBy)} ticked they sent`, "Parent ticked they sent");
    assert.equal(`${proofSenderLabel(players.payments[0].sentBy)} ticked they sent`, "Player ticked they sent");
    assert.equal(parents.events.find(event => event.kind === "proof_uploaded")?.actor, "Parent · Gina Guardian", "the evidence log's By column");
    assert.equal(players.events.find(event => event.kind === "proof_uploaded")?.actor, "Pay awaiting payment split", "a player is named as before");
    const csv = await evidenceRows(s.database, seedSubmissionId("awaiting_payment"));
    assert.equal(csv?.find(row => row.kind === "proof_uploaded")?.actor, "Parent · Gina Guardian", "the evidence export records the parent");
  } finally { await s.proxy.dispose(); }
});

test("QA check 1: rejecting a parent's proof emails that parent the reason, and the staff notice names who was told", async () => {
  const s = await seeded(["awaiting_payment", "awaiting_payment_split"]);
  try {
    await s.link("parent-1", "awaiting_payment");
    await s.link("parent-2", "awaiting_payment_split");
    assert.equal((await s.proof(child("awaiting_payment"), PARENT)).status, 200);
    assert.equal((await s.playerProof("awaiting_payment_split")).status, 200);
    const paymentOf = async (state: SeedState) => (await s.database.prepare("SELECT id FROM plan_payments WHERE submission_id = ?").bind(seedSubmissionId(state)).first<{ id: string }>())!.id;
    s.sent.length = 0;
    assert.equal((await s.reject("awaiting_payment", await paymentOf("awaiting_payment"), "The reference is missing")).status, 200);
    const toParent = s.sent.filter(mail => mail.to === "parent-1@example.test");
    assert.equal(toParent.length, 1, "the parent who sent it is told");
    assert.match(toParent[0].html ?? "", /The reference is missing\./);
    assert.match(toParent[0].html ?? "", /\/parent/);
    assert.ok(s.sent.some(mail => mail.to !== "parent-1@example.test"), "the player is still told");
    assert.ok((await s.events("awaiting_payment", "email_sent")).some(row => { const detail = JSON.parse(row.detail_json); return detail.recipient === "parent" && detail.template === "proof_rejected_parent"; }), "the parent mail is in the evidence log");
    // The parent's screen is open again, with the reason.
    assert.equal((await quietly(() => parentPaymentScreen(s.flow, PARENT, child("awaiting_payment"))))?.rejection, "The reference is missing");
    // A player's proof: no parent mail (parent-2 is linked but did not send it).
    s.sent.length = 0;
    assert.equal((await s.reject("awaiting_payment_split", await paymentOf("awaiting_payment_split"), "Wrong amount")).status, 200);
    assert.equal(s.sent.filter(mail => mail.to === "parent-2@example.test").length, 0);
    assert.equal(rejectedNotice("parent"), "Proof rejected. The parent who sent it and the player were told why.");
    assert.equal(rejectedNotice("player"), "Proof rejected. The player was told why.");
  } finally { await s.proxy.dispose(); }
});

test("QA check 1: \"You can pay …\" shows only when the parent can act now (send a proof or pay an open card link)", async () => {
  const s = await seeded(["awaiting_payment", "card_requested", "card_link_sent"]);
  try {
    for (const state of ["awaiting_payment", "card_requested", "card_link_sent"] as const) await s.link("parent-1", state);
    const screen = async (state: SeedState) => (await quietly(() => parentPaymentScreen(s.flow, PARENT, child(state))))!;
    assert.equal(parentCanPay(await screen("awaiting_payment")), true);
    assert.equal(parentCanPay(await screen("card_requested")), false, "card requested: nothing to do but wait");
    const link = await screen("card_link_sent");
    assert.equal(parentCanPay(link), !!link.card.invoiceUrl, "card link sent: only with an open link");
    const items = await quietly(() => parentView({ database: s.database, zone: "UTC", now: () => NOW }, "parent-1"));
    const requested = await screen("card_requested");
    const html = (payOpen: boolean) => renderToStaticMarkup(createElement(ParentPage, { parentName: "Gina Guardian", invoicing: true, items,
      pay: { [child("card_requested")]: createElement(PaymentScreenView, { screen: requested, parent: parentPaymentTarget(child("card_requested")) }) }, actions: payOpen ? { pay: true, terms: false, pick: false } : null }));
    assert.ok(html(false).includes(PARENT_COPY.readOnly) && !html(false).includes("You can pay"), "a card request alone: read-only line");
    assert.ok(html(true).includes("You can pay"));
  } finally { await s.proxy.dispose(); }
});

/*
 * Owner decision (11 Dec 2026): a linked parent may also accept the Terms of Service and pick the second payment date. Both go with the proof, as on the player's path (the "I sent it"
 * tick accepts the Terms; the date is picked with the first proof), so they share every rule and server check of `planProofUpload`. Once only, with who did it kept.
 */
async function termsAndPick(s: Awaited<ReturnType<typeof seeded>>) {
  // A plain Split that needs the pick, with the Terms not yet accepted.
  const id = seedSubmissionId("awaiting_payment_split");
  await s.database.batch([
    s.database.prepare("UPDATE payment_plans SET terms_accepted_at = NULL, terms_version = NULL, split_due_date = NULL, schedule_json = NULL WHERE submission_id = ?").bind(id),
    s.database.prepare("INSERT INTO payment_plan_extras(submission_id, second_due_pick_required) VALUES (?, 1) ON CONFLICT(submission_id) DO UPDATE SET second_due_pick_required = 1, second_due_picked_at = NULL, second_due_picked_by = NULL, terms_accepted_by = NULL").bind(id),
  ]);
  await s.link("parent-1", "awaiting_payment_split");
  return id;
}

test("owner decision: the parent accepts the Terms and picks the second payment date with the proof; staff see the parent, the player is told, the record keeps the parent", async () => {
  const s = await seeded(["awaiting_payment_split"]);
  try {
    const id = await termsAndPick(s);
    const screen = (await quietly(() => parentPaymentScreen(s.flow, PARENT, child("awaiting_payment_split"))))!;
    assert.deepEqual(parentActions(screen), { pay: true, terms: true, pick: true });
    assert.equal(parentOpenLine(parentActions(screen)), "You can pay for your child's place below, and with it agree to the Terms of Service and pick the date of the second payment. Everything else on this page is read only.");
    const pick = screen.secondPick!.highlight;
    // The player's own limits: a date outside tomorrow to 6 weeks is refused for the parent too.
    assert.equal((await s.proof(child("awaiting_payment_split"), PARENT, { origin: ORIGIN }, { secondDueOn: "2026-11-25" })).status, 400);
    assert.equal((await s.proof(child("awaiting_payment_split"), PARENT, { origin: ORIGIN }, { secondDueOn: pick })).status, 200);
    const plan = await s.database.prepare("SELECT p.terms_accepted_at, x.terms_accepted_by, p.split_due_date, x.second_due_picked_by FROM payment_plans p JOIN payment_plan_extras x ON x.submission_id = p.submission_id WHERE p.submission_id = ?")
      .bind(id).first<{ terms_accepted_at: string | null; terms_accepted_by: string; split_due_date: string; second_due_picked_by: string }>();
    assert.ok(plan?.terms_accepted_at);
    assert.deepEqual([plan?.terms_accepted_by, plan?.second_due_picked_by, plan?.split_due_date], ["parent-1", "parent-1", pick], "the record stores the parent");
    const review = (await planReview(s.database, id, { id: "admin-1", reviewer: true, admin: true }))!;
    assert.equal(review.termsAcceptedBy, "Parent · Gina Guardian");
    assert.equal(review.duePickedBy, "Parent · Gina Guardian");
    const csv = (await evidenceRows(s.database, id))!;
    for (const kind of ["terms_accepted", "instalment_due_set"]) assert.equal(csv.find(row => row.kind === kind)?.actor, "Parent · Gina Guardian", kind);
    // The player is told, once.
    const notices = (await s.database.prepare("SELECT title, body FROM notifications WHERE account_id = ? AND kind = 'payment_parent_proof'").bind(child("awaiting_payment_split")).all<{ title: string; body: string }>()).results;
    assert.equal(notices.length, 1);
    assert.equal(notices[0].title, PARENT_PROOF_NOTICE_TITLE);
    assert.match(notices[0].body, /accepted the Terms of Service for you/);
    assert.match(notices[0].body, /for your second payment/);
    // The done state on /parent.
    const view = (await quietly(() => parentView({ database: s.database, zone: "UTC", now: () => NOW }, "parent-1"))).find(row => row.id === child("awaiting_payment_split"))!;
    assert.match(view.agreed ?? "", /^Terms of Service accepted by you on \d{2}\/\d{2}\/\d{4}\. Second payment date \d{2}\/\d{2}\/\d{4}, picked by you\.$/);
    // Done: a second submit is refused, with no second record or notice.
    assert.equal((await s.proof(child("awaiting_payment_split"), PARENT, { origin: ORIGIN }, { secondDueOn: pick })).status, 409, "done: a second submit is refused with 409");
    assert.equal((await s.events("awaiting_payment_split", "terms_accepted")).length, 1);
    assert.equal((await s.events("awaiting_payment_split", "instalment_due_set")).length, 1);
  } finally { await s.proxy.dispose(); }
});

test("owner decision: once only. The player did it first, so the parent sees the done state and is refused; both at once give one 200, one record and at most one notice", async () => {
  const s = await seeded(["awaiting_payment_split"]);
  try {
    await termsAndPick(s);
    const pick = (await quietly(() => parentPaymentScreen(s.flow, PARENT, child("awaiting_payment_split"))))!.secondPick!.highlight;
    // The race: the player and the parent send at the same moment.
    const results = await Promise.all([s.playerProof("awaiting_payment_split", { secondDueOn: pick }), s.proof(child("awaiting_payment_split"), PARENT, { origin: ORIGIN }, { secondDueOn: pick })]);
    assert.equal(results.filter(r => r.status === 200).length, 1, "exactly one goes in");
    assert.ok(results.every(r => r.status === 200 || r.status === 403 || r.status === 409), results.map(r => r.status).join());
    const count = async (sql: string) => (await s.database.prepare(sql).bind(seedSubmissionId("awaiting_payment_split")).first<{ n: number }>())!.n;
    assert.equal(await count("SELECT COUNT(*) AS n FROM plan_payments WHERE submission_id = ?"), 1);
    assert.equal(await count("SELECT COUNT(*) AS n FROM plan_events WHERE submission_id = ? AND kind = 'terms_accepted'"), 1);
    assert.equal(await count("SELECT COUNT(*) AS n FROM plan_events WHERE submission_id = ? AND kind = 'instalment_due_set'"), 1);
    const notices = (await s.database.prepare("SELECT COUNT(*) AS n FROM notifications WHERE account_id = ? AND kind = 'payment_parent_proof'").bind(child("awaiting_payment_split")).first<{ n: number }>())!.n;
    const parentWon = results[1].status === 200;
    assert.equal(notices, parentWon ? 1 : 0, "the player is told only when the parent's went in");
    // The loser sees the done state: no actions open, and the agreed line names who did it.
    assert.equal(await quietly(() => parentPaymentScreen(s.flow, PARENT, child("awaiting_payment_split"))), null);
    const view = (await quietly(() => parentView({ database: s.database, zone: "UTC", now: () => NOW }, "parent-1"))).find(row => row.id === child("awaiting_payment_split"))!;
    assert.match(view.agreed ?? "", parentWon ? /accepted by you/ : /accepted by your child/);
    assert.equal((await s.playerProof("awaiting_payment_split", { secondDueOn: pick })).status, 409, "the player is refused too");
  } finally { await s.proxy.dispose(); }
});

test("owner decision: only the linked parent of that player, on that player's plan: another parent, a closer, a player and no session are refused", async () => {
  const s = await seeded(["awaiting_payment_split", "awaiting_payment"]);
  try {
    await termsAndPick(s);
    await s.link("parent-2", "awaiting_payment");
    const pick = (await quietly(() => parentPaymentScreen(s.flow, PARENT, child("awaiting_payment_split"))))!.secondPick!.highlight;
    const send = (user: Parameters<typeof parentUploadProof>[2]) => s.proof(child("awaiting_payment_split"), user, { origin: ORIGIN }, { secondDueOn: pick });
    assert.equal((await send(OTHER_PARENT)).status, 403, "another child's parent");
    assert.equal((await send({ id: "closer-1", role: "closer", status: "active", mustChangePassword: false })).status, 403, "the closer");
    assert.equal((await send({ id: "admin-1", role: "admin", status: "active", mustChangePassword: false })).status, 403, "staff");
    assert.equal((await send(null)).status, 401, "logged out");
    assert.equal(await quietly(() => parentPaymentScreen(s.flow, OTHER_PARENT, child("awaiting_payment_split"))), null);
    const plan = await s.database.prepare("SELECT terms_accepted_at FROM payment_plans WHERE submission_id = ?").bind(seedSubmissionId("awaiting_payment_split")).first<{ terms_accepted_at: string | null }>();
    assert.equal(plan?.terms_accepted_at, null, "nothing was accepted");
    assert.equal((await s.events("awaiting_payment_split", "instalment_due_set")).length, 0);
  } finally { await s.proxy.dispose(); }
});

test("owner decision: the copy lists only the open actions, and the done state names who did it", () => {
  assert.equal(parentOpenLine(null), PARENT_COPY.readOnly);
  assert.equal(parentOpenLine({ pay: false, terms: false, pick: false }), PARENT_COPY.readOnly);
  assert.equal(parentOpenLine({ pay: true, terms: false, pick: false }), PARENT_COPY.payOpen);
  assert.equal(parentOpenLine({ pay: true, terms: true, pick: false }), "You can pay for your child's place below, and with it agree to the Terms of Service. Everything else on this page is read only.");
  assert.equal(parentOpenLine({ pay: true, terms: false, pick: true }), "You can pay for your child's place below, and with it pick the date of the second payment. Everything else on this page is read only.");
  assert.equal(parentAgreedLine({ termsAt: null, termsByParent: false, pickedOn: null, pickedByParent: false }), null);
  assert.equal(parentAgreedLine({ termsAt: "2026-12-11T09:00:00.000Z", termsByParent: false, pickedOn: "2027-01-08", pickedByParent: false }, "UTC"),
    "Terms of Service accepted by your child on 11/12/2026. Second payment date 08/01/2027, picked by your child.");
});

/*
 * QA F1 (owner decision): a payment matched before any proof (an Airwallex auto-match, a card link payment) leaves the Terms open; the player agrees at the invoice details step.
 * The linked parent can agree there too, with the same statements (`termsAcceptance`), once only, the parent as the actor, and the player told.
 */
async function matchedWithoutProof(s: Awaited<ReturnType<typeof seeded>>, state: "funds_received" | "funds_received_split", card = false) {
  const id = seedSubmissionId(state);
  await s.database.batch([
    s.database.prepare("UPDATE payment_plans SET terms_accepted_at = NULL, terms_version = NULL WHERE submission_id = ?").bind(id),
    s.database.prepare("DELETE FROM invoice_details WHERE submission_id = ?").bind(id),
    s.database.prepare("INSERT INTO payment_plan_extras(submission_id, terms_accepted_by) VALUES (?, NULL) ON CONFLICT(submission_id) DO UPDATE SET terms_accepted_by = NULL").bind(id),
    ...(card ? [s.database.prepare("UPDATE plan_payments SET method = 'card' WHERE submission_id = ? AND seq = 1").bind(id), s.database.prepare("UPDATE payment_plans SET paid_in_full_card = 1 WHERE submission_id = ?").bind(id)] : []),
  ]);
  return id;
}
const termsRequest = (childId: string, body: unknown = { terms: TERMS_VERSION }, origin = ORIGIN) => new Request(`${ORIGIN}/api/parent/children/${childId}/terms`, {
  method: "POST", headers: { origin, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
const DETAILS = { legalName: "Pay Funds Received", street: "1 Test Street", city: "Lisbon", postcode: "1000-001", country: "PT", email: "billing@example.test", confirm: true };

test("QA F1: after an auto-match or a card link payment, the linked parent agrees to the Terms once; staff see the parent; the player is told; the player is then not asked", async () => {
  const s = await seeded(["funds_received", "funds_received_split"]);
  try {
    for (const [state, card] of [["funds_received", false], ["funds_received_split", true]] as const) {
      const id = await matchedWithoutProof(s, state, card);
      await s.link("parent-1", state);
      const view = (await quietly(() => parentView({ database: s.database, zone: "UTC", now: () => NOW }, "parent-1"))).find(row => row.id === child(state))!;
      assert.equal(view.termsOpen, true, `${state}: open to the parent`);
      assert.equal((await quietly(() => parentAcceptTerms(termsRequest(child(state), {}), s.flow, PARENT, child(state)))).status, 400, "no tick");
      assert.equal((await quietly(() => parentAcceptTerms(termsRequest(child(state)), s.flow, PARENT, child(state)))).status, 200, state);
      const extras = await s.database.prepare("SELECT x.terms_accepted_by, p.terms_accepted_at FROM payment_plans p JOIN payment_plan_extras x ON x.submission_id = p.submission_id WHERE p.submission_id = ?").bind(id).first<{ terms_accepted_by: string; terms_accepted_at: string | null }>();
      assert.ok(extras?.terms_accepted_at);
      assert.equal(extras?.terms_accepted_by, "parent-1");
      const events = await s.events(state, "terms_accepted");
      assert.deepEqual([events.length, events[0].actor_user_id, JSON.parse(events[0].detail_json).via], [1, "parent-1", "parent_tick"]);
      assert.equal((await planReview(s.database, id, { id: "admin-1", reviewer: true, admin: true }))?.termsAcceptedBy, "Parent · Gina Guardian");
      assert.equal((await evidenceRows(s.database, id))?.find(row => row.kind === "terms_accepted")?.actor, "Parent · Gina Guardian");
      const notices = await s.database.prepare("SELECT title FROM notifications WHERE account_id = ? AND kind = 'payment_parent_terms'").bind(child(state)).all<{ title: string }>();
      assert.deepEqual(notices.results.map(row => row.title), [PARENT_TERMS_NOTICE_TITLE]);
      // Once only: a second agree is 409, nothing written; the player's invoice step no longer needs the tick.
      assert.equal((await quietly(() => parentAcceptTerms(termsRequest(child(state)), s.flow, PARENT, child(state)))).status, 409);
      assert.equal((await s.events(state, "terms_accepted")).length, 1);
      assert.equal((await quietly(() => submitInvoiceDetails(new Request(`${ORIGIN}/api/player/invoice-details`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(DETAILS) }),
        s.flow, { id: child(state), role: "player", status: "active" }))).status, 200, "the player sends details without the tick");
      assert.equal((await s.events(state, "terms_accepted")).length, 1, "no second acceptance");
      const after = (await quietly(() => parentView({ database: s.database, zone: "UTC", now: () => NOW }, "parent-1"))).find(row => row.id === child(state))!;
      assert.equal(after.termsOpen, false);
      assert.match(after.agreed ?? "", /^Terms of Service accepted by you on/);
    }
  } finally { await s.proxy.dispose(); }
});

test("QA F1: the player first, or both at once: one acceptance; and the same security as the proof route (403 before 409)", async () => {
  const s = await seeded(["funds_received", "funds_received_split", "awaiting_payment"]);
  try {
    await matchedWithoutProof(s, "funds_received");
    await matchedWithoutProof(s, "funds_received_split");
    await s.link("parent-1", "funds_received");
    await s.link("parent-1", "funds_received_split");
    await s.link("parent-2", "awaiting_payment");
    const agree = (user: Parameters<typeof parentAcceptTerms>[2], state: SeedState, origin = ORIGIN) => quietly(() => parentAcceptTerms(termsRequest(child(state), { terms: TERMS_VERSION }, origin), s.flow, user, child(state)));
    const playerDetails = (state: SeedState) => quietly(() => submitInvoiceDetails(new Request(`${ORIGIN}/api/player/invoice-details`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" },
      body: JSON.stringify({ ...DETAILS, terms: TERMS_VERSION }) }), s.flow, { id: child(state), role: "player", status: "active" }));
    // Security first: 403 (or 401) before any state check.
    assert.equal((await agree(OTHER_PARENT, "funds_received")).status, 403, "another child's parent");
    assert.equal((await agree({ id: "closer-1", role: "closer", status: "active", mustChangePassword: false }, "funds_received")).status, 403, "the closer");
    assert.equal((await agree({ id: child("funds_received"), role: "player", status: "active" }, "funds_received")).status, 403, "the player uses the invoice step");
    assert.equal((await agree(null, "funds_received")).status, 401);
    assert.equal((await agree(PARENT, "funds_received", "https://evil.test")).status, 403, "cross-site");
    assert.equal((await agree(PARENT, "awaiting_payment")).status, 403, "not linked to that child");
    assert.equal((await agree(OTHER_PARENT, "awaiting_payment")).status, 409, "linked, but the Terms go with the proof there");
    assert.equal((await s.events("funds_received", "terms_accepted")).length, 0, "nothing written");
    // The player first: the parent then gets 409.
    assert.equal((await playerDetails("funds_received")).status, 200);
    assert.equal((await agree(PARENT, "funds_received")).status, 409);
    assert.equal((await s.events("funds_received", "terms_accepted")).length, 1);
    // Both at once: one acceptance, whoever wins.
    const [mine, theirs] = await Promise.all([agree(PARENT, "funds_received_split"), playerDetails("funds_received_split")]);
    assert.equal(theirs.status, 200, "the player's details always go in");
    assert.ok([200, 409].includes(mine.status), String(mine.status));
    const events = await s.events("funds_received_split", "terms_accepted");
    assert.equal(events.length, 1, "exactly one acceptance");
    assert.equal(events[0].actor_user_id, mine.status === 200 ? "parent-1" : child("funds_received_split"));
  } finally { await s.proxy.dispose(); }
});

test("QA F2: after a rejected first proof the date is picked again (the player's rule): the picker shows the old date, no \"picked by\" line, the new pick records its actor, the log keeps both", async () => {
  const s = await seeded(["awaiting_payment_split"]);
  try {
    const id = await termsAndPick(s);
    const first = (await quietly(() => parentPaymentScreen(s.flow, PARENT, child("awaiting_payment_split"))))!.secondPick!;
    assert.equal((await s.playerProof("awaiting_payment_split", { secondDueOn: first.highlight })).status, 200);
    const paymentId = (await s.database.prepare("SELECT id FROM plan_payments WHERE submission_id = ?").bind(id).first<{ id: string }>())!.id;
    assert.equal((await s.reject("awaiting_payment_split", paymentId, "Wrong amount")).status, 200);
    const again = (await quietly(() => parentPaymentScreen(s.flow, PARENT, child("awaiting_payment_split"))))!;
    assert.equal(again.secondPick?.value, first.highlight, "the old date is the picker's default");
    assert.equal(parentActions(again).pick, true);
    const view = (await quietly(() => parentView({ database: s.database, zone: "UTC", now: () => NOW }, "parent-1"))).find(row => row.id === child("awaiting_payment_split"))!;
    assert.doesNotMatch(view.agreed ?? "", /Second payment date/, "no \"picked by\" while the picker is open");
    const later = again.secondPick!.max;
    assert.equal((await s.proof(child("awaiting_payment_split"), PARENT, { origin: ORIGIN }, { secondDueOn: later })).status, 200);
    const picked = await s.database.prepare("SELECT p.split_due_date, x.second_due_picked_by FROM payment_plans p JOIN payment_plan_extras x ON x.submission_id = p.submission_id WHERE p.submission_id = ?").bind(id).first<{ split_due_date: string; second_due_picked_by: string }>();
    assert.deepEqual([picked?.split_due_date, picked?.second_due_picked_by], [later, "parent-1"]);
    const log = (await evidenceRows(s.database, id))!.filter(row => row.kind === "instalment_due_set");
    assert.deepEqual(log.map(row => row.actor), ["Pay awaiting payment split", "Parent · Gina Guardian"], "the evidence log keeps the earlier pick");
    assert.equal((await planReview(s.database, id, { id: "admin-1", reviewer: true, admin: true }))?.duePickedBy, "Parent · Gina Guardian");
  } finally { await s.proxy.dispose(); }
});

test("QA F4: the parent's split line says the date is picked with the first payment; the player's keeps \"in your portal\"; the reject help names the parent", async () => {
  const s = await seeded(["awaiting_payment_split"]);
  try {
    await termsAndPick(s);
    const parents = (await quietly(() => parentPaymentScreen(s.flow, PARENT, child("awaiting_payment_split"))))!;
    const players = (await quietly(() => paymentScreen(s.flow, { id: child("awaiting_payment_split"), role: "player", status: "active" })))!;
    assert.ok(parents.split?.secondText.endsWith(PARENT_PICK_WHEN), parents.split?.secondText);
    assert.ok(players.split?.secondText.endsWith(PICK_WHEN), players.split?.secondText);
  } finally { await s.proxy.dispose(); }
  assert.equal(parentOpenLine({ pay: false, terms: true, pick: false }), PARENT_COPY.termsOpen);
});

test("QA N1 and N3: the Terms 409 says why; the parent's date help sends them to their child", async () => {
  const s = await seeded(["awaiting_payment", "card_link_sent", "funds_received"]);
  try {
    await matchedWithoutProof(s, "funds_received");
    // Terms still open in the two payment states (the seed accepts them).
    await s.database.prepare("UPDATE payment_plans SET terms_accepted_at = NULL, terms_version = NULL WHERE submission_id IN (?, ?)").bind(seedSubmissionId("awaiting_payment"), seedSubmissionId("card_link_sent")).run();
    for (const state of ["awaiting_payment", "card_link_sent", "funds_received"] as const) await s.link("parent-1", state);
    const agree = async (state: SeedState) => {
      const response = await quietly(() => parentAcceptTerms(termsRequest(child(state), { terms: TERMS_VERSION }), s.flow, PARENT, child(state)));
      return [response.status, ((await response.json()) as { error?: string }).error];
    };
    assert.deepEqual(await agree("awaiting_payment"), [409, PARENT_TERMS_WITH_PROOF], "the Terms go with the proof");
    assert.deepEqual(await agree("card_link_sent"), [409, PARENT_TERMS_LATER], "a card payment on its way");
    assert.equal((await agree("funds_received"))[0], 200);
    assert.deepEqual(await agree("funds_received"), [409, PARENT_TERMS_AGREED], "agreed already");
  } finally { await s.proxy.dispose(); }
  assert.equal(parentPaymentTarget("c").parent, true);
  assert.equal(PLAYER_PAYMENT_TARGET.parent, undefined);
  assert.match(PARENT_DUE_HELP, /ask your child to request a different date from their payment screen, or contact us/);
  assert.match(DUE_HELP, /you can ask us for a different date from your payment screen/);
});
