import assert from "node:assert/strict";
import test from "node:test";
import { handleOnboarding } from "../src/server/onboarding";
import type { OnboardingActor } from "../src/server/onboarding";
import { acceptTerms, evidenceExport, paymentScreen, planAction, playerRedirect, settingStatement, uploadProof } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { NEW_FLOW_REFUSED, decideApproval } from "../src/server/player-approvals";
import { TERMS_VERSION } from "../src/lib/payment-plan";
import { LETTER_SUBJECT, YOURE_IN_SUBJECT, playerLetterSubject } from "../src/lib/payment-flow-mail";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";
import { LETTER_SETUP, SIGNATURES, receiptFile, validAnswers } from "./onboarding-fixtures";

/*
 * Plan 0108, plan 1 end to end against a local D1 and R2, with a recording mailer and no network: closer setup, letter, account and set-password link, a custom split waiting for approval,
 * terms, the payment screen with the rate fixed once, proof upload (invalid refused), the reviewer alert, the short transfer block, Funds received with "You're in" and the payer copy,
 * proof rejection, the evidence export, the permission, the old decision route refusing, and logs that never carry a reference, bank details or a file name.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z");
const CLOSER: OnboardingActor = { id: "closer-1", email: "closer@example.test", role: "closer", status: "active", mustChangePassword: false, name: "Cara Closer" };
const REVIEWER = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
const OTHER_ADMIN = { id: "admin-2", role: "admin", status: "active", mustChangePassword: false };
const SECRET_ACCOUNT = "DE89370400440532013000", PROOF_NAME = "my-bank-screenshot-secret.png";

const setup = (patch: Record<string, string> = {}) => ({
  package: "one_window", windows: "Winter 2027", paymentOption: "full", btPrice: "2500", splitFirst: "", splitSecond: "", splitDueDate: "", offerExpiresOn: "2026-11-30", country: "US",
  payerName: "Pat Parent", payerEmail: "parent@example.test", payerPhoneCountry: "us", payerWhatsappNational: "202 555 0148", ...LETTER_SETUP, ...patch,
});
async function onboard(deps: Parameters<typeof handleOnboarding>[1], email: string, setupPatch: Record<string, string> = {}) {
  const form = new FormData();
  form.set("answers", JSON.stringify(validAnswers({ playerEmail: email, program: "" })));
  form.set("setup", JSON.stringify(setup(setupPatch)));
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  return handleOnboarding(new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }), deps);
}
const jsonRequest = (path: string, body: unknown, method = "POST") => new Request(`${ORIGIN}${path}`, { method, headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
async function proofRequest(file: File) {
  const form = new FormData(); form.set("proof", file, file.name);
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  return new Request(`${ORIGIN}/api/player/payment/proof`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } });
}

test("plan 1: setup, letter, account, terms, payment screen, proof, short transfer, Funds received, evidence, permissions and logs", async () => {
  const { proxy, database, files } = await openPortalDb();
  const logs: string[] = [], original = { error: console.error, log: console.log };
  console.error = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
  console.log = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
  try {
    const sent: Mail[] = [];
    await database.batch([
      database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
      database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('admin-2','Ada','ada@example.test','admin','active',1)"),
      settingStatement(database, "bank:EUR", JSON.stringify({ accountName: "FXP Ltd", bankName: "EU Bank", accountNumber: SECRET_ACCOUNT, routing: "COBADEFFXXX", address: "" }), "2026-11-01", "lore"),
      settingStatement(database, "bank:USD", JSON.stringify({ accountName: "FXP Ltd", bankName: "US Bank", accountNumber: "123456789", routing: "026009593", address: "" }), "2026-11-01", "lore"),
      settingStatement(database, "fx:USD", "1.0843", "2026-11-01", "lore"),
    ]);
    const flow: FlowDeps = { database, files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "Asia/Manila", now: () => NOW };
    const deps = { database, session: async () => CLOSER, newFlow: true, flowDeps: async () => flow, zone: "Asia/Manila", now: () => NOW };

    // AC1 to AC3: a default setup saves a new-flow row, works out the price and sends the letter (player and payer copy), the account and the set-password link at once.
    const saved = await onboard(deps, "Paul.Player@Example.test");
    assert.equal(saved.status, 200, await saved.clone().text());
    const { id } = await saved.json() as { id: string };
    const row = await database.prepare("SELECT s.status, s.flow_version, s.player_account_id, p.* FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.id = ?").bind(id)
      .first<{ status: string; flow_version: number; player_account_id: string; standard_price_minor: number; saving_minor: number; reference: string; settlement_currency: string; activated_at: string | null; letter_sent_at: string | null }>();
    assert.equal(row?.status, "awaiting_payment"); assert.equal(row?.flow_version, 2);
    assert.equal(row?.standard_price_minor, 263000); assert.equal(row?.saving_minor, 13000); assert.match(row!.reference, /^FXP-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);
    assert.equal(row?.settlement_currency, "USD"); assert.ok(row?.activated_at); assert.ok(row?.letter_sent_at);
    const account = await database.prepare("SELECT id, role, status FROM account WHERE email = 'paul.player@example.test'").first<{ id: string; role: string; status: string }>();
    assert.equal(account?.role, "player"); assert.equal(account?.status, "invited"); assert.equal(row?.player_account_id, account?.id);
    // Plan 0109, Gap 1: ONE setup email to the player, the letter with the set-password link (issue #177: the "Open your portal" button); the payer's copy has no login.
    assert.deepEqual(sent.map(mail => [mail.to, mail.subject]), [
      ["paul.player@example.test", playerLetterSubject("Test")], ["parent@example.test", `${LETTER_SUBJECT} (copy)`],
    ]);
    assert.match(sent[0].text, /Open your portal: https:\/\/portal\.test\/accept-invite\?token=/); assert.doesNotMatch(sent[0].text, /approved/);
    assert.match(sent[0].text, /stays valid for 30 days/); assert.doesNotMatch(sent[1].text, /accept-invite/);
    assert.equal(sent[0].attachments?.[0].filename, "FUTXPERFORM-Acceptance-Letter.pdf");
    assert.ok(Buffer.from(sent[0].attachments![0].content, "base64").toString("latin1").startsWith("%PDF"));
    assert.match(sent[0].text, /Your price: €2,500.00 by bank transfer\. You save €130.00 on the standard price of €2,630.00\./);
    // One registration per player: the open new-flow record blocks a second one.
    assert.equal((await onboard(deps, "paul.player@example.test")).status, 409);

    // AC2 / item 4: a custom split waits for a funds reviewer; nothing reaches the player before; another admin cannot approve.
    sent.length = 0;
    const custom = await onboard(deps, "sara.split@example.test", { paymentOption: "split", splitFirst: "1600", splitSecond: "900", country: "NZ" });
    const customId = (await custom.json() as { id: string }).id;
    assert.deepEqual(sent.map(mail => mail.to), ["lore@example.test"], "only the reviewer alert");
    assert.equal(await database.prepare("SELECT id FROM account WHERE email = 'sara.split@example.test'").first(), null, "no account before approval");
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM notifications WHERE account_id = 'lore' AND kind = 'payment_split'").first<{ n: number }>())?.n, 1);
    assert.equal((await planAction(jsonRequest(`/api/approvals/${customId}/plan`, { action: "approve_split" }), flow, OTHER_ADMIN, customId)).status, 403);
    assert.equal((await planAction(jsonRequest(`/api/approvals/${customId}/plan`, { action: "approve_split" }), flow, REVIEWER, customId)).status, 200);
    assert.deepEqual(sent.slice(1).map(mail => mail.subject), [playerLetterSubject("Test"), `${LETTER_SUBJECT} (copy)`]);
    assert.match(sent[1].text, /Split payment by bank transfer: €1,600.00 now, €900.00 due 28 days after we receive your first payment\./);

    // AC4 and gating: an active player who has not accepted the terms sees only the terms; the API refuses an upload before.
    await database.prepare("UPDATE account SET status = 'active' WHERE id = ?").bind(account!.id).run();
    const player = { id: account!.id, role: "player", status: "active" };
    assert.equal(await playerRedirect(database, player), "/player/payment");
    assert.equal((await paymentScreen(flow, player))?.state, "terms");
    assert.equal((await uploadProof(await proofRequest(receiptFile()), flow, player)).status, 409);
    assert.equal((await acceptTerms(jsonRequest("/api/player/payment/terms", { accept: true, version: "old" }), flow, player)).status, 400);
    assert.equal((await acceptTerms(jsonRequest("/api/player/payment/terms", { accept: true, version: TERMS_VERSION }), flow, player)).status, 200);
    const terms = await database.prepare("SELECT terms_accepted_at, terms_version FROM payment_plans WHERE submission_id = ?").bind(id).first<{ terms_accepted_at: string; terms_version: string }>();
    assert.ok(terms?.terms_accepted_at); assert.equal(terms?.terms_version, TERMS_VERSION);
    assert.equal(await playerRedirect(database, player), "/player/payment", "Awaiting payment: still only the payment screen");

    // AC5 / item 17: the screen shows the bank details in order with the USD amount at the rate fixed on first show; a later rate change does not move it.
    const first = await paymentScreen(flow, player);
    assert.equal(first?.state, "payment"); assert.equal(first?.reference, row!.reference); assert.equal(first?.canUpload, true); assert.equal(first?.canRequestCard, true);
    assert.deepEqual(first?.banks.map(block => [block.currency, block.amounts]), [["EUR", ["€2,500.00"]], ["USD", ["$2,711.00"]]]);
    await settingStatement(database, "fx:USD", "1.5", "2026-11-18", "lore").run();
    assert.deepEqual((await paymentScreen(flow, player))?.banks.find(block => block.currency === "USD")?.amounts, ["$2,711.00"]);

    // AC8 / item 22: an invalid file is refused and nothing changes; a valid one sets Proof uploaded, unlocks the steps and alerts the reviewer (AC9).
    sent.length = 0;
    const bad = await uploadProof(await proofRequest(receiptFile({ name: "proof.png", head: SIGNATURES.pdf })), flow, player);
    assert.equal(bad.status, 415);
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(id).first<{ status: string }>())?.status, "awaiting_payment");
    const good = await uploadProof(await proofRequest(receiptFile({ name: PROOF_NAME })), flow, player);
    assert.equal(good.status, 200);
    assert.deepEqual(await good.json(), { ok: true, status: "proof_uploaded", playerText: "Payment sent, we're verifying" });
    // Issue #176: after the proof, the compulsory invoice details screen comes before Steps 1 to 5.
    assert.equal(await playerRedirect(database, player), "/player/invoice-details", "the invoice details first");
    assert.deepEqual(sent.map(mail => mail.to), ["lore@example.test"]);
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM notifications WHERE account_id = 'lore' AND kind = 'payment_proof'").first<{ n: number }>())?.n, 1);
    assert.equal(JSON.stringify(await database.prepare("SELECT * FROM plan_payments").all()).includes(PROOF_NAME), false, "the file name is not stored");

    // AC10: only a funds reviewer records; a short transfer blocks Funds received and shows the amount still due.
    const payment = await database.prepare("SELECT id FROM plan_payments WHERE submission_id = ?").bind(id).first<{ id: string }>();
    assert.equal((await planAction(jsonRequest(`/api/approvals/${id}/plan`, { action: "funds_received" }), flow, OTHER_ADMIN, id)).status, 403);
    assert.equal((await planAction(jsonRequest(`/api/approvals/${id}/plan`, { action: "proof_checked", paymentId: payment!.id }), flow, REVIEWER, id)).status, 200);
    assert.equal((await planAction(jsonRequest(`/api/approvals/${id}/plan`, { action: "funds_received" }), flow, REVIEWER, id)).status, 409, "nothing recorded yet");
    assert.equal((await planAction(jsonRequest(`/api/approvals/${id}/plan`, { action: "record_payment", seq: 1, method: "bank_transfer", amount: "2000", receivedOn: "2026-11-19" }), flow, REVIEWER, id)).status, 200);
    const short = await planAction(jsonRequest(`/api/approvals/${id}/plan`, { action: "funds_received" }), flow, REVIEWER, id);
    assert.equal(short.status, 409); assert.equal((await short.json() as { amountStillDue: string }).amountStillDue, "€500.00");
    assert.equal((await paymentScreen(flow, player))?.amountStillDue, "€500.00", "the payer sees the amount still due");
    assert.equal((await planAction(jsonRequest(`/api/approvals/${id}/plan`, { action: "record_payment", seq: 1, method: "card", amount: "2500", receivedOn: "2026-11-19" }), flow, REVIEWER, id)).status, 400, "card needs the Shopify order number");
    // Review item 6: the recorded payment is never overwritten; the rest of a short transfer is recorded as its own part, and the parts add up.
    assert.equal((await planAction(jsonRequest(`/api/approvals/${id}/plan`, { action: "record_payment", seq: 1, method: "bank_transfer", amount: "500", receivedOn: "2026-11-19" }), flow, REVIEWER, id)).status, 200);
    assert.equal((await planAction(jsonRequest(`/api/approvals/${id}/plan`, { action: "record_payment", seq: 1, method: "bank_transfer", amount: "2500", receivedOn: "2026-11-19" }), flow, REVIEWER, id)).status, 409, "recorded in full: a further record is refused");
    assert.equal((await paymentScreen(flow, player))?.amountStillDue, null);

    // AC11: Funds received sends "You're in" to the player and a copy to the separate payer.
    sent.length = 0;
    const funds = await planAction(jsonRequest(`/api/approvals/${id}/plan`, { action: "funds_received" }), flow, REVIEWER, id);
    assert.equal(funds.status, 200);
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(id).first<{ status: string }>())?.status, "funds_received");
    const { results: stored } = await database.prepare("SELECT method, amount_minor, received_on FROM plan_payments WHERE submission_id = ? ORDER BY created_at, amount_minor DESC").bind(id).all();
    assert.deepEqual(stored, [{ method: "bank_transfer", amount_minor: 200000, received_on: "2026-11-19" }, { method: "bank_transfer", amount_minor: 50000, received_on: "2026-11-19" }]);
    assert.equal((await database.prepare("SELECT first_funds_on FROM payment_plans WHERE submission_id = ?").bind(id).first<{ first_funds_on: string }>())?.first_funds_on, "2026-11-19");
    assert.deepEqual(sent.map(mail => [mail.to, mail.subject]), [["paul.player@example.test", YOURE_IN_SUBJECT], ["parent@example.test", `${YOURE_IN_SUBJECT} (copy)`]]);
    assert.equal((await planAction(jsonRequest(`/api/approvals/${id}/plan`, { action: "funds_received" }), flow, REVIEWER, id)).status, 409, "a second tick changes nothing");

    // AC8 / item 8: a rejected first proof sends the split player back to Awaiting payment with the reason.
    const sara = (await database.prepare("SELECT id FROM account WHERE email = 'sara.split@example.test'").first<{ id: string }>())!;
    await database.prepare("UPDATE account SET status = 'active' WHERE id = ?").bind(sara.id).run();
    const saraUser = { id: sara.id, role: "player", status: "active" };
    await acceptTerms(jsonRequest("/api/player/payment/terms", { accept: true, version: TERMS_VERSION }), flow, saraUser);
    const saraScreen = await paymentScreen(flow, saraUser);
    assert.deepEqual(saraScreen?.banks.map(block => [block.currency, block.primary, block.amounts]), [["EUR", true, ["€1,600.00", "€900.00"]], ["USD", false, []]], "NZ has no local account: EUR and the euro amounts");
    assert.equal(saraScreen?.split?.secondText, "€900.00 due 28 days after we receive your first payment");
    assert.equal((await uploadProof(await proofRequest(receiptFile()), flow, saraUser)).status, 200);
    const saraPayment = (await database.prepare("SELECT id FROM plan_payments WHERE submission_id = ?").bind(customId).first<{ id: string }>())!;
    assert.equal((await planAction(jsonRequest(`/api/approvals/${customId}/plan`, { action: "reject_proof", paymentId: saraPayment.id, reason: "No transfer with this reference" }), flow, REVIEWER, customId)).status, 200);
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(customId).first<{ status: string }>())?.status, "awaiting_payment");
    assert.equal(await playerRedirect(database, saraUser), "/player/payment", "Steps 1 to 5 lock again");
    const again = await paymentScreen(flow, saraUser);
    assert.equal(again?.rejection, "No transfer with this reference"); assert.equal(again?.canUpload, true);

    // AC20 / item 23: the old decision route refuses every decision for a new-flow record.
    const approver = { id: "lore", email: "lore@example.test", name: "Lore", role: "admin", status: "active", mustChangePassword: false, hubs: [], isPlayerApprover: true };
    const decided = await decideApproval(jsonRequest(`/api/approvals/${id}/decision`, { decision: "reject", reason: "x", version: 1 }), { database, files, session: async () => approver, ghl: async () => { throw new Error("no GHL"); } }, id);
    assert.equal(decided.status, 409); assert.equal((await decided.json() as { error: string }).error, NEW_FLOW_REFUSED);

    // AC18: the evidence export holds every in-scope event with its time, for funds reviewers only.
    const getExport = (user: typeof REVIEWER, format: string) => evidenceExport(new Request(`${ORIGIN}/api/approvals/${id}/evidence?format=${format}`, { headers: { host: "portal.test" } }), flow, user, id);
    assert.equal((await getExport(OTHER_ADMIN, "csv")).status, 403);
    const csv = await getExport(REVIEWER, "csv");
    assert.equal(csv.status, 200); assert.match(csv.headers.get("content-disposition") ?? "", /^attachment; filename="evidence-/);
    const text = await csv.text();
    for (const kind of ["setup_saved", "account_created", "email_sent", "terms_accepted", "payment_screen_shown", "proof_uploaded", "proof_checked", "payment_recorded", "funds_received", "welcome_pack"]) assert.match(text, new RegExp(`,payment,${kind},`), kind);
    assert.match(text, new RegExp(TERMS_VERSION));
    const json = await (await getExport(REVIEWER, "json")).json() as { events: { kind: string; at: string }[] };
    assert.ok(json.events.every(event => event.at), "every event has a time");
    // Review item 11: the set-password email is in the evidence with its subject and text; the sign-in link is removed (the token never reaches the log or GHL).
    // Plan 0109: the set-password link is in the letter email; the evidence keeps it with the link removed.
    const invite = json.events.find(event => event.kind === "email_sent" && (event as unknown as { detail: string }).detail.includes("acceptance_letter")) as unknown as { detail: string } | undefined;
    assert.ok(invite, "acceptance_letter email_sent"); assert.ok(invite.detail.includes(playerLetterSubject("Test"))); assert.ok(invite.detail.includes("Open your portal")); assert.ok(invite.detail.includes("[link removed]")); assert.ok(!invite.detail.includes("token="));

    // Plan verification: nothing in the logs carries the reference, bank details or the file name.
    const all = logs.join("\n");
    for (const secret of [row!.reference, SECRET_ACCOUNT, "123456789", PROOF_NAME, "paul.player@example.test"]) assert.equal(all.includes(secret), false, `logs do not carry ${secret}`);
  } finally {
    console.error = original.error; console.log = original.log;
    await proxy.dispose();
  }
});

test("the switch: without it a setup part is refused and the old flow saves flow_version 1", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const deps = { database, session: async () => CLOSER, now: () => NOW };
    assert.equal((await onboard(deps, "old.flow@example.test")).status, 400, "a setup part without the switch is not our form");
    const form = new FormData(); form.set("answers", JSON.stringify(validAnswers({ playerEmail: "old.flow@example.test" })));
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
    const response = await handleOnboarding(new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }), deps);
    assert.equal(response.status, 200);
    assert.equal((await database.prepare("SELECT flow_version FROM onboarding_submissions").first<{ flow_version: number }>())?.flow_version, 1);
    // The new flow on: a registration without a setup part is refused.
    const v2 = await handleOnboarding(new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }), { ...deps, newFlow: true });
    assert.equal(v2.status, 400);
  } finally { await proxy.dispose(); }
});
