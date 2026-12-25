import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { planAction, playerRedirect } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { decideVat, processInvoices, vatQueue, vatStateSql } from "../src/server/invoices";
import { invoicePrefill, submitInvoiceDetails, workOpenFor } from "../src/server/invoice-details";
import { completePlayerTask, playerTasks } from "../src/server/player-tasks";
import { ownContactId } from "../src/server/own-contact";
import { chooseCvForm } from "../src/server/cv";
import { clearZohoTokens, zohoBaseOk, zohoBooksEnabled, zohoClient, zohoProvider } from "../src/server/zoho-books";
import type { InvoiceContact, InvoiceLine, InvoiceProvider } from "../src/server/zoho-books";
import { INVOICE_CONFIRM_TEXT, INVOICE_SCREEN_TITLE, INVOICE_TERMS_REQUIRED, WORK_LOCKED_MESSAGE, vatState } from "../src/lib/invoice";
import { TERMS_VERSION } from "../src/lib/payment-plan";
import { invoiceSubject } from "../src/lib/payment-flow-mail";
import { wizardSteps } from "../src/lib/player-wizard";
import { InvoiceDetailsScreen } from "../src/components/invoice-details-screen";
import { PlayerWizardView } from "../src/components/player-wizard";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";

/*
 * Issue #176 against a local D1 and R2, with a recording mailer and a fake Zoho Books (no network): the VAT state, the compulsory invoice details screen (UI and API, it cannot be
 * skipped), the unlock of CV and footage in both orders (funds then details, details then funds), card payers, one invoice per receipt (first and later instalment), a retry that
 * makes no duplicate, the VAT tick, a void after issue, missing credentials, and the Zoho client itself through a fake fetch.
 */
Object.assign(globalThis, { React });
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z");
const LORE = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
const JADEN = { id: "jaden", role: "admin", status: "active", mustChangePassword: false };
const player = (state: SeedState) => ({ id: `seed-pay-${state}`, role: "player", status: "active" });
const account = (state: SeedState) => ({ id: `seed-pay-${state}`, email: `pay-${state.replaceAll("_", "-")}@example.test`, name: "Pay" });
const sub = seedSubmissionId;
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const jsonRequest = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
const DETAILS = { legalName: "Pat Payer", street: "1 Main Street", city: "Austin", postcode: "73301", country: "US", email: "Invoices@Example.test", confirm: true };
const NO_GHL = { token: "x", locationId: "y", contactType: "customer", fetchImpl: (async () => { throw new Error("no GHL in this test"); }) as typeof fetch };

/** A fake Zoho Books. `loseFirstCreate`: the first invoice is made but its answer is lost (the call throws), as a timeout would. */
function fakeZoho(options: { loseFirstCreate?: boolean } = {}) {
  const state = { contacts: [] as InvoiceContact[], invoices: [] as (InvoiceLine & { invoiceId: string; invoiceNumber: string })[], payments: [] as { invoiceId: string; amountMinor: number }[], lose: !!options.loseFirstCreate };
  const provider: InvoiceProvider = {
    canIssueVat: true,
    async upsertContact(contact) { state.contacts.push(contact); return contact.contactId ?? "zoho-contact-1"; },
    async findInvoiceByReference(reference) { const found = state.invoices.find(invoice => invoice.reference === reference); return found ? { invoiceId: found.invoiceId, invoiceNumber: found.invoiceNumber } : null; },
    async createInvoice(line) {
      const n = state.invoices.length + 1, made = { ...line, invoiceId: `zi-${n}`, invoiceNumber: `INV-00${n}` };
      state.invoices.push(made);
      if (state.lose) { state.lose = false; throw new Error("answer lost"); }
      return { invoiceId: made.invoiceId, invoiceNumber: made.invoiceNumber };
    },
    async recordPayment(input) { if (state.payments.some(payment => payment.invoiceId === input.invoiceId)) return "existing"; state.payments.push(input); return `zp-${state.payments.length}`; },
    async invoicePdf() { return new TextEncoder().encode("%PDF-1.4 fake invoice"); },
  };
  return { state, provider };
}

async function setup(states: readonly SeedState[], options: { zoho?: ReturnType<typeof fakeZoho> | null } = {}) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_vat_reviewer) VALUES ('jaden','Jaden','jaden@example.test','admin','active',1,1)"),
  ]);
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const state of states) {
    await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-30" }));
    // Every test starts before the invoice details are sent (the seed sends them for the work-step demos).
    await database.prepare("DELETE FROM invoice_details WHERE submission_id = ?").bind(sub(state)).run();
  }
  const zoho = options.zoho === undefined ? fakeZoho() : options.zoho;
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW,
    ...(zoho ? { invoices: async () => zoho.provider } : {}) };
  const act = (state: SeedState, body: unknown, user = LORE) => quietly(() => planAction(jsonRequest(`/api/approvals/${sub(state)}/plan`, body), flow, user, sub(state)));
  const details = (state: SeedState, body: unknown = DETAILS, deps = flow) => quietly(() => submitInvoiceDetails(jsonRequest("/api/player/invoice-details", body), deps, player(state)));
  const invoices = async (state: SeedState) => (await database.prepare("SELECT * FROM plan_invoices WHERE submission_id = ? ORDER BY seq").bind(sub(state)).all<{ payment_id: string; seq: number; status: string; currency: string; amount_minor: number; invoice_number: string | null; vat: number | null; pdf_key: string | null; emailed_at: string | null; attempts: number }>()).results;
  return { ...opened, sent, flow, act, details, invoices, zoho };
}

test("VAT state: No VAT outside the EU, Potential VAT for an EU home, Not sure, or an EU billing country even when the closer answered No", () => {
  assert.equal(vatState({ country: "US" }), "none");
  assert.equal(vatState({ country: "de" }), "potential");
  assert.equal(vatState({ country: "US", billingCountry: "FR" }), "potential", "an EU billing country moves it");
  assert.equal(vatState({ country: "US", billingCountry: "GB" }), "none", "the UK is not in the EU");
  assert.equal(vatState({ country: "US", euHome: "not_sure" }), "potential");
  assert.equal(vatState({ country: "DE", euHome: "no" }), "none", "the answer, when there is one, stands for the home");
  assert.equal(vatState({ country: "DE", euHome: "no", billingCountry: "IE" }), "potential", "the billing country wins over No");
  assert.equal(vatState({ country: "US", euHome: "yes" }), "potential", "an EU home outside an EU offer country");
  assert.equal(vatState({ country: "DE", euHome: null }), "potential", "an older plan without an answer falls back to the country");
  assert.equal(vatState({ country: "US", euHome: null }), "none");
});

test("VAT state in SQL: the stored state first, then the EU-home answer (issue #194), then the offer's country for older plans", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const state = async (vat: string | null, euHome: string | null, country: string) =>
      (await database.prepare(`SELECT ${vatStateSql("p")} AS state FROM (SELECT ? AS vat_state, ? AS eu_home, ? AS country) p`).bind(vat, euHome, country).first<{ state: string }>())?.state;
    assert.equal(await state(null, "yes", "US"), "potential");
    assert.equal(await state(null, "not_sure", "US"), "potential");
    assert.equal(await state(null, "no", "DE"), "none");
    assert.equal(await state(null, null, "de"), "potential");
    assert.equal(await state(null, null, "US"), "none");
    assert.equal(await state("none", "yes", "DE"), "none", "the stored state wins");
  } finally { await proxy.dispose(); }
});

test("the compulsory screen (UI): the title, every field and the exact tick; no skip and no close; CV and footage open with the details, before the funds (issue #366)", () => {
  const html = renderToStaticMarkup(createElement(InvoiceDetailsScreen, { prefill: { legalName: "Pat Payer", email: "pat@example.test", country: "US" }, invoicing: true }));
  assert.ok(html.includes(INVOICE_SCREEN_TITLE));
  for (const label of ["Full legal name", "Street address", "City", "Postcode", "Country", "Invoice email"]) assert.ok(html.includes(label), label);
  assert.ok(html.includes(INVOICE_CONFIRM_TEXT), "the tick, verbatim");
  assert.ok(html.includes('value="Pat Payer"') && html.includes('value="pat@example.test"'), "name and email prefilled");
  assert.doesNotMatch(html, /type="checkbox"[^>]*checked/, "the tick is never prefilled");
  assert.doesNotMatch(html, />(Skip|Close|Later|Cancel)</i, "no way past it");
  // Issue #366: details sent before the funds: Confirm your details (the welcome video is done on its own, issue #179; no Rules step, issue #365), CV information and Footage all open.
  const steps = wizardSteps({ onboarding: "proof_uploaded", cv: null, video: null, tasks: { details: null, workOpen: true, fundsReceived: false } });
  assert.deepEqual(steps.map(step => [step.id, step.phase]), [["onboarding", "done"], ["welcome", "done"], ["details", "action"], ["cv", "action"], ["video", "action"]]);
  // A closed work step (no tasks view reaches it today; the notice is the server's message).
  const locked = wizardSteps({ onboarding: "proof_uploaded", cv: null, video: null, tasks: { details: null, workOpen: false } });
  assert.deepEqual(locked.slice(3).map(step => step.state), ["locked", "locked"]);
  assert.ok(renderToStaticMarkup(createElement(PlayerWizardView, { steps: locked, selected: "cv", onSelect: () => undefined })).includes(WORK_LOCKED_MESSAGE));
  const open = wizardSteps({ onboarding: "funds_received", cv: null, video: null, tasks: { details: null, workOpen: true, fundsReceived: true } });
  assert.deepEqual(open.slice(3).map(step => step.phase), ["action", "action"]);
});

test("unlock, funds then details: the gate cannot be skipped (UI redirect and every API); the invoice waits for the details, then is issued, stored and emailed", async () => {
  const { proxy, database, files, sent, flow, act, details, invoices, zoho } = await setup(["proof_uploaded"]);
  try {
    const me = player("proof_uploaded");
    // After Send proof: the invoice screen, in place of every page; the APIs refuse the later steps.
    assert.equal(await playerRedirect(database, me), "/player/invoice-details");
    assert.equal(await ownContactId(database, me.id), null, "no contact: CV and footage APIs refuse");
    assert.equal(await workOpenFor(database, me.id), false);
    assert.equal(await playerTasks(database, me.id), null);
    assert.equal((await quietly(() => completePlayerTask(jsonRequest("/api/player/tasks", { task: "confirm_details" }), { database }, me))).status, 409);
    await assert.rejects(chooseCvForm(NO_GHL, database, account("proof_uploaded")), (error: Error & { status?: number }) => error.status === 403 && error.message === WORK_LOCKED_MESSAGE);
    assert.deepEqual(await invoicePrefill(database, me.id), { legalName: "Pat Payer", email: "payer@example.test", country: "US" }, "the payer's name and email (Q14)");

    // Funds received first: the invoice is made for the receipt and waits for the details; the player is still at the screen.
    assert.equal((await act("proof_uploaded", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "2500", receivedOn: "2026-11-17" })).status, 200);
    assert.equal((await act("proof_uploaded", { action: "funds_received" })).status, 200);
    assert.deepEqual((await invoices("proof_uploaded")).map(row => [row.seq, row.status, row.currency, row.amount_minor]), [[1, "waiting_details", "EUR", 250000]]);
    assert.equal(zoho!.state.invoices.length, 0);
    assert.equal(await playerRedirect(database, me), "/player/invoice-details", "Funds received alone does not open anything");
    assert.equal(await workOpenFor(database, me.id), false);

    // The API checks the tick and the fields; the screen has no other way out.
    const missing = await details("proof_uploaded", { ...DETAILS, confirm: false });
    assert.equal(missing.status, 400);
    assert.equal((await missing.json() as { fields: Record<string, string> }).fields.confirm, "Tick the box to confirm your details.");
    assert.equal((await details("proof_uploaded", { ...DETAILS, street: "" })).status, 400);
    assert.equal((await details("proof_uploaded", { ...DETAILS, extra: "x" })).status, 400, "unknown keys are refused");
    sent.length = 0;
    assert.equal((await details("proof_uploaded")).status, 200);
    assert.equal((await details("proof_uploaded")).status, 409, "read only after the submit (Q12)");
    const stored = await database.prepare("SELECT email, country, confirm_text FROM invoice_details WHERE submission_id = ?").bind(sub("proof_uploaded")).first<{ email: string; country: string; confirm_text: string }>();
    assert.deepEqual(stored, { email: "invoices@example.test", country: "US", confirm_text: INVOICE_CONFIRM_TEXT });

    // Both conditions met: everything opens.
    assert.equal(await playerRedirect(database, me), null);
    assert.equal(await workOpenFor(database, me.id), true);
    assert.equal((await playerTasks(database, me.id))?.workOpen, true);

    // The invoice: issued at once (No VAT), for the amount received, marked paid, PDF stored and emailed to the invoice email.
    const [invoice] = await invoices("proof_uploaded");
    assert.equal(invoice.status, "issued"); assert.equal(invoice.vat, 0); assert.equal(invoice.invoice_number, "INV-001");
    assert.equal(invoice.pdf_key, `invoices/${sub("proof_uploaded")}/${invoice.payment_id}.pdf`);
    assert.ok(await files.get(invoice.pdf_key!), "the PDF is on the player record (R2)");
    assert.deepEqual(zoho!.state.invoices.map(line => [line.reference, line.amountMinor, line.currency, line.vat]), [[invoice.payment_id, 250000, "EUR", false]]);
    assert.equal(zoho!.state.payments.length, 1);
    assert.equal(zoho!.state.contacts[0].email, "invoices@example.test");
    const mail = sent.find(item => item.subject === invoiceSubject("INV-001"));
    assert.equal(mail?.to, "invoices@example.test"); assert.equal(mail?.attachments?.[0].filename, "FUTXPERFORM-Invoice-INV-001.pdf");
    assert.ok(mail!.text.includes("Thank you, Pat.") && !mail!.text.includes("Pat Payer"), "issue #361: the first name, never the legal name");
    assert.ok(Buffer.from(mail!.attachments![0].content, "base64").toString("latin1").startsWith("%PDF"));
    const events = (await database.prepare("SELECT kind FROM plan_events WHERE submission_id = ?").bind(sub("proof_uploaded")).all<{ kind: string }>()).results.map(row => row.kind);
    for (const kind of ["invoice_details_submitted", "invoice_issued"]) assert.ok(events.includes(kind), kind);

    // The job again: nothing more.
    assert.equal(await processInvoices(flow), 0);
    assert.equal(zoho!.state.invoices.length, 1);
  } finally { await proxy.dispose(); }
});

test("unlock at the details (issue #366): CV and footage open at Proof uploaded, the funds come later; a card payer meets the screen after staff record the funds; missing Zoho credentials never block the unlock", async () => {
  const { proxy, database, flow, act, details, invoices, zoho } = await setup(["proof_uploaded", "card_link_sent"], { zoho: null });
  try {
    const me = player("proof_uploaded");
    assert.equal((await details("proof_uploaded")).status, 200);
    assert.equal(await playerRedirect(database, me), null, "the tasks open");
    assert.equal(await workOpenFor(database, me.id), true, "issue #366: CV and footage open with the details, while the payment is checked");
    assert.deepEqual([(await playerTasks(database, me.id))?.workOpen, (await playerTasks(database, me.id))?.fundsReceived], [true, false], "open, but the funds are not confirmed");
    assert.equal((await quietly(() => completePlayerTask(jsonRequest("/api/player/tasks", { task: "confirm_details" }), { database }, me))).status, 200);
    assert.equal((await act("proof_uploaded", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "2500", receivedOn: "2026-11-17" })).status, 200);
    assert.equal((await act("proof_uploaded", { action: "funds_received" })).status, 200);
    assert.equal(await workOpenFor(database, me.id), true, "still open at Funds received");
    assert.equal((await playerTasks(database, me.id))?.fundsReceived, true);
    assert.equal(zoho, null);
    assert.deepEqual((await invoices("proof_uploaded")).map(row => row.status), ["ready"], "no credentials: the invoice waits (Q5)");
    // With credentials the job issues it.
    const later = fakeZoho();
    assert.equal(await quietly(() => processInvoices({ ...flow, invoices: async () => later.provider })), 1);
    assert.deepEqual((await invoices("proof_uploaded")).map(row => row.status), ["issued"]);

    // Card payer: no proof upload; staff record the Shopify payment and tick Funds received; the next page is the invoice screen.
    const card = player("card_link_sent");
    assert.equal(await playerRedirect(database, card), "/player/payment");
    assert.equal((await act("card_link_sent", { action: "record_payment", seq: 1, method: "card", amount: "2630", receivedOn: "2026-11-17", shopifyOrder: "#1001" })).status, 200);
    assert.equal((await act("card_link_sent", { action: "funds_received" })).status, 200);
    assert.equal(await playerRedirect(database, card), "/player/invoice-details");
    assert.equal(await workOpenFor(database, card.id), false);
    assert.equal((await details("card_link_sent")).status, 200);
    assert.equal(await playerRedirect(database, card), null); assert.equal(await workOpenFor(database, card.id), true);
  } finally { await proxy.dispose(); }
});

test("one invoice per receipt: the first and a later instalment, in the currency received; a retry after a lost answer makes no duplicate; a void after issue is flagged", async () => {
  const zoho = fakeZoho({ loseFirstCreate: true });
  const { proxy, database, flow, act, details, invoices } = await setup(["funds_received_split"], { zoho });
  try {
    // An existing player at Funds received (Q13) meets the screen too; the seeded first payment was recorded after migration 0046, so it is invoiced.
    assert.equal(await playerRedirect(database, player("funds_received_split")), "/player/invoice-details");
    assert.equal((await details("funds_received_split")).status, 200);
    // The first try made the invoice in Zoho but lost the answer: failed, nothing stored.
    let [first] = await invoices("funds_received_split");
    assert.equal(first.status, "failed"); assert.equal(first.invoice_number, null); assert.equal(zoho.state.invoices.length, 1);
    // The retry finds it by its reference (the payment ID) instead of making a second, then finishes.
    assert.equal(await quietly(() => processInvoices(flow)), 1);
    [first] = await invoices("funds_received_split");
    assert.equal(first.status, "issued"); assert.equal(first.invoice_number, "INV-001"); assert.equal(first.attempts, 2);
    assert.equal(zoho.state.invoices.length, 1, "no duplicate"); assert.equal(zoho.state.payments.length, 1);
    assert.equal(await quietly(() => processInvoices(flow)), 0);

    // The second instalment, received in GBP (the reviewer enters the amount that arrived): its own invoice at once, in GBP.
    assert.equal((await act("funds_received_split", { action: "record_payment", seq: 2, method: "bank_transfer", amount: "1250", receivedOn: "2026-11-18", currency: "GBP", receivedAmount: "1062.50" })).status, 200);
    const rows = await invoices("funds_received_split");
    assert.deepEqual(rows.map(row => [row.seq, row.status, row.currency, row.amount_minor]), [[1, "issued", "EUR", 125000], [2, "issued", "GBP", 106250]]);
    assert.notEqual(rows[0].payment_id, rows[1].payment_id);
    assert.deepEqual(zoho.state.invoices.map(line => line.reference), rows.map(row => row.payment_id), "one invoice per payment record, keyed by its ID");
    assert.match(zoho.state.invoices[1].description, /^FUTXPERFORM One Window Program: Winter 2027, second payment\. Reference /, "the windows as frozen on the plan");

    // Q11: the second payment voided after its invoice was issued: void_pending, the funds reviewers are told.
    assert.equal((await act("funds_received_split", { action: "void_payment", paymentId: rows[1].payment_id, reason: "Mistyped amount" })).status, 200);
    assert.equal((await invoices("funds_received_split"))[1].status, "void_pending");
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM notifications WHERE account_id = 'lore' AND kind = 'invoice_void_pending'").first<{ n: number }>())?.n, 1);
  } finally { await proxy.dispose(); }
});

test("VAT: an EU billing country makes the offer Potential VAT; the invoice waits for the VAT reviewer's tick, then is issued with the VAT split; once per offer", async () => {
  const { proxy, database, flow, act, details, invoices, zoho } = await setup(["proof_uploaded"]);
  try {
    assert.equal((await database.prepare("SELECT vat_state FROM payment_plans WHERE submission_id = ?").bind(sub("proof_uploaded")).first<{ vat_state: string | null }>())?.vat_state, null, "seeded US offer");
    assert.equal((await details("proof_uploaded", { ...DETAILS, country: "FR" })).status, 200);
    assert.equal((await database.prepare("SELECT vat_state FROM payment_plans WHERE submission_id = ?").bind(sub("proof_uploaded")).first<{ vat_state: string }>())?.vat_state, "potential");
    assert.equal((await act("proof_uploaded", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "2500", receivedOn: "2026-11-17" })).status, 200);
    assert.equal((await act("proof_uploaded", { action: "funds_received" })).status, 200);
    assert.deepEqual((await invoices("proof_uploaded")).map(row => row.status), ["waiting_vat"], "the system never applies VAT on its own");
    assert.deepEqual((await vatQueue(database)).map(row => [row.id, row.waiting, row.billingCountry]), [[sub("proof_uploaded"), 1, "France"]]);

    const vat = (user: typeof LORE, decision: string) => quietly(() => decideVat(jsonRequest(`/api/approvals/${sub("proof_uploaded")}/vat`, { decision }), flow, user, sub("proof_uploaded")));
    assert.equal((await vat(LORE, "vat")).status, 403, "only a VAT reviewer");
    assert.equal((await vat(JADEN, "maybe")).status, 400);
    const decided = await vat(JADEN, "vat");
    assert.equal(decided.status, 200);
    assert.equal((await vat(JADEN, "no_vat")).status, 409, "once per offer");
    assert.equal((await database.prepare("SELECT vat_decision FROM payment_plans WHERE submission_id = ?").bind(sub("proof_uploaded")).first<{ vat_decision: string }>())?.vat_decision, "vat");
    assert.deepEqual(await vatQueue(database), []);
    // Issued with the VAT split, the total unchanged (tax inclusive).
    assert.deepEqual((await invoices("proof_uploaded")).map(row => [row.status, row.vat]), [["issued", 1]]);
    assert.equal(zoho!.state.invoices.length, 1); assert.equal(zoho!.state.invoices[0].vat, true); assert.equal(zoho!.state.invoices[0].amountMinor, 250000);
  } finally { await proxy.dispose(); }
});

test("the Zoho Books client: one token refresh, the organization on every call, the contact, the invoice by reference with inclusive VAT, the payment once, the PDF", async () => {
  clearZohoTokens();
  const calls: { method: string; url: URL; body: unknown; auth: string | null }[] = [];
  let balance = 2500;
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input)), method = init?.method ?? "GET", body = typeof init?.body === "string" && init.body.startsWith("{") ? JSON.parse(init.body) : init?.body ?? null;
    calls.push({ method, url, body, auth: new Headers(init?.headers).get("authorization") });
    const ok = (data: unknown) => Response.json(data);
    if (url.pathname === "/oauth/v2/token") return ok({ access_token: "tok-1", expires_in: 3600 });
    const path = url.pathname.replace("/books/v3", "");
    if (method === "GET" && path === "/contacts") return ok({ contacts: [] });
    if (method === "GET" && path === "/settings/currencies") return ok({ currencies: [{ currency_id: "cur-gbp", currency_code: "GBP" }] });
    if (method === "POST" && path === "/contacts") return ok({ contact: { contact_id: "zc-1" } });
    if (method === "GET" && path === "/invoices") return ok({ invoices: [{ invoice_id: "zi-old", invoice_number: "INV-9", reference_number: "other", status: "sent" }] });
    if (method === "POST" && path === "/invoices") return ok({ invoice: { invoice_id: "zi-1", invoice_number: "INV-1" } });
    if (method === "POST" && path === "/invoices/zi-1/status/sent") return ok({});
    if (method === "GET" && path === "/invoices/zi-1" && url.searchParams.get("accept") === "pdf") return new Response(new TextEncoder().encode("%PDF-1.7 bytes"));
    if (method === "GET" && path === "/invoices/zi-1") return ok({ invoice: { balance } });
    if (method === "POST" && path === "/customerpayments") { balance = 0; return ok({ payment: { payment_id: "zp-1" } }); }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  const client = zohoClient({ clientId: "id", clientSecret: "secret", refreshToken: "refresh", organizationId: "org-7", apiBase: "https://www.zohoapis.eu/books/v3", accountsBase: "https://accounts.zoho.eu", vatTaxId: "tax-vat", readOnly: false, fetchImpl });
  const contactId = await client.upsertContact({ name: "Pat Payer", email: "pat@example.test", street: "1 Main Street", city: "London", postcode: "N1", country: "United Kingdom", currency: "GBP" });
  assert.equal(contactId, "zc-1");
  assert.equal(await client.findInvoiceByReference("pay-1"), null, "only an exact reference matches");
  const invoice = await client.createInvoice({ contactId, reference: "pay-1", date: "2026-11-18", currency: "GBP", amountMinor: 250000, description: "Program", vat: true });
  assert.deepEqual(invoice, { invoiceId: "zi-1", invoiceNumber: "INV-1" });
  assert.equal(await client.recordPayment({ invoiceId: "zi-1", contactId, amountMinor: 250000, date: "2026-11-18", reference: "pay-1", method: "bank_transfer" }), "zp-1");
  assert.equal(await client.recordPayment({ invoiceId: "zi-1", contactId, amountMinor: 250000, date: "2026-11-18", reference: "pay-1", method: "bank_transfer" }), "existing", "paid already: no second payment");
  assert.ok(new TextDecoder().decode(await client.invoicePdf("zi-1")).startsWith("%PDF-"));

  assert.equal(calls.filter(call => call.url.pathname === "/oauth/v2/token").length, 1, "the token is cached");
  const api = calls.filter(call => call.url.pathname !== "/oauth/v2/token");
  assert.ok(api.every(call => call.url.searchParams.get("organization_id") === "org-7" && call.auth === "Zoho-oauthtoken tok-1"));
  const made = api.find(call => call.method === "POST" && call.url.pathname.endsWith("/invoices"))!.body as { reference_number: string; is_inclusive_tax: boolean; line_items: { rate: number; tax_id?: string }[] };
  assert.equal(made.reference_number, "pay-1"); assert.equal(made.is_inclusive_tax, true); assert.deepEqual([made.line_items[0].rate, made.line_items[0].tax_id], [2500, "tax-vat"]);
  assert.equal((api.find(call => call.method === "POST" && call.url.pathname.endsWith("/contacts"))!.body as { currency_id: string }).currency_id, "cur-gbp");
  assert.equal(api.filter(call => call.url.pathname.endsWith("/customerpayments")).length, 1);

  assert.equal(zohoBaseOk("https://www.zohoapis.eu/books/v3", "api"), true);
  assert.equal(zohoBaseOk("https://evil.example/books/v3", "api"), false);
  assert.equal(zohoBaseOk("https://accounts.zoho.com", "accounts"), true);
  assert.equal(zohoBaseOk("http://accounts.zoho.com", "accounts"), false);
});

/** Issue #217: a fake setting reader (no env file is read) that records the names asked for, and a fetch that fails the test if anything calls the network. */
const settings = (values: Record<string, string>) => {
  const asked: string[] = [];
  return { asked, read: async (name: string) => { asked.push(name); return values[name]; } };
};
const CREDENTIALS = { ZOHO_BOOKS_CLIENT_ID: "id", ZOHO_BOOKS_CLIENT_SECRET: "secret", ZOHO_BOOKS_REFRESH_TOKEN: "refresh", ZOHO_BOOKS_ORGANIZATION_ID: "org", ZOHO_BOOKS_API_BASE: "https://www.zohoapis.eu/books/v3", ZOHO_ACCOUNTS_BASE: "https://accounts.zoho.eu" };
async function noNetwork<T>(work: () => Promise<T>): Promise<{ value: T; calls: number; logged: string[] }> {
  const realFetch = globalThis.fetch, error = console.error, log = console.log, logged: string[] = [];
  let calls = 0;
  globalThis.fetch = (async () => { calls++; throw new Error("no network in this test"); }) as typeof fetch;
  console.error = (line: unknown) => { logged.push(String(line)); }; console.log = () => undefined;
  try { return { value: await work(), calls, logged }; } finally { globalThis.fetch = realFetch; console.error = error; console.log = log; }
}
const events = (logged: string[]) => logged.flatMap(line => { try { return [(JSON.parse(line) as { event?: string }).event]; } catch { return []; } });

test("ZOHO_BOOKS_ENABLED: on only for true; unset, empty or anything else is off", () => {
  for (const value of ["true", "TRUE", " True "]) assert.equal(zohoBooksEnabled(value), true, value);
  for (const value of [undefined, "", " ", "false", "0", "1", "yes", "on", "truee"]) assert.equal(zohoBooksEnabled(value), false, String(value));
});

test("the provider: disabled before any credential is read; on without credentials logs zoho_enabled_unconfigured; on with them the client; staging stays read-only", async () => {
  for (const values of [{}, { ZOHO_BOOKS_ENABLED: "" }, { ZOHO_BOOKS_ENABLED: "false" }, { ...CREDENTIALS, ZOHO_BOOKS_ENABLED: "off" }]) {
    const reader = settings(values);
    const { value, calls, logged } = await noNetwork(() => zohoProvider(reader.read, async () => "production"));
    assert.equal(value, "disabled");
    assert.deepEqual(reader.asked, ["ZOHO_BOOKS_ENABLED"], "no credential is read with the switch off");
    assert.equal(calls, 0); assert.deepEqual(events(logged), [], "off is the normal state: nothing logged");
  }
  const unreadable = await noNetwork(() => zohoProvider(async () => { throw new Error("no key"); }, async () => "production"));
  assert.equal(unreadable.value, "disabled", "a switch that cannot be read is off");

  const bare = await noNetwork(() => zohoProvider(settings({ ZOHO_BOOKS_ENABLED: "true" }).read, async () => "production"));
  assert.equal(bare.value, "unconfigured"); assert.equal(bare.calls, 0);
  assert.deepEqual(events(bare.logged), ["zoho_enabled_unconfigured"], "on without credentials fails loudly");
  const badBase = await noNetwork(() => zohoProvider(settings({ ...CREDENTIALS, ZOHO_BOOKS_API_BASE: "https://evil.example/books/v3", ZOHO_BOOKS_ENABLED: "true" }).read, async () => "production"));
  assert.equal(badBase.value, "unconfigured"); assert.deepEqual(events(badBase.logged), ["zoho_enabled_unconfigured"]);

  const on = await noNetwork(() => zohoProvider(settings({ ...CREDENTIALS, ZOHO_BOOKS_ENABLED: "true" }).read, async () => "production"));
  assert.equal(typeof on.value, "object", "the client, as before (issue #176)"); assert.equal(on.calls, 0, "making the client calls nothing");
  const staging = await noNetwork(() => zohoProvider(settings({ ...CREDENTIALS, ZOHO_BOOKS_ENABLED: "true" }).read, async () => "staging"));
  assert.equal(staging.value, "read_only", "staging is read-only even with the switch on");
  const readOnly = await noNetwork(() => zohoProvider(settings({ ...CREDENTIALS, ZOHO_BOOKS_ENABLED: "true", ZOHO_BOOKS_READ_ONLY: "true" }).read, async () => "production"));
  assert.equal(readOnly.value, "read_only");
});

test("switch off: confirming a payment makes no invoice row, calls nothing and retries nothing; the invoice details are still collected and the work opens", async () => {
  const { proxy, database, flow, details, invoices } = await setup(["proof_uploaded"], { zoho: null });
  try {
    const me = player("proof_uploaded"), off = settings({ ...CREDENTIALS, ZOHO_BOOKS_ENABLED: "false" });
    const offFlow: FlowDeps = { ...flow, invoices: () => zohoProvider(off.read, async () => "production") };
    const offAct = (body: unknown) => quietly(() => planAction(jsonRequest(`/api/approvals/${sub("proof_uploaded")}/plan`, body), offFlow, LORE, sub("proof_uploaded")));
    const run = await noNetwork(async () => {
      assert.equal(await playerRedirect(database, me), "/player/invoice-details", "the gate still asks for the details");
      assert.equal((await details("proof_uploaded", DETAILS, offFlow)).status, 200);
      assert.equal((await offAct({ action: "record_payment", seq: 1, method: "bank_transfer", amount: "2500", receivedOn: "2026-11-17" })).status, 200);
      assert.equal((await offAct({ action: "funds_received" })).status, 200);
      for (let i = 0; i < 3; i++) assert.equal(await processInvoices(offFlow), 0, "the scheduled job does nothing");
    });
    assert.equal(run.calls, 0, "no Zoho call");
    assert.ok(!events(run.logged).some(event => event?.startsWith("zoho_") || event === "invoice_job_failed"), "no Zoho or invoice job error");
    assert.deepEqual(await invoices("proof_uploaded"), [], "no invoice record");
    assert.ok(await database.prepare("SELECT 1 FROM invoice_details WHERE submission_id = ?").bind(sub("proof_uploaded")).first(), "details stored");
    assert.equal(await playerRedirect(database, me), null); assert.equal(await workOpenFor(database, me.id), true);
    assert.ok(off.asked.every(name => name === "ZOHO_BOOKS_ENABLED"), "no credential read");

    // Switched on later (today's behaviour): the receipt is picked up and issued once.
    const later = fakeZoho();
    assert.equal(await quietly(() => processInvoices({ ...flow, invoices: async () => later.provider })), 1);
    assert.deepEqual((await invoices("proof_uploaded")).map(row => row.status), ["issued"]);
  } finally { await proxy.dispose(); }
});

test("switch on without credentials: the invoice waits, unclaimed, with zoho_enabled_unconfigured logged each run; no Zoho call and no try used up", async () => {
  const { proxy, flow, act, details, invoices } = await setup(["proof_uploaded"], { zoho: null });
  try {
    const bare: FlowDeps = { ...flow, invoices: () => zohoProvider(settings({ ZOHO_BOOKS_ENABLED: "true" }).read, async () => "production") };
    assert.equal((await details("proof_uploaded", DETAILS, bare)).status, 200);
    assert.equal((await act("proof_uploaded", { action: "record_payment", seq: 1, method: "bank_transfer", amount: "2500", receivedOn: "2026-11-17" })).status, 200);
    assert.equal((await act("proof_uploaded", { action: "funds_received" })).status, 200);
    const run = await noNetwork(async () => { for (let i = 0; i < 3; i++) assert.equal(await processInvoices(bare), 0); });
    assert.equal(run.calls, 0);
    assert.ok(events(run.logged).filter(event => event === "zoho_enabled_unconfigured").length >= 3, "a clear error on every run");
    assert.deepEqual((await invoices("proof_uploaded")).map(row => [row.status, row.attempts]), [["ready", 0]], "no retry loop: nothing is claimed or tried");
  } finally { await proxy.dispose(); }
});

test("issue #442: a payment matched before any proof (terms never ticked) asks for the Terms of Service on the invoice screen, then records them once", async () => {
  const { proxy, database, details } = await setup(["proof_uploaded"]);
  try {
    const me = player("proof_uploaded"), id = sub("proof_uploaded");
    // As an Airwallex deposit matched by its reference leaves it: the funds are in, no proof was sent, so no terms tick.
    await database.prepare("UPDATE payment_plans SET terms_accepted_at = NULL, terms_version = NULL WHERE submission_id = ?").bind(id).run();
    await database.prepare("DELETE FROM plan_events WHERE submission_id = ? AND kind = 'terms_accepted'").bind(id).run();
    assert.equal((await invoicePrefill(database, me.id))?.termsNeeded, true, "the screen asks for the terms");
    const html = renderToStaticMarkup(createElement(InvoiceDetailsScreen, { prefill: { legalName: "Pat Payer", email: "pat@example.test", country: "US", termsNeeded: true }, invoicing: false }));
    assert.match(html, /name="terms"/, "the Terms of Service tick is shown");
    assert.ok(html.includes('href="/terms"'), "with a link to the Terms of Service");
    assert.doesNotMatch(html, /name="terms"[^>]*checked/, "never prefilled");

    const missing = await details("proof_uploaded");
    assert.equal(missing.status, 400, "no tick, no save");
    assert.equal((await missing.json() as { fields: Record<string, string> }).fields.terms, INVOICE_TERMS_REQUIRED);
    assert.equal((await details("proof_uploaded", { ...DETAILS, terms: "terms-of-service-0.1" })).status, 400, "only the current version");
    assert.equal(await database.prepare("SELECT 1 FROM invoice_details WHERE submission_id = ?").bind(id).first(), null, "nothing stored");

    assert.equal((await details("proof_uploaded", { ...DETAILS, terms: TERMS_VERSION })).status, 200);
    const plan = await database.prepare("SELECT terms_accepted_at, terms_version FROM payment_plans WHERE submission_id = ?").bind(id).first<{ terms_accepted_at: string | null; terms_version: string | null }>();
    assert.ok(plan?.terms_accepted_at, "the acceptance time is stored");
    assert.equal(plan?.terms_version, TERMS_VERSION);
    const events = (await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = 'terms_accepted'").bind(id).all<{ detail_json: string }>()).results;
    assert.deepEqual(events.map(row => JSON.parse(row.detail_json)), [{ version: TERMS_VERSION, via: "invoice_tick" }], "logged once, from this screen");
    assert.equal(await workOpenFor(database, me.id), true, "the player moves on");
  } finally { await proxy.dispose(); }
});

test("issue #442: terms already accepted with the proof are not asked again, and a terms value sent anyway changes nothing", async () => {
  const { proxy, database, details } = await setup(["proof_uploaded"]);
  try {
    const me = player("proof_uploaded"), id = sub("proof_uploaded");
    const before = await database.prepare("SELECT terms_accepted_at, terms_version FROM payment_plans WHERE submission_id = ?").bind(id).first<{ terms_accepted_at: string | null; terms_version: string | null }>();
    assert.ok(before?.terms_accepted_at, "the seed accepted them with the proof");
    assert.equal((await invoicePrefill(database, me.id))?.termsNeeded, undefined);
    assert.doesNotMatch(renderToStaticMarkup(createElement(InvoiceDetailsScreen, { prefill: { legalName: "Pat", email: "pat@example.test", country: "US" }, invoicing: false })), /name="terms"/);
    assert.equal((await details("proof_uploaded", { ...DETAILS, terms: TERMS_VERSION })).status, 200);
    const after = await database.prepare("SELECT terms_accepted_at, terms_version FROM payment_plans WHERE submission_id = ?").bind(id).first();
    assert.deepEqual(after, before, "the first acceptance is kept");
  } finally { await proxy.dispose(); }
});

test("issue #442: the staff payment plan total names what was paid once the funds are in, never an amount still owed", async () => {
  const { amountLabel } = await import("../src/components/payment-plan-review");
  assert.equal(amountLabel({ fundsReceivedAt: null, clubOutreachStartedAt: null }), "Amount due now");
  assert.equal(amountLabel({ fundsReceivedAt: "2026-12-05T12:12:00Z", clubOutreachStartedAt: null }), "First payment received");
  assert.equal(amountLabel({ fundsReceivedAt: "2026-12-05T12:12:00Z", clubOutreachStartedAt: "2026-12-05T12:12:00Z" }), "Paid in full");
});
