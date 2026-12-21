import assert from "node:assert/strict";
import test from "node:test";
import { handleOnboarding } from "../src/server/onboarding";
import type { OnboardingActor } from "../src/server/onboarding";
import { acceptTerms, evidenceExport, paymentScreen, planAction, planReview, playerRedirect, settingStatement, uploadProof } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { NEW_FLOW_REFUSED, decideApproval } from "../src/server/player-approvals";
import { TERMS_VERSION, moneyMinor, quoteMinor } from "../src/lib/payment-plan";
import { namedLetterSubject, playerLetterSubject } from "../src/lib/payment-flow-mail";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";
import { LETTER_SETUP, SIGNATURES, receiptFile, validAnswers, TEST_PRICE_ROW, seedTestPriceList } from "./onboarding-fixtures";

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
  package: "one_window", windows: "Winter 2027", paymentOption: "full", priceRowId: TEST_PRICE_ROW, splitFirst: "", splitSecond: "", splitDueDate: "", offerExpiresOn: "2026-11-30", country: "US",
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
async function proofRequest(file: File, parts: Record<string, string> = { terms: TERMS_VERSION }) {
  const form = new FormData(); form.set("proof", file, file.name);
  for (const [key, value] of Object.entries(parts)) form.set(key, value);
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  return new Request(`${ORIGIN}/api/player/payment/proof`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } });
}

test("plan 1: setup, letter, account, terms, payment screen, proof, short transfer, Funds received, evidence, permissions and logs", async () => {
  const { proxy, database, files } = await openPortalDb();
  await seedTestPriceList(database);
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
      settingStatement(database, "bank:GBP", JSON.stringify({ accountName: "FXP Ltd", bankName: "UK Bank", accountNumber: "12345678", routing: "04-00-04", address: "" }), "2026-11-01", "lore"),
      settingStatement(database, "fx:GBP", "0.85", "2026-11-01", "lore"),
    ]);
    const flow: FlowDeps = { database, files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "Asia/Manila", now: () => NOW };
    const deps = { database, session: async () => CLOSER, newFlow: true, flowDeps: async () => flow, zone: "Asia/Manila", now: () => NOW };

    // AC1 to AC3: a default setup saves a new-flow row, works out the price and sends the letter (player and payer copy), the account and the set-password link at once.
    const saved = await onboard(deps, "Paul.Player@Example.test");
    assert.equal(saved.status, 200, await saved.clone().text());
    const { id } = await saved.json() as { id: string };
    const row = await database.prepare("SELECT s.status, s.flow_version, s.player_account_id, p.standard_price_minor, p.saving_minor, p.reference, p.settlement_currency, p.activated_at, p.letter_sent_at FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id WHERE s.id = ?").bind(id)
      .first<{ status: string; flow_version: number; player_account_id: string; standard_price_minor: number; saving_minor: number; reference: string; settlement_currency: string; activated_at: string | null; letter_sent_at: string | null }>();
    assert.equal(row?.status, "awaiting_payment"); assert.equal(row?.flow_version, 2);
    assert.equal(row?.standard_price_minor, 250000); assert.equal(row?.saving_minor, 0); assert.match(row!.reference, /^FXP-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);
    assert.equal(row?.settlement_currency, "USD"); assert.ok(row?.activated_at); assert.ok(row?.letter_sent_at);
    const account = await database.prepare("SELECT id, role, status FROM account WHERE email = 'paul.player@example.test'").first<{ id: string; role: string; status: string }>();
    assert.equal(account?.role, "player"); assert.equal(account?.status, "invited"); assert.equal(row?.player_account_id, account?.id);
    // Plan 0109, Gap 1: ONE setup email to the player, the letter with the set-password link (issue #177: the "Open your portal" button); the payer's copy has no login.
    assert.deepEqual(sent.map(mail => [mail.to, mail.subject]), [
      ["paul.player@example.test", playerLetterSubject("Test")], ["parent@example.test", namedLetterSubject("Test")],
    ]);
    assert.match(sent[0].text, /Open your portal: https:\/\/portal\.test\/accept-invite\?token=/); assert.doesNotMatch(sent[0].text, /approved/);
    assert.match(sent[0].text, /This link works until \d{2}\/\d{2}\/\d{4}, 23:59 your time\./); assert.doesNotMatch(sent[1].text, /accept-invite/);
    assert.equal(sent[0].attachments?.[0].filename, "FUTXPERFORM-Acceptance-Letter.pdf");
    assert.ok(Buffer.from(sent[0].attachments![0].content, "base64").toString("latin1").startsWith("%PDF"));
    // Issue #359: the agreed currency, as the payment screen's first bank block (USD at the locked 1.0843), never "€NaN".
    assert.ok(sent[0].text.includes(`Investment: ${moneyMinor(quoteMinor(250000, "USD", { USD: "1.0843" })!, "USD")} by bank transfer`), sent[0].text); assert.doesNotMatch(sent[0].text, /NaN/); assert.doesNotMatch(sent[0].text, /standard price|You save/);
    // One registration per player: the open new-flow record blocks a second one.
    assert.equal((await onboard(deps, "paul.player@example.test")).status, 409);

    // AC2 / item 4: a custom split waits for a funds reviewer; nothing reaches the player before; another admin cannot approve.
    sent.length = 0;
    const custom = await onboard(deps, "sara.split@example.test", { paymentOption: "split", customAmount: "2500", splitFirst: "1600", splitSecond: "900", country: "NZ" });
    const customId = (await custom.json() as { id: string }).id;
    assert.deepEqual(sent.map(mail => mail.to), ["lore@example.test"], "only the reviewer alert");
    assert.equal(await database.prepare("SELECT id FROM account WHERE email = 'sara.split@example.test'").first(), null, "no account before approval");
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM notifications WHERE account_id = 'lore' AND kind = 'payment_split'").first<{ n: number }>())?.n, 1);
    assert.equal((await planAction(jsonRequest(`/api/approvals/${customId}/plan`, { action: "approve_split" }), flow, OTHER_ADMIN, customId)).status, 403);
    assert.equal((await planAction(jsonRequest(`/api/approvals/${customId}/plan`, { action: "approve_split" }), flow, REVIEWER, customId)).status, 200);
    assert.deepEqual(sent.slice(1).map(mail => mail.subject), [playerLetterSubject("Test"), namedLetterSubject("Test")]);
    // Issue #186: a new Split offer says the player picks the second date in the portal (no 28-day default).
    assert.match(sent[1].text, /First payment: €1,600.00 now\nSecond payment: €900.00 due on a date you choose in your portal, within 6 weeks/);

    // Issue #180: no separate Terms step. The payment screen opens at once; the old Terms route is gone (410, nothing stored).
    await database.prepare("UPDATE account SET status = 'active' WHERE id = ?").bind(account!.id).run();
    const player = { id: account!.id, role: "player", status: "active" };
    assert.equal(await playerRedirect(database, player), "/player/payment", "Awaiting payment: only the payment screen");
    assert.equal((await acceptTerms(jsonRequest("/api/player/payment/terms", { accept: true, version: TERMS_VERSION }), flow, player)).status, 410);
    const termsOf = () => database.prepare("SELECT terms_accepted_at, terms_version FROM payment_plans WHERE submission_id = ?").bind(id).first<{ terms_accepted_at: string | null; terms_version: string | null }>();
    assert.deepEqual(await termsOf(), { terms_accepted_at: null, terms_version: null });

    // AC5 / item 17, issue #180: the rates are locked when the offer is made. The screen lists every currency with bank details and a locked rate, each with its amount worked out
    // on the server (so the switch needs no request); the offer currency (USD here) is primary; a later rate change does not move any amount.
    const first = await paymentScreen(flow, player);
    assert.equal(first?.reference, row!.reference); assert.equal(first?.canUpload, true); assert.equal(first?.termsPath, "/terms");
    const locked = await database.prepare("SELECT fx_rates_json FROM payment_plans WHERE submission_id = ?").bind(id).first<{ fx_rates_json: string }>();
    assert.deepEqual(JSON.parse(locked!.fx_rates_json).perEur, { USD: "1.0843", GBP: "0.85" }); assert.equal(JSON.parse(locked!.fx_rates_json).rates.GBP, "1.1764705882", "1 GBP in EUR (PR #196's meaning)");
    assert.deepEqual(first?.banks.map(block => [block.currency, block.primary, block.amounts]), [["EUR", false, ["€2,500.00"]], ["GBP", false, ["£2,125.00"]], ["USD", true, ["$2,715.00"]]]);
    await settingStatement(database, "fx:USD", "1.5", "2026-11-18", "lore").run();
    await settingStatement(database, "fx:GBP", "0.9", "2026-11-18", "lore").run();
    assert.deepEqual((await paymentScreen(flow, player))?.banks.map(block => block.amounts[0]), ["€2,500.00", "£2,125.00", "$2,715.00"], "the switch uses the locked rates");

    // AC8 / item 22: an invalid file is refused and nothing changes; without the tick (the current Terms version) or with a currency the player cannot pay in, nothing changes either.
    sent.length = 0;
    const bad = await uploadProof(await proofRequest(receiptFile({ name: "proof.png", head: SIGNATURES.pdf })), flow, player);
    assert.equal(bad.status, 415);
    for (const parts of [{}, { terms: "terms-of-service-1.1-2026-11-19" }, { terms: TERMS_VERSION, currency: "AUD" }, { terms: TERMS_VERSION, note: "x" }])
      assert.equal((await uploadProof(await proofRequest(receiptFile(), parts), flow, player)).status, 400, JSON.stringify(parts));
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(id).first<{ status: string }>())?.status, "awaiting_payment");
    assert.equal((await termsOf())?.terms_accepted_at, null);
    // A valid one with the tick, sent in a switched currency (GBP): Proof uploaded, the Terms version stored with the time, the declared currency and amount at the locked rate.
    const good = await uploadProof(await proofRequest(receiptFile({ name: PROOF_NAME }), { terms: TERMS_VERSION, currency: "GBP" }), flow, player);
    assert.equal(good.status, 200);
    const accepted = await termsOf();
    assert.ok(accepted?.terms_accepted_at); assert.equal(accepted?.terms_version, TERMS_VERSION);
    assert.deepEqual(await database.prepare("SELECT declared_currency, declared_amount_minor FROM plan_payments WHERE submission_id = ?").bind(id).first(), { declared_currency: "GBP", declared_amount_minor: 212500 });
    const termsEvents = (await database.prepare("SELECT kind, detail_json FROM plan_events WHERE submission_id = ? AND kind IN ('terms_accepted', 'proof_uploaded')").bind(id).all<{ kind: string; detail_json: string }>()).results;
    assert.deepEqual(termsEvents.filter(event => event.kind === "terms_accepted").map(event => JSON.parse(event.detail_json)), [{ version: TERMS_VERSION, via: "proof_tick" }], "the acceptance, logged once");
    assert.equal((JSON.parse(termsEvents.find(event => event.kind === "proof_uploaded")!.detail_json) as { terms: string }).terms, TERMS_VERSION, "the proof carries the version ticked");
    assert.match(termsEvents.find(event => event.kind === "proof_uploaded")!.detail_json, /"currency":"GBP","amount":"£2,125.00"/);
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
    // Issue #180: staff see the declared currency and the locked quote; the transfer is recorded in the currency it arrived in (GBP) at the locked rate, its EUR value counting
    // toward the balance; an amount below the quote is flagged and can still be recorded.
    const quoted = await planReview(database, id, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() });
    assert.equal(quoted?.payments[0].declared, "£2,125.00"); assert.equal(quoted?.payments[0].declaredCurrency, "GBP");
    assert.deepEqual(quoted?.quotes.filter(quote => quote.seq === 1).map(quote => [quote.currency, quote.text]), [["EUR", "€2,500.00"], ["GBP", "£2,125.00"], ["USD", "$2,715.00"]]);
    assert.equal((await planAction(jsonRequest(`/api/approvals/${id}/plan`, { action: "record_payment", seq: 1, method: "bank_transfer", amount: "2000", currency: "AUD", receivedOn: "2026-11-19" }), flow, REVIEWER, id)).status, 409, "no locked AUD rate");
    const shortGbp = await planAction(jsonRequest(`/api/approvals/${id}/plan`, { action: "record_payment", seq: 1, method: "bank_transfer", amount: "2000", currency: "GBP", receivedOn: "2026-11-19" }), flow, REVIEWER, id);
    assert.equal(shortGbp.status, 200);
    assert.deepEqual(await shortGbp.json().then(body => { const { shortOfQuote, quote } = body as { shortOfQuote: string; quote: string }; return { shortOfQuote, quote }; }), { shortOfQuote: "£125.00", quote: "£2,125.00" });
    assert.deepEqual(await database.prepare("SELECT currency, received_minor, paid_rate, amount_minor FROM plan_payments WHERE submission_id = ? AND recorded_at IS NOT NULL").bind(id).first(),
      { currency: "GBP", received_minor: 200000, paid_rate: "1.1764705882", amount_minor: 235294 }, "£2,000.00 at 0.85 per EUR is €2,352.94, rounded down");
    assert.match((await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = 'payment_recorded'").bind(id).first<{ detail_json: string }>())!.detail_json, /"currency":"GBP","received":"£2,000.00","quote":"£2,125.00".*"shortOfQuote":"£125.00"/);
    assert.equal((await planReview(database, id, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))?.payments[0].received, "£2,000.00");
    const short = await planAction(jsonRequest(`/api/approvals/${id}/plan`, { action: "funds_received" }), flow, REVIEWER, id);
    assert.equal(short.status, 409); assert.equal((await short.json() as { amountStillDue: string }).amountStillDue, "€147.06");
    // Issue #344, #594: more than the tolerance short opens a funds reviewer task and email 28 goes at once, so the payer sees "Balance due".
    assert.equal((await paymentScreen(flow, player))?.amountStillDue, "€147.06", "the balance shows at once");
    assert.equal((await planAction(jsonRequest(`/api/approvals/${id}/plan`, { action: "record_payment", seq: 1, method: "card", amount: "2500", receivedOn: "2026-11-19" }), flow, REVIEWER, id)).status, 400, "card needs the Shopify order number");
    // Review item 6: the recorded payment is never overwritten; the rest of a short transfer is recorded as its own part, and the parts add up.
    assert.equal((await planAction(jsonRequest(`/api/approvals/${id}/plan`, { action: "record_payment", seq: 1, method: "bank_transfer", amount: "147.06", receivedOn: "2026-11-19" }), flow, REVIEWER, id)).status, 200);
    assert.equal((await planAction(jsonRequest(`/api/approvals/${id}/plan`, { action: "record_payment", seq: 1, method: "bank_transfer", amount: "2500", receivedOn: "2026-11-19" }), flow, REVIEWER, id)).status, 409, "recorded in full: a further record is refused");
    assert.equal((await paymentScreen(flow, player))?.amountStillDue, null);

    // AC11: Funds received sends "You're in" to the player and a copy to the separate payer.
    sent.length = 0;
    const funds = await planAction(jsonRequest(`/api/approvals/${id}/plan`, { action: "funds_received" }), flow, REVIEWER, id);
    assert.equal(funds.status, 200);
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(id).first<{ status: string }>())?.status, "funds_received");
    const { results: stored } = await database.prepare("SELECT method, amount_minor, received_on FROM plan_payments WHERE submission_id = ? ORDER BY created_at, amount_minor DESC").bind(id).all();
    assert.deepEqual(stored, [{ method: "bank_transfer", amount_minor: 235294, received_on: "2026-11-19" }, { method: "bank_transfer", amount_minor: 14706, received_on: "2026-11-19" }]);
    assert.equal((await database.prepare("SELECT first_funds_on FROM payment_plans WHERE submission_id = ?").bind(id).first<{ first_funds_on: string }>())?.first_funds_on, "2026-11-19");
    assert.deepEqual(sent.map(mail => [mail.to, mail.subject]), [["paul.player@example.test", "Test, you're in"], ["parent@example.test", "Payment received for Test"]]);
    assert.equal((await planAction(jsonRequest(`/api/approvals/${id}/plan`, { action: "funds_received" }), flow, REVIEWER, id)).status, 409, "a second tick changes nothing");

    // AC8 / item 8: a rejected first proof sends the split player back to Awaiting payment with the reason.
    const sara = (await database.prepare("SELECT id FROM account WHERE email = 'sara.split@example.test'").first<{ id: string }>())!;
    await database.prepare("UPDATE account SET status = 'active' WHERE id = ?").bind(sara.id).run();
    const saraUser = { id: sara.id, role: "player", status: "active" };
    const saraScreen = await paymentScreen(flow, saraUser);
    assert.deepEqual(saraScreen?.banks.map(block => [block.currency, block.primary, block.amounts]), [["EUR", true, ["€1,600.00", "€900.00"]], ["GBP", false, ["£1,360.00", "£765.00"]], ["USD", false, ["$1,735.00", "$980.00"]]],
      "NZ has no NZD account: EUR is the offer currency; the others at the locked rates");
    assert.equal(saraScreen?.split?.secondText, "€900.00 due on a date you choose in your portal, within 6 weeks");
    assert.equal((await uploadProof(await proofRequest(receiptFile(), { terms: TERMS_VERSION, secondDueOn: saraScreen!.secondPick!.highlight }), flow, saraUser)).status, 200);
    const saraPayment = (await database.prepare("SELECT id FROM plan_payments WHERE submission_id = ?").bind(customId).first<{ id: string }>())!;
    assert.equal((await planAction(jsonRequest(`/api/approvals/${customId}/plan`, { action: "reject_proof", paymentId: saraPayment.id, reason: "No transfer with this reference" }), flow, REVIEWER, customId)).status, 200);
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(customId).first<{ status: string }>())?.status, "awaiting_payment");
    assert.equal(await playerRedirect(database, saraUser), "/player/payment", "Steps 1 to 5 lock again");
    const again = await paymentScreen(flow, saraUser);
    assert.equal(again?.rejection, "No transfer with this reference"); assert.equal(again?.canUpload, true);
    // Issue #178 with issue #180: "I paid in full" is quoted in every currency at the locked rate; the tick and the declared amount use the full price in the chosen currency.
    assert.deepEqual(again?.payInFull, { amount: "€2,500.00", amounts: { EUR: "€2,500.00", GBP: "£2,125.00", USD: "$2,715.00" } });
    assert.equal((await uploadProof(await proofRequest(receiptFile(), { terms: TERMS_VERSION, currency: "GBP", payInFull: "1" }), flow, saraUser)).status, 200);
    assert.deepEqual(await database.prepare("SELECT declared_currency, declared_amount_minor FROM plan_payments WHERE submission_id = ? AND rejected_at IS NULL").bind(customId).first(), { declared_currency: "GBP", declared_amount_minor: 212500 });
    assert.ok((await database.prepare("SELECT paid_in_full_at FROM payment_plans WHERE submission_id = ?").bind(customId).first<{ paid_in_full_at: string | null }>())?.paid_in_full_at);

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
    for (const kind of ["setup_saved", "account_created", "email_sent", "terms_accepted", "payment_screen_shown", "proof_uploaded", "proof_checked", "payment_recorded", "funds_received", "welcome_pack_missing"]) assert.match(text, new RegExp(`,payment,${kind},`), kind);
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
  await seedTestPriceList(database);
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
