import assert from "node:assert/strict";
import test, { mock } from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { INVOICE_SUMMARY_NOTE, invoiceComplete, invoiceFill } from "../src/lib/invoice";
import type { InvoiceGhlValues, InvoicePrefill } from "../src/lib/invoice";
import type { BillingDetails } from "../src/lib/billing";
import { emptySetup, validateSetup } from "../src/lib/payment-plan";
import { invoicePrefill } from "../src/server/invoice-details";
import { BILLING_CLOSED, BILLING_NOT_OWNER, BILLING_ON_HOLD, saveBilling } from "../src/server/plan-billing";
import type { GhlConfig } from "../src/server/ghl";
import { staffReview } from "../src/server/payment-flow";
import { anonymisePlayer, exportPlayerData } from "../src/server/privacy";
import { handleOnboarding } from "../src/server/onboarding";
import type { OnboardingActor } from "../src/server/onboarding";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { InvoiceDetailsScreen } from "../src/components/invoice-details-screen";
import { BILLING_SUMMARY, PaymentSetupSection } from "../src/components/payment-setup-section";
import { BILLING_NONE, InvoicesLetterCard } from "../src/components/review-payment-cards";
import type { ReviewApi } from "../src/components/review-api";
import { openPortalDb } from "./portal-db";
import { LETTER_SETUP, TEST_PRICE_ROW, seedTestPriceList, validAnswers } from "./onboarding-fixtures";

/*
 * Issue #686: the invoice form filled during onboarding. The closer's optional Billing details come first, then the player's GHL address (player payer, or a parent in the player's
 * country, or a parent with no known country when the player is under 18). Every field known opens a short summary with the same ticks. The closer (or an admin) changes the
 * Billing details until the payer confirms. Nothing is written to GHL.
 */
Object.assign(globalThis, { React });

const BASE: InvoicePrefill = { legalName: "Pat Payer", email: "pat@example.test", country: "PH" };
const GHL: InvoiceGhlValues = { street: "12 Rizal Street", city: "Makati", postcode: "1200", parentCountry: "" };
const NO_BILLING = null;
const billing = (patch: Partial<BillingDetails>): BillingDetails => ({ street: "", city: "", postcode: "", country: "", ...patch });
const fill = (payerKind: string | null, input: { billing?: BillingDetails | null; ghl?: InvoiceGhlValues | null; playerMinor?: boolean } = {}) =>
  invoiceFill(BASE, { payerKind, billing: input.billing ?? NO_BILLING, ghl: input.ghl === undefined ? GHL : input.ghl, playerMinor: input.playerMinor ?? false });

/* ---------- Source order ---------- */

test("the closer's entry wins over GHL, field by field; GHL fills the rest; each source has its own label", () => {
  const { prefill } = fill("player", { billing: billing({ street: "9 Call Road", country: "PH" }) });
  assert.deepEqual(prefill, {
    ...BASE, country: "PH", street: "9 Call Road", city: "Makati", postcode: "1200",
    sources: { country: "call", street: "call", city: "application", postcode: "application" },
  });
  const all = fill("player", { billing: billing({ street: "1 A St", city: "B Town", postcode: "C1", country: "GB" }) }).prefill;
  assert.deepEqual([all.street, all.city, all.postcode, all.country], ["1 A St", "B Town", "C1", "GB"], "every closer field beats GHL");
});

test("player payer: the player's GHL address; without one and without the closer's entry, the fields stay empty", () => {
  assert.deepEqual(fill("player").prefill.sources, { street: "application", city: "application", postcode: "application" });
  // A closer billing country abroad means another address: never a GB country over a PH street.
  assert.deepEqual(fill("player", { billing: billing({ country: "GB" }) }).prefill, { ...BASE, country: "GB", sources: { country: "call" } });
  assert.equal(fill("player", { billing: billing({ country: "PH" }) }).prefill.street, "12 Rizal Street", "the player's own country: the GHL address still fills");
  assert.deepEqual(fill("player", { ghl: { ...GHL, street: "", city: "", postcode: "" } }).prefill, BASE);
});

test("parent payer: the player's address when the parent lives in the player's country, the country only when they do not", () => {
  const same = fill("parent", { ghl: { ...GHL, parentCountry: "Philippines" } }).prefill;
  assert.deepEqual([same.country, same.street, same.city, same.postcode], ["PH", "12 Rizal Street", "Makati", "1200"]);
  assert.deepEqual(same.sources, { country: "application", street: "application", city: "application", postcode: "application" });
  const other = fill("parent", { ghl: { ...GHL, parentCountry: "Spain" } }).prefill;
  assert.deepEqual(other, { ...BASE, country: "ES", sources: { country: "application" } }, "another country: country only, address empty");
  // The closer's billing country is the parent's country when given: it decides the match.
  assert.equal(fill("parent", { billing: billing({ country: "PH" }), ghl: { ...GHL, parentCountry: "Spain" } }).prefill.street, "12 Rizal Street");
  assert.equal(fill("parent", { billing: billing({ country: "ES" }), ghl: { ...GHL, parentCountry: "Philippines" } }).prefill.street, undefined);
});

test("parent payer with no known country (O1): the player's address only when the player is under 18; an unreadable country fills nothing", () => {
  assert.equal(fill("parent", { playerMinor: true }).prefill.street, "12 Rizal Street");
  assert.equal(fill("parent", { playerMinor: false }).prefill.street, undefined);
  const unreadable = fill("parent", { ghl: { ...GHL, parentCountry: "Atlantis" }, playerMinor: true });
  assert.deepEqual([unreadable.prefill.street, unreadable.prefill.countryHint, unreadable.invalid], [undefined, true, ["parentCountry"]]);
});

test("someone else pays: the closer's entry only, never the player's address; GHL unreachable: the closer's entry still fills", () => {
  assert.deepEqual(fill("other").prefill, BASE);
  assert.deepEqual(fill("other", { billing: billing({ city: "Cebu" }) }).prefill, { ...BASE, city: "Cebu", sources: { city: "call" } });
  assert.deepEqual(fill("player", { billing: billing({ street: "9 Call Road" }), ghl: null }).prefill, { ...BASE, street: "9 Call Road", sources: { street: "call" } });
});

/* ---------- Summary or form ---------- */

test("invoiceComplete: every field filled and valid; a gap, a bad value or the country hint means the full form", () => {
  const full: InvoicePrefill = { ...BASE, street: "1 A St", city: "B", postcode: "C1" };
  assert.equal(invoiceComplete(full), true);
  assert.equal(invoiceComplete({ ...full, postcode: "" }), false);
  assert.equal(invoiceComplete({ ...full, email: "not-an-email" }), false);
  assert.equal(invoiceComplete({ ...full, country: "XX" }), false);
  assert.equal(invoiceComplete({ ...full, countryHint: true }), false);
  assert.equal(invoiceComplete(BASE), false);
});

test("invoice screen: all known shows the summary, an Edit link and the unticked confirm tick (and the terms tick when needed); a gap shows the form", () => {
  const full = fill("player", { billing: billing({ street: "9 Call Road" }) }).prefill;
  const summary = renderToStaticMarkup(createElement(InvoiceDetailsScreen, { prefill: { ...full, termsNeeded: true }, invoicing: true }));
  assert.ok(summary.includes(INVOICE_SUMMARY_NOTE));
  assert.match(summary, /9 Call Road/);
  assert.match(summary, /from your call/);
  assert.equal(summary.match(/from application/g)?.length, 2);
  assert.match(summary, /Edit<\/button>/);
  assert.doesNotMatch(summary, /name="street"/, "no address inputs on the summary");
  assert.match(summary, /name="confirm"/);
  assert.match(summary, /name="terms"/, "O3: the terms tick shows on the summary too");
  assert.doesNotMatch(summary, /type="checkbox"[^>]*checked/, "never pre-ticked");
  const form = renderToStaticMarkup(createElement(InvoiceDetailsScreen, { prefill: fill("other").prefill, invoicing: true }));
  assert.match(form, /name="street"/);
  assert.ok(!form.includes(INVOICE_SUMMARY_NOTE));
});

/* ---------- The closer form ---------- */

const PLAYER = { firstName: "Paul", lastName: "Player", email: "paul@example.test", phoneCountry: "us", whatsappNational: "2025550147" };
const SETUP = (patch: Record<string, string> = {}) => ({
  ...emptySetup(), package: "one_window", windows: "Winter 2027", paymentOption: "full", btPrice: "2500", offerExpiresOn: "2026-11-30", country: "US", payerIsPlayer: "yes", ...LETTER_SETUP, ...patch,
});
const TODAY = "2026-11-18", NOW = Date.parse("2026-11-18T02:00:00Z");

test("closer setup: Billing details are optional; given values are saved; a bad country or an over-long street is refused on its own field", () => {
  const none = validateSetup(SETUP(), TODAY, NOW, PLAYER);
  assert.ok(none.ok, JSON.stringify(!none.ok && none.errors));
  assert.equal(none.setup.billing, null);
  const given = validateSetup(SETUP({ billingStreet: " 9 Call Road ", billingCountry: "gb" }), TODAY, NOW, PLAYER);
  assert.ok(given.ok, JSON.stringify(!given.ok && given.errors));
  assert.deepEqual(given.setup.billing, { street: "9 Call Road", city: "", postcode: "", country: "GB" });
  const oneLine = validateSetup(SETUP({ billingStreet: "Unit 4\n  9 Call Road" }), TODAY, NOW, PLAYER);
  assert.equal(oneLine.ok && oneLine.setup.billing?.street, "Unit 4 9 Call Road", "one line, as the invoice screen holds it");
  const bad = validateSetup(SETUP({ billingCountry: "Narnia", billingStreet: "x".repeat(301) }), TODAY, NOW, PLAYER);
  assert.ok(!bad.ok);
  assert.deepEqual([bad.errors.billingCountry, bad.errors.billingStreet], ["Choose a country from the list.", "Keep this under 300 characters."]);
});

test("closer form: Billing details are a collapsed section with the GHL address as a hint; they open by themselves once they hold a value", () => {
  const props = { errors: {}, onChange: () => undefined };
  const closed = renderToStaticMarkup(createElement(PaymentSetupSection, { ...props, setup: SETUP(), billingHint: "12 Rizal Street, 1200 Makati" }));
  const details = closed.slice(closed.indexOf("<details", closed.indexOf(BILLING_SUMMARY) - 400), closed.indexOf(BILLING_SUMMARY));
  assert.ok(closed.includes(BILLING_SUMMARY));
  assert.doesNotMatch(details, /open=""/, "collapsed: the call stays short");
  assert.match(closed, /The application has this address: 12 Rizal Street, 1200 Makati/);
  assert.match(closed, /Not given/, "a picked country can be cleared");
  assert.doesNotMatch(closed, /name="billingStreet"[^>]*required/, "never required");
  const open = renderToStaticMarkup(createElement(PaymentSetupSection, { ...props, setup: SETUP({ billingCity: "Cebu" }) }));
  assert.match(open.slice(open.indexOf("<details", open.indexOf(BILLING_SUMMARY) - 400), open.indexOf(BILLING_SUMMARY)), /open=""/);
});

/* ---------- Saving, the staff edit and the invoice screen, against a local D1 ---------- */

const ORIGIN = "https://portal.test";
const CLOSER: OnboardingActor = { id: "closer-1", email: "closer@example.test", role: "closer", status: "active", mustChangePassword: false, name: "Cara Closer" };
const OTHER_CLOSER = { id: "closer-2", role: "closer", status: "active", mustChangePassword: false };
const ADMIN = { id: "admin-1", role: "admin", status: "active", mustChangePassword: false };
const post = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });

async function onboard(deps: Parameters<typeof handleOnboarding>[1], setupPatch: Record<string, string>) {
  const form = new FormData();
  form.set("answers", JSON.stringify(validAnswers({ playerEmail: "billing.player@example.test", program: "" })));
  form.set("setup", JSON.stringify({
    package: "one_window", windows: "Winter 2027", paymentOption: "full", priceRowId: TEST_PRICE_ROW, offerExpiresOn: "2026-11-30", country: "US",
    payerName: "Pat Parent", payerEmail: "parent@example.test", payerPhoneCountry: "us", payerWhatsappNational: "202 555 0148", ...LETTER_SETUP, ...setupPatch,
  }));
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  return handleOnboarding(new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }), deps);
}

test("the closer's Billing details are saved with the registration in plan_billing; a bad billing country refuses the save", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await seedTestPriceList(database);
    const flow: FlowDeps = { database, files, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "Asia/Manila", now: () => NOW };
    const deps = { database, session: async () => CLOSER, newFlow: true, flowDeps: async () => flow, zone: "Asia/Manila", now: () => NOW };
    const saved = await onboard(deps, { billingStreet: "9 Call Road", billingPostcode: "SW1A 1AA", billingCountry: "GB" });
    assert.equal(saved.status, 200, await saved.clone().text());
    const { id } = await saved.json() as { id: string };
    assert.deepEqual(await database.prepare("SELECT street, city, postcode, country, updated_by FROM plan_billing WHERE submission_id = ?").bind(id).first(),
      { street: "9 Call Road", city: "", postcode: "SW1A 1AA", country: "GB", updated_by: "closer-1" });
    const refused = await onboard(deps, { billingCountry: "Narnia" });
    assert.equal(refused.status, 400);
    assert.match(await refused.text(), /billingCountry/);
  } finally { await proxy.dispose(); }
});

const STATE = "proof_uploaded" as const, SUB = seedSubmissionId(STATE), ME = `seed-pay-${STATE}`;
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));

async function seeded() {
  const opened = await openPortalDb(), { database } = opened;
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(database, seedPlayerSql(STATE, { passwordHash: "hash", now: "2026-11-18T02:00:00Z", offerExpiresOn: "2026-11-30" }));
  await database.batch([
    database.prepare("DELETE FROM invoice_details WHERE submission_id = ?").bind(SUB),
    database.prepare("UPDATE onboarding_submissions SET submitted_by_user_id = 'closer-1' WHERE id = ?").bind(SUB),
    database.prepare("UPDATE payment_plans SET payer_kind = 'other', country = 'PH' WHERE submission_id = ?").bind(SUB),
    ...["closer-1", "closer-2", "admin-1"].map(id => database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES (?,?,?,?,'active',1)").bind(id, id, `${id}@example.test`, id.startsWith("admin") ? "admin" : "closer")),
  ]);
  return opened;
}
const flowOf = (database: D1Database): Pick<FlowDeps, "database" | "zone" | "now"> => ({ database, zone: "Asia/Manila", now: () => NOW });

test("staff edit (O4): the closer who onboarded the player changes the Billing details until the payer confirms; the invoice screen fills from them", async () => {
  const { proxy, database } = await seeded();
  try {
    const flow = flowOf(database);
    const saved = await saveBilling(post(`/api/approvals/${SUB}/billing`, { street: "9 Call Road", city: "Cebu", postcode: "6000", country: "ph" }), flow, { ...CLOSER }, SUB);
    assert.equal(saved.status, 200, await saved.clone().text());
    const answer = await saved.json() as { review: { billing: BillingDetails; canEditBilling: boolean } };
    assert.deepEqual(answer.review.billing, { street: "9 Call Road", city: "Cebu", postcode: "6000", country: "PH" });
    assert.equal(answer.review.canEditBilling, true);
    const event = await database.prepare("SELECT actor_user_id, detail_json FROM plan_events WHERE submission_id = ? AND kind = 'billing_details_saved'").bind(SUB).first<{ actor_user_id: string; detail_json: string }>();
    assert.equal(event?.actor_user_id, "closer-1");
    assert.doesNotMatch(event!.detail_json, /Call Road|Cebu|6000/, "the event names fields, never values");

    // The payer (someone else) gets the closer's address, labelled "from your call", and the summary (every field known).
    const prefill = await invoicePrefill(database, ME, undefined, NOW);
    assert.deepEqual([prefill?.street, prefill?.city, prefill?.postcode, prefill?.country], ["9 Call Road", "Cebu", "6000", "PH"]);
    assert.deepEqual(prefill?.sources, { country: "call", street: "call", city: "call", postcode: "call" });
    assert.equal(invoiceComplete(prefill!), true);

    // A second save replaces the row (the closer corrects what the form saved).
    assert.equal((await saveBilling(post(`/api/approvals/${SUB}/billing`, { street: "10 Call Road", country: "PH" }), flow, { ...CLOSER }, SUB)).status, 200);
    assert.deepEqual(await database.prepare("SELECT street, city, postcode, country FROM plan_billing WHERE submission_id = ?").bind(SUB).first(), { street: "10 Call Road", city: "", postcode: "", country: "PH" });
    assert.equal((await saveBilling(post(`/api/approvals/${SUB}/billing`, ["street"]), flow, { ...CLOSER }, SUB)).status, 400);
    // Another closer: 403. An admin: allowed. All empty removes the row.
    assert.equal((await saveBilling(post(`/api/approvals/${SUB}/billing`, { city: "X" }), flow, OTHER_CLOSER, SUB)).status, 403);
    assert.equal((await (await saveBilling(post(`/api/approvals/${SUB}/billing`, { city: "X" }), flow, OTHER_CLOSER, SUB)).json() as { error: string }).error, BILLING_NOT_OWNER);
    assert.equal((await saveBilling(post(`/api/approvals/${SUB}/billing`, {}), flow, ADMIN, SUB)).status, 200);
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM plan_billing WHERE submission_id = ?").bind(SUB).first("n"), 0);
    const narnia = await saveBilling(post(`/api/approvals/${SUB}/billing`, { country: "Narnia" }), flow, ADMIN, SUB);
    assert.equal(narnia.status, 400);
    assert.deepEqual(await narnia.json(), { error: "Choose a country from the list.", issues: [{ path: "country", message: "Choose a country from the list." }] }, "the field the Edit window marks");
    // A D1 failure is a defect: 500, one log line with the event name only, and no address in it.
    const failing = { prepare: (query: string) => database.prepare(query), batch: () => Promise.reject(new Error("D1 down: 9 Call Road")) } as unknown as D1Database;
    const lines: string[] = [], logged = mock.method(console, "error", (line: string) => { lines.push(String(line)); });
    try {
      const broken = await saveBilling(post(`/api/approvals/${SUB}/billing`, { street: "9 Call Road" }), flowOf(failing), ADMIN, SUB);
      assert.equal(broken.status, 500);
      assert.deepEqual(lines, [JSON.stringify({ event: "billing_details_failed" })]);
    } finally { logged.mock.restore(); }
    const crossSite = new Request(`${ORIGIN}/api/approvals/${SUB}/billing`, { method: "POST", headers: { origin: "https://evil.test", host: "portal.test", "content-type": "application/json" }, body: "{}" });
    assert.equal((await saveBilling(crossSite, flow, ADMIN, SUB)).status, 403);

    // Once the payer sent the invoice details, no more changes: 409, and the review says so.
    await saveBilling(post(`/api/approvals/${SUB}/billing`, { street: "Kept St" }), flow, ADMIN, SUB);
    await database.prepare(`INSERT INTO invoice_details (submission_id, account_id, legal_name, street, city, postcode, country, email, confirm_text, submitted_at)
      VALUES (?, ?, 'Pat', '1 Confirmed St', 'Town', '1', 'PH', 'pat@example.test', 'x', '2026-11-18T03:00:00Z')`).bind(SUB, ME).run();
    const closed = await saveBilling(post(`/api/approvals/${SUB}/billing`, { street: "Late St" }), flow, ADMIN, SUB);
    assert.equal(closed.status, 409);
    assert.equal((await closed.json() as { error: string }).error, BILLING_CLOSED);
    assert.equal(await database.prepare("SELECT street FROM plan_billing WHERE submission_id = ?").bind(SUB).first("street"), "Kept St");
    assert.equal((await staffReview(flow, { ...ADMIN }, SUB))?.canEditBilling, false);
    assert.equal(await invoicePrefill(database, ME, undefined, NOW), null, "the screen does not come back");
  } finally { await proxy.dispose(); }
});

test("staff edit: an on-hold registration refuses; saving nothing over nothing writes no event", async () => {
  const { proxy, database } = await seeded();
  try {
    const flow = flowOf(database), events = () => database.prepare("SELECT COUNT(*) AS n FROM plan_events WHERE submission_id = ? AND kind = 'billing_details_saved'").bind(SUB).first("n");
    assert.equal((await saveBilling(post(`/api/approvals/${SUB}/billing`, {}), flow, ADMIN, SUB)).status, 200);
    assert.equal(await events(), 0);
    assert.equal((await staffReview(flow, { ...CLOSER }, SUB))?.canEditBilling, true);
    assert.equal((await staffReview(flow, { ...CLOSER, mustChangePassword: true }, SUB))?.canEditBilling, false, "the route would refuse this session, so no Edit button");
    await database.prepare("UPDATE onboarding_submissions SET status = 'rejected' WHERE id = ?").bind(SUB).run();
    const held = await saveBilling(post(`/api/approvals/${SUB}/billing`, { city: "Cebu" }), flow, ADMIN, SUB);
    assert.deepEqual([held.status, (await held.json() as { error: string }).error], [409, BILLING_ON_HOLD]);
    assert.equal(await events(), 0);
    assert.equal((await staffReview(flow, { ...ADMIN }, SUB))?.canEditBilling, false);
  } finally { await proxy.dispose(); }
});

test("invoice screen, parent payer with no known country (O1, server): the player's GHL address only when the plan's date of birth is under 18", async () => {
  const { proxy, database } = await seeded();
  try {
    const down: () => Promise<GhlConfig> = async () => ({ token: "t", locationId: "loc", contactType: "customer", readOnly: true, fetchImpl: async () => { throw new Error("GHL down"); } });
    await database.batch([
      database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = 'qa-686-contact' WHERE id = ?").bind(SUB),
      database.prepare(`INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, contact_json, contact_copied_at, added_by, created_at, updated_at)
        VALUES ('qa-686-contact', 'Pat', 'Player', 'pat@example.test', 'active', '{}', ?, '2026-11-18T00:00:00Z', 'test', '2026-11-18T00:00:00Z', '2026-11-18T00:00:00Z')`)
        .bind(JSON.stringify({ id: "qa-686-contact", address1: "12 Rizal Street", city: "Makati", postalCode: "1200", custom: {} })),
    ]);
    const asParent = (dateOfBirth: string) => database.prepare("UPDATE payment_plans SET payer_kind = 'parent', profile_json = ? WHERE submission_id = ?").bind(JSON.stringify({ dateOfBirth }), SUB).run();
    const quiet = async <T>(work: () => Promise<T>) => { const error = console.error, warn = console.warn; console.error = () => undefined; console.warn = () => undefined; try { return await work(); } finally { console.error = error; console.warn = warn; } };
    await asParent("2012-01-01");
    assert.equal((await quiet(() => invoicePrefill(database, ME, down, NOW)))?.street, "12 Rizal Street", "under 18: the player's address");
    await asParent("2001-01-01");
    assert.equal((await quiet(() => invoicePrefill(database, ME, down, NOW)))?.street, undefined, "an adult player: the parent may live elsewhere");
  } finally { await proxy.dispose(); }
});

test("staff card: the Billing details row and the Edit button show before the payer confirms, for a viewer who may change them", async () => {
  const { proxy, database } = await seeded();
  try {
    const flow = flowOf(database);
    await saveBilling(post(`/api/approvals/${SUB}/billing`, { street: "9 Call Road", country: "PH" }), flow, { ...CLOSER }, SUB);
    const review = (await staffReview(flow, { ...CLOSER }, SUB))!;
    const api: ReviewApi = { review, busy: false, run: async () => undefined, working: () => false, act: async () => null, notice: () => undefined, say: () => undefined, land: () => undefined };
    const html = renderToStaticMarkup(createElement(InvoicesLetterCard, { api, invoicing: false, onSaveBilling: async () => null }));
    assert.match(html, /Billing details from the call/);
    assert.match(html, /9 Call Road, Philippines/);
    assert.match(html, /Edit billing details/);
    const empty = renderToStaticMarkup(createElement(InvoicesLetterCard, { api: { ...api, review: { ...review, billing: null, canEditBilling: false } }, invoicing: false }));
    assert.ok(empty.includes(BILLING_NONE));
    assert.doesNotMatch(empty, /Edit billing details/);
  } finally { await proxy.dispose(); }
});

test("privacy: the export carries the closer's Billing details and Anonymise deletes them", async () => {
  const { proxy, database, files } = await seeded();
  try {
    await saveBilling(post(`/api/approvals/${SUB}/billing`, { street: "9 Call Road" }), flowOf(database), { ...CLOSER }, SUB);
    const exported = await exportPlayerData(database, ME, NOW) as Record<string, unknown>;
    assert.deepEqual((exported.billingFromCall as { street: string }[]).map(row => row.street), ["9 Call Road"]);
    await database.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('del-686', ?, 'open', '2026-11-18T00:00:00Z')").bind(ME).run();
    await anonymisePlayer({ database, files, now: () => NOW }, "del-686", { id: "admin-1" });
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM plan_billing WHERE submission_id = ?").bind(SUB).first("n"), 0);
  } finally { await proxy.dispose(); }
});
