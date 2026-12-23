import assert from "node:assert/strict";
import test from "node:test";
import { keyFacts } from "../src/components/payment-plan-review";
import { RECORDED_AND_ACCEPTED, RECORDED_AND_TICKED, fieldAmount, fundsPlan, prefill, quoteAmount } from "../src/lib/funds-received";
import { planAction, planReview } from "../src/server/payment-flow";
import type { FlowDeps, PlanReview } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";

/*
 * Issues #692 and #693: what the record form starts from (the locked quote due now, in the currency of the proof, and today) and what one press of the Funds Received button does (the pure
 * model, here); that recording a payment also checks its proof, once (the server). The press itself, in a DOM, is funds-received-dom-693.test.ts. Fictional seed data only.
 */
type Facts = Parameters<typeof fundsPlan>[0];
type Quoted = Parameters<typeof prefill>[0];
const QUOTES = [
  { seq: 1 as const, currency: "EUR", amountMinor: 250000, text: "€2,500.00" }, { seq: 1 as const, currency: "GBP", amountMinor: 210000, text: "£2,100.00" },
  { seq: 2 as const, currency: "EUR", amountMinor: 125000, text: "€1,250.00" },
];
const proof = (declaredCurrency: string | null) => ({ seq: 1, uploadedAt: "2026-11-23T09:00:00Z", rejectedAt: null, recordedAt: null, declaredCurrency });
const quoted = (patch: Partial<Quoted> = {}): Quoted => ({ quotes: QUOTES, payments: [proof("EUR")] as never, paymentCurrency: "EUR", ...patch });

test("prefill (#692): the amount is the locked quote due now in the currency of the proof, the date is today", () => {
  assert.deepEqual(prefill(quoted(), "2026-12-21"), { currency: "EUR", amount: "2500.00", receivedOn: "2026-12-21" }, "Full plan, EUR proof: the full EUR quote");
  assert.deepEqual(prefill(quoted({ payments: [proof("GBP")] as never }), "2026-12-21"), { currency: "GBP", amount: "2100.00", receivedOn: "2026-12-21" }, "a proof in GBP: the GBP quote, in GBP");
  // A Deposit or Split plan: the quote is the deposit (the first part), not the full price. The server sends the part that is due now as the first payment's quote.
  const deposit = quoted({ quotes: [{ seq: 1, currency: "EUR", amountMinor: 100000, text: "€1,000.00" }, { seq: 1, currency: "GBP", amountMinor: 84000, text: "£840.00" }], payments: [proof("GBP")] as never });
  assert.deepEqual(prefill(deposit, "2026-12-21"), { currency: "GBP", amount: "840.00", receivedOn: "2026-12-21" }, "Deposit plan, GBP proof: the GBP deposit quote");
});

test("prefill (#692): without a proof that waits the plan's payment currency is used; a currency with no quote starts empty; a rejected or recorded proof does not set the currency", () => {
  assert.equal(prefill(quoted({ payments: [], paymentCurrency: "GBP" }), "2026-12-21").currency, "GBP");
  assert.equal(prefill(quoted({ payments: [{ ...proof("GBP"), rejectedAt: "2026-11-23T10:00:00Z" }] as never }), "2026-12-21").currency, "EUR", "the GBP proof was rejected");
  assert.equal(prefill(quoted({ payments: [{ ...proof("GBP"), recordedAt: "2026-11-23T10:00:00Z" }] as never }), "2026-12-21").currency, "EUR", "and a recorded one is not waiting");
  assert.equal(prefill(quoted({ payments: [proof("USD")] as never }), "2026-12-21").amount, "", "no USD quote: staff type it");
});

test("quoteAmount (#692): changing the currency refills the amount with that currency's quote; a field value is a plain decimal string", () => {
  assert.equal(quoteAmount({ quotes: QUOTES }, "EUR"), "2500.00");
  assert.equal(quoteAmount({ quotes: QUOTES }, "GBP"), "2100.00");
  assert.equal(quoteAmount({ quotes: QUOTES }, "USD"), "");
  assert.equal(quoteAmount({ quotes: [{ seq: 1, currency: "EUR", amountMinor: 0, text: "€0.00" }] }, "EUR"), "", "nothing due now: no amount");
  assert.equal(fieldAmount(250000), "2500.00");
  assert.equal(fieldAmount(5), "0.05");
});

const facts = (patch: Partial<Facts> = {}): Facts => ({
  quotes: QUOTES, remaining: [{ seq: 1, eurMinor: 250000, toleranceMinor: 1000 }, { seq: 2, eurMinor: 125000, toleranceMinor: 1000 }], tolerance: "€10.00",
  canFundsReceived: false, acceptAsPaid: false, revolutPending: false, amountStillDue: null, ...patch,
});
const form = (amount: string, patch: Record<string, string> = {}) => ({ method: "bank_transfer", receivedIn: "airwallex", currency: "EUR", amount, ...patch });

test("fundsPlan (#693): the exact amount records the payment and ticks Funds Received; the question names both", () => {
  const plan = fundsPlan(facts(), form("2500.00"));
  assert.deepEqual([plan.mode, plan.ends, plan.accept, plan.waits], ["record", "funds", false, null]);
  assert.equal(plan.confirm.title, "Record €2,500.00 and tick Funds Received?");
  assert.equal(plan.confirm.confirmLabel, "Funds Received");
  assert.match(String(plan.confirm.body), /You're in and the Welcome Pack/);
  assert.equal(plan.done, RECORDED_AND_TICKED);
});

test("fundsPlan (#693): within the tolerance, short or over, it is accepted as paid in full and the question says by how much", () => {
  for (const [amount, words] of [["2495.00", "€5.00 short of"], ["2505.00", "€5.00 over"]] as const) {
    const plan = fundsPlan(facts(), form(amount));
    assert.deepEqual([plan.mode, plan.ends, plan.accept], ["record", "funds", true], amount);
    assert.match(plan.confirm.title, /^Record €2,\d{3}\.00 and accept as paid in full\?$/, amount);
    assert.match(String(plan.confirm.body), new RegExp(`${words} what is due, within the €10\\.00 tolerance\\. The difference is logged as FX variance`), amount);
    assert.equal(plan.confirm.confirmLabel, "Accept as paid in full");
    assert.equal(plan.done, RECORDED_AND_ACCEPTED);
  }
});

test("fundsPlan (#693): short by more than the tolerance records only, and the question says Funds Received waits for the rest", () => {
  const plan = fundsPlan(facts(), form("2400.00"));
  assert.deepEqual([plan.mode, plan.ends, plan.accept, plan.waits], ["record", "record", false, "short"]);
  assert.equal(plan.confirm.title, "Record €2,400.00 only?");
  assert.match(String(plan.confirm.body), /€100\.00 short of what is due, more than the €10\.00 tolerance, so Funds Received waits for the rest\. The player and the payer are emailed the balance\./);
  assert.equal(plan.confirm.confirmLabel, "Record payment");
  const gbp = fundsPlan(facts(), form("1500.00", { currency: "GBP" }));
  assert.equal(gbp.confirm.title, "Record £1,500.00 only?", "named in the currency it arrived in");
  assert.match(String(gbp.confirm.body), /£600\.00 short/, "the shortfall is in that currency too");
});

test("fundsPlan (#693): another currency is judged at the locked rate: the GBP quote of £2,100.00 covers the €2,500.00 due", () => {
  const exact = fundsPlan(facts(), form("2100.00", { currency: "GBP" }));
  assert.deepEqual([exact.ends, exact.accept], ["funds", false]);
  assert.equal(exact.confirm.title, "Record £2,100.00 and tick Funds Received?");
  assert.equal(fundsPlan(facts(), form("2099.00", { currency: "GBP" })).accept, true, "£1.00 is about €1.19: inside the tolerance");
  assert.equal(fundsPlan(facts(), form("2000.00", { currency: "GBP" })).ends, "record", "£100.00 short is beyond it");
});

test("fundsPlan (#693): a card payment is judged in EUR whatever currency was left in the form", () => {
  const plan = fundsPlan(facts(), form("2500.00", { method: "card", currency: "GBP" }));
  assert.equal(plan.confirm.title, "Record €2,500.00 and tick Funds Received?");
});

test("fundsPlan (#693): Revolut money in another currency records only: Funds Received waits for its EUR amount on the convert task", () => {
  const plan = fundsPlan(facts(), form("2100.00", { currency: "GBP", receivedIn: "revolut" }));
  assert.deepEqual([plan.mode, plan.ends, plan.waits], ["record", "record", "revolut"]);
  assert.match(String(plan.confirm.body), /Funds Received waits for its EUR amount/);
  assert.equal(fundsPlan(facts(), form("2500.00", { receivedIn: "revolut" })).ends, "funds", "Revolut money in EUR is judged at once");
  assert.equal(fundsPlan(facts({ revolutPending: true }), form("2500.00")).waits, "revolut", "a convert task already open");
});

test("fundsPlan (#693): once every part is recorded and covers what is due, the press only ticks Funds Received (the retry after a failed tick), or accepts inside the tolerance", () => {
  const tick = fundsPlan(facts({ canFundsReceived: true }), form(""));
  assert.deepEqual([tick.mode, tick.ends, tick.accept], ["tick", "funds", false]);
  assert.equal(tick.confirm.title, "Tick Funds Received?");
  const accept = fundsPlan(facts({ canFundsReceived: true, acceptAsPaid: true, amountStillDue: "€5.00" }), form(""));
  assert.deepEqual([accept.mode, accept.accept], ["tick", true]);
  assert.equal(accept.confirm.title, "Accept as paid in full and tick Funds Received?");
  assert.match(String(accept.confirm.body), /€5\.00 short, within the €10\.00 tolerance/);
  assert.match(String(fundsPlan(facts({ canFundsReceived: true, acceptAsPaid: true }), form("")).confirm.body), /a little over, within/);
});

test("fundsPlan (#693): an empty or zero amount never counts as covering what is due", () => {
  for (const amount of ["", "0", "0.00"]) assert.equal(fundsPlan(facts(), form(amount)).ends, "record", JSON.stringify(amount));
  assert.equal(fundsPlan(facts(), form("")).confirm.title, "Record the payment only?");
});

test("keyFacts (#694): Paid in full with the price once fully paid, the amount still due for a split with its second payment open, Amount due now before the funds", () => {
  const base = { fundsReceivedAt: null, clubOutreachStartedAt: null, amountDue: "€2,500.00", amountStillDue: null, price: "€2,500.00", second: null, offerDeadlineText: null, offerZone: null, offerExpiresOn: "2026-12-23" };
  const labels = (patch: object) => keyFacts({ ...base, ...patch } as never).map(field => [field.label, field.value, field.hint]);
  assert.deepEqual(labels({}), [["Amount due now", "€2,500.00", undefined], ["Offer expiry", "December 23, 2026", undefined]]);
  assert.deepEqual(labels({ fundsReceivedAt: "2026-12-21T10:00:00Z", clubOutreachStartedAt: "2026-12-21T10:00:00Z" })[0], ["Paid in full", "€2,500.00", undefined]);
  const split = { fundsReceivedAt: "2026-12-21T10:00:00Z", amountDue: "€1,250.00", second: { recorded: false, amount: "€1,250.00", dueOn: "2027-01-18" } };
  assert.deepEqual(labels(split)[0], ["Amount still due", "€1,250.00", "Due January 18, 2027"]);
  assert.equal(labels({ ...split, second: { ...split.second, recorded: true } })[0]![0], "First payment received", "no stamp yet and nothing open: the old label");
  assert.deepEqual(labels({ offerDeadlineText: "Wed Dec 23, 23:59 Asia/Nicosia", offerZone: "Asia/Nicosia" })[1], ["Offer expiry", "Wed Dec 23, 23:59", "Asia/Nicosia"], "the time zone is the hint under the time");
  assert.deepEqual(labels({ offerDeadlineText: "Wed Dec 23, 23:59 Asia/Nicosia", offerZone: null })[1], ["Offer expiry", "Wed Dec 23, 23:59 Asia/Nicosia", undefined], "no zone given: the text as it is");
});

/* ---- The server: Funds Received stamps the proof as checked (#690 decision 6) ---- */
const ORIGIN = "https://portal.test", NOW = "2026-11-24T02:00:00.000Z", REVIEWER = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };

async function world(state: SeedState) {
  const opened = await openPortalDb(), { database } = opened, sub = seedSubmissionId(state);
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)").run();
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(database, seedPlayerSql(state, { passwordHash: "hash", now: NOW, offerExpiresOn: "2026-11-30" }));
  const flow: FlowDeps = { database, files: opened.files, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => Date.parse(NOW) };
  const act = (body: object) => quietly(() => planAction(new Request(`${ORIGIN}/api/approvals/${sub}/plan`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) }), flow, REVIEWER, sub));
  const events = async (kind: string) => (await database.prepare("SELECT actor_user_id AS actor_id, detail_json FROM plan_events WHERE submission_id = ? AND kind = ?").bind(sub, kind).all<{ actor_id: string | null; detail_json: string }>()).results;
  const payments = async () => (await database.prepare("SELECT seq, checked_at, checked_by, recorded_at FROM plan_payments WHERE submission_id = ? ORDER BY seq").bind(sub).all<{ seq: number; checked_at: string | null; checked_by: string | null; recorded_at: string | null }>()).results;
  const review = () => planReview(database, sub, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.parse(NOW) }) as Promise<PlanReview>;
  return { ...opened, act, events, payments, review };
}

test("recording a payment stamps its unchecked proof as checked, by the same person, and writes Proof checked to the evidence log once (#690 decision 6)", async () => {
  const w = await world("proof_uploaded");
  try {
    assert.deepEqual((await w.payments()).map(row => row.checked_at), [null], "the seeded proof waits unchecked");
    assert.equal((await w.events("proof_checked")).length, 0);
    const answer = await w.act({ action: "record_payment", seq: 1, method: "bank_transfer", amount: "2500.00", currency: "EUR", receivedOn: "2026-11-24", receivedIn: "airwallex" });
    assert.equal(answer.status, 200);
    const [row] = await w.payments();
    assert.ok(row?.checked_at && row.recorded_at, "checked and recorded");
    assert.equal(row?.checked_by, "lore", "by the person who recorded it");
    const logged = await w.events("proof_checked");
    assert.equal(logged.length, 1, "one Proof checked event, as the separate button used to write");
    assert.equal(logged[0]?.actor_id, "lore");
    assert.equal((await w.review()).canFundsReceived, true, "the payment covers what is due: only the tick is left");
    assert.equal((await w.act({ action: "funds_received" })).status, 200);
    assert.equal((await w.events("proof_checked")).length, 1, "ticking Funds Received does not write it again");
  } finally { await w.proxy.dispose(); }
});

test("a proof that was already checked is not checked twice when its payment is recorded", async () => {
  const w = await world("proof_uploaded");
  try {
    const [first] = await w.payments();
    assert.ok(first);
    assert.equal((await w.act({ action: "proof_checked", paymentId: (await w.review()).payments[0]!.id })).status, 200, "the old action still answers (the evidence log keeps its own event)");
    const stamp = (await w.payments())[0]!.checked_at;
    assert.ok(stamp);
    assert.equal((await w.act({ action: "record_payment", seq: 1, method: "bank_transfer", amount: "2500.00", currency: "EUR", receivedOn: "2026-11-24", receivedIn: "airwallex" })).status, 200);
    assert.equal((await w.payments())[0]!.checked_at, stamp, "the first stamp stands");
    assert.equal((await w.events("proof_checked")).length, 1);
  } finally { await w.proxy.dispose(); }
});

test("a payment with no uploaded proof (a card payment recorded by staff) writes no Proof checked event", async () => {
  const w = await world("card_link_sent");
  try {
    assert.equal((await w.act({ action: "record_payment", seq: 1, method: "card", amount: "2500.00", receivedOn: "2026-11-24", shopifyOrder: "#4001" })).status, 200);
    assert.equal((await w.events("proof_checked")).length, 0);
  } finally { await w.proxy.dispose(); }
});

test("the review names where each payment landed (#690: the Channel fact of the payment row)", async () => {
  const w = await world("proof_uploaded");
  try {
    assert.equal((await w.review()).payments[0]!.channel, null, "a proof that is not recorded has no channel yet");
    await w.act({ action: "record_payment", seq: 1, method: "bank_transfer", amount: "2500.00", currency: "EUR", receivedOn: "2026-11-24", receivedIn: "revolut" });
    assert.equal((await w.review()).payments[0]!.channel, "Revolut");
  } finally { await w.proxy.dispose(); }
});
