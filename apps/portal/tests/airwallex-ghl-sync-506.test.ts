import assert from "node:assert/strict";
import test from "node:test";
import { AIRWALLEX_ACTOR, emailUnmatched, processDeposit, record, runAirwallexJobs } from "../src/server/airwallex-deposits";
import type { DepositRow } from "../src/server/airwallex-deposits";
import { GHL_RETRY_BASE_MS, GHL_WRITE_TRIES, failedGhlWrites, paymentFacts, runGhlPaymentWrites } from "../src/server/ghl-payment-writes";
import { resetFieldCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { CUSTOM_APPROVER_ONLY, loadPlan, planAction, runPlanAction } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { paymentTaskAction } from "../src/server/payment-tasks";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import type { AirwallexApi, AirwallexDeposit } from "../src/server/airwallex";
import { GHL_PAYMENT_FIELDS, ghlPaymentFields, paymentNote } from "../src/lib/ghl-payment-write";
import { matchFieldDefs } from "../src/lib/players";
import { MAX_INSTALMENTS } from "../src/lib/price-book";
import { RESOLVE_GHL_CONFIRM } from "../src/lib/ghl-payment-write";
import { readFileSync } from "node:fs";
import { planPrice } from "../src/lib/payment-plan";
import type { Mail } from "../src/lib/approval-notice";
import { UNMATCHED_DEPOSIT_SUBJECT } from "../src/lib/payment-flow-mail";
import { openPortalDb } from "./portal-db";

/*
 * Issue #506 (epic #500, owner decision 3 of 9 Dec 2026): a settled, matched Airwallex deposit updates the GHL contact with exactly the approved fields, after the D1 batch, through
 * the write gate, with retries; an unmatched deposit emails the funds approvers once; Custom plans take at most 4 instalments and only the funds approver approves one.
 * A local D1, a fake Airwallex client and a fake GHL (its fetch). No network, no real mail, no real Airwallex or GHL.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), CONTACT = "ghl-contact-506";
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
const sub = seedSubmissionId;

/** The location's fields: the six #506 fields (by their GHL labels), one the deposit must never touch, and #501's total price. */
const FIELDS = [
  { id: "f-amount", name: "FXP Last Payment Amount" }, { id: "f-date", name: "FXP Last Payment Date" }, { id: "f-type", name: "FXP Payment Type" },
  { id: "f-paid", name: "Total Amount Paid", fieldKey: "contact.total_amount_paid" }, { id: "f-next", name: "FXP Next Due Date" }, { id: "f-note", name: "FXP Payment Note" },
  { id: "f-total", name: "FXP Total Price" }, { id: "f-status", name: "Program Status" },
];
const FIELD_IDS: Record<string, string> = { lastPaymentAmount: "f-amount", lastPaymentDate: "f-date", paymentType: "f-type", amountPaid: "f-paid", nextDueDate: "f-next", paymentNote: "f-note" };

/** The fake GHL: the field list, one contact (paid so far €1,000) and its PUT. `failPuts` answers that many PUTs with a 400 first; `failGets` that many contact reads with a 401. */
function fakeGhl() {
  const state = { failPuts: 0, failGets: 0, applyThenFail: 0, readOnly: false, paid: 1000 as unknown, values: {} as Record<string, string>, applied: 0, calls: [] as string[], puts: [] as { customFields: { id: string; field_value: string }[] }[] };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url), method = init?.method ?? "GET";
    state.calls.push(`${method} ${url.pathname}`);
    if (url.pathname === "/locations/loc-506/customFields") return reply({ customFields: FIELDS });
    if (url.pathname === `/contacts/${CONTACT}` && method === "GET" && state.failGets > 0) { state.failGets--; return reply({ message: "Unauthorized" }, 401); }
    if (url.pathname === `/contacts/${CONTACT}` && method === "GET") return reply({ contact: { id: CONTACT, type: "customer", customFields: [{ id: "f-paid", value: state.paid }, { id: "f-status", value: "Active" }, ...Object.entries(state.values).map(([id, value]) => ({ id, value }))] } });
    if (url.pathname === `/contacts/${CONTACT}` && method === "PUT") {
      if (state.failPuts > 0) { state.failPuts--; return reply({ message: "Bad request" }, 400); }
      const body = JSON.parse(String(init?.body)) as typeof state.puts[number], paid = body.customFields.find(field => field.id === "f-paid");
      // An applied PUT changes the contact (its Total Amount Paid and every other field sent), as GHL does.
      if (paid) state.paid = paid.field_value;
      for (const field of body.customFields) if (field.id !== "f-paid") state.values[field.id] = field.field_value;
      if (state.applyThenFail > 0) { state.applyThenFail--; state.applied++; return reply({ message: "Gateway timeout" }, 400); }
      state.puts.push(body);
      return reply({ contact: { id: CONTACT } });
    }
    return reply({ message: "not found" }, 404);
  };
  const config = async (): Promise<GhlConfig> => ({ token: "ghl-test-token", locationId: "loc-506", contactType: "customer", fetchImpl, baseUrl: "http://127.0.0.1:9", readOnly: state.readOnly });
  return { state, config, writes: () => state.calls.filter(call => !call.startsWith("GET")) };
}

/** A fake Airwallex client: only `deposit` is read here (EUR deposits are never converted). */
function fakeAirwallex() {
  const deposits = new Map<string, AirwallexDeposit>();
  const api = { deposit: async (id: string) => deposits.get(id) ?? null } as unknown as AirwallexApi;
  return { api, add: (id: string, amountMinor: number, reference: string, status = "SETTLED") => deposits.set(id, { id, amountMinor, currency: "EUR", reference, payerName: "Pat Payer", status, settledAt: "2026-11-17T10:00:00Z" }) };
}

async function world(states: readonly SeedState[], environment: FlowDeps["environment"] = "production") {
  resetFieldCache();
  const opened = await openPortalDb(), { database, files } = opened, sent: Mail[] = [], clock = { now: NOW }, ghl = fakeGhl(), airwallex = fakeAirwallex();
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer,is_funds_approver) VALUES ('jaden','Jaden','jaden@example.test','admin','active',1,1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
  ]);
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const state of states) {
    await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-25" }));
    await database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = ? WHERE id = ?").bind(CONTACT, sub(state)).run();
  }
  const flow: FlowDeps = { database, files, mailer: async mail => { sent.push(mail); }, environment, testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock.now, airwallex: airwallex.api, ghl: ghl.config };
  const reference = async (state: SeedState) => String((await database.prepare("SELECT reference FROM payment_plans WHERE submission_id = ?").bind(sub(state)).first<{ reference: string }>())?.reference);
  const firstDue = async (state: SeedState) => { const plan = (await loadPlan(database, sub(state)))!; return plan.payment_option === "split" ? plan.split_first_minor! : plan.bt_price_minor; };
  /** A deposit as the webhook stores it, then processed (the webhook's own work). */
  const land = async (id: string, amountMinor: number, referenceText: string, status = "SETTLED") => {
    airwallex.add(id, amountMinor, referenceText, status);
    await database.prepare("INSERT INTO airwallex_deposits(deposit_id, event_id, state, received_at, updated_at) VALUES (?,?,'received',?,?)").bind(id, `evt-${id}`, new Date(clock.now).toISOString(), new Date(clock.now).toISOString()).run();
    return quietly(() => processDeposit(flow, id));
  };
  const queued = (id: string) => database.prepare("SELECT * FROM ghl_payment_writes WHERE deposit_id = ?").bind(id).first<{ deposit_id: string; contact_id: string | null; attempts: number; last_error: string | null; next_at: string; done_at: string | null; failed_at: string | null; payload_json: string }>();
  const events = async (state: SeedState, kind: string) => (await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = ? ORDER BY at, rowid").bind(sub(state), kind).all<{ detail_json: string }>())
    .results.map(row => JSON.parse(row.detail_json) as Record<string, unknown>);
  /** The D1 payment record of a plan, to show a GHL hold or failure never changes it. */
  const ledger = async (state: SeedState) => JSON.stringify([
    (await database.prepare("SELECT id, seq, amount_minor, recorded_at, deposit_id, source FROM plan_payments WHERE submission_id = ? ORDER BY id").bind(sub(state)).all()).results,
    await database.prepare("SELECT status, version FROM onboarding_submissions WHERE id = ?").bind(sub(state)).first(),
    await database.prepare("SELECT next_seq, next_due_minor, funds_received_at, split_due_date FROM payment_plans WHERE submission_id = ?").bind(sub(state)).first(),
    await database.prepare("SELECT state, payment_id, eur_minor FROM airwallex_deposits ORDER BY deposit_id").all().then(result => result.results),
  ]);
  return { ...opened, sent, clock, flow, ghl, airwallex, reference, firstDue, land, queued, events, ledger };
}

const byId = (fields: { id: string; field_value: string }[]) => Object.fromEntries(fields.map(field => [field.id, field.field_value]));

/* ---------- The GHL write ---------- */

test("criterion 1: a settled EUR deposit that matches one plan writes exactly the approved fields once, Total Amount Paid adds to the previous value, the note names the payment", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    const due = await w.firstDue("awaiting_payment");
    assert.equal(await w.land("dep-full", due, await w.reference("awaiting_payment")), "recorded");
    const row = await w.queued("dep-full");
    assert.ok(row?.done_at, "written at once, after the D1 batch");
    assert.equal(row?.attempts, 1); assert.equal(row?.contact_id, CONTACT);
    assert.equal(w.ghl.state.puts.length, 1, "one PUT");
    assert.deepEqual(w.ghl.writes(), [`PUT /contacts/${CONTACT}`], "no other GHL write (no tags, no create)");
    const [body] = w.ghl.state.puts;
    assert.deepEqual(Object.keys(body!), ["customFields"], "custom fields only: no name, email, phone or tags");
    // A plan paid in one payment has no next due date: the five other fields, one entry each.
    assert.deepEqual(body!.customFields.map(field => field.id).sort(), ["f-amount", "f-date", "f-note", "f-paid", "f-type"]);
    assert.deepEqual(byId(body!.customFields), { "f-amount": (due / 100).toFixed(2), "f-date": "2026-11-17", "f-type": "Bank Transfer", "f-paid": (1000 + due / 100).toFixed(2), "f-note": "Full payment" });
    assert.equal((await w.events("awaiting_payment", "ghl_payment_queued")).length, 1);
    assert.match(String((await w.events("awaiting_payment", "ghl_payment_written"))[0]?.summary), /^GHL updated\. Last payment €[\d,.]+ on 2026-11-17, Full payment\./);
    await quietly(() => runAirwallexJobs(w.flow));
    assert.equal(w.ghl.state.puts.length, 1, "a done write is never sent again");
  } finally { await w.proxy.dispose(); }
});

test("a split's first payment: Instalment 1 of 2 and the next due date are written, and nothing else", async () => {
  const w = await world(["awaiting_payment_split"]);
  try {
    const due = await w.firstDue("awaiting_payment_split");
    assert.equal(await w.land("dep-split", due, await w.reference("awaiting_payment_split")), "recorded");
    const [body] = w.ghl.state.puts, values = byId(body!.customFields);
    assert.equal(values["f-note"], "Instalment 1 of 2");
    const plan = (await loadPlan(w.database, sub("awaiting_payment_split")))!, facts = paymentFacts(plan, 1, due, "2026-11-17");
    assert.equal(values["f-next"] ?? null, facts.nextDueOn, "the plan's next due date, when it has one");
    const allowed = new Set(Object.values(FIELD_IDS));
    assert.ok(body!.customFields.every(field => allowed.has(field.id)), "only the six approved fields");
    assert.ok(!body!.customFields.some(field => field.id === "f-status" || field.id === "f-total"), "Program Status and FXP Total Price are never written");
  } finally { await w.proxy.dispose(); }
});

test("#908: a short first payment accepted later sends its next due date to GHL, and no money again", async () => {
  type World = Awaited<ReturnType<typeof world>>;
  const split = "awaiting_payment_split" as const, id = sub(split), JADEN = { id: "jaden", role: "admin", status: "active", mustChangePassword: false };
  const request = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
  const act = async (w: World, body: unknown) => assert.equal((await quietly(() => planAction(request(`/api/approvals/${id}/plan`, body), w.flow, JADEN, id))).status, 200);
  const override = async (w: World) => {
    const task = (await w.database.prepare("SELECT id FROM payment_tasks WHERE submission_id = ? AND kind = 'short_payment' AND status = 'open'").bind(id).first<{ id: string }>())!;
    assert.equal((await quietly(() => paymentTaskAction(request(`/api/payment-tasks/${task.id}`, { action: "override", reason: "Agreed with the family" }), w.flow, JADEN, task.id))).status, 200);
  };
  const topUp = async (w: World) => {
    await act(w, { action: "record_payment", seq: 1, method: "bank_transfer", amount: "50.00", receivedIn: "revolut", receivedOn: "2026-11-20" });
    await act(w, { action: "funds_received" });
  };
  for (const [name, complete] of [["override", override], ["top-up by hand", topUp]] as const) {
    const w = await world([split]);
    try {
      const short = await w.firstDue(split) - 5_000;
      assert.equal(await w.land("dep-short", short, await w.reference(split)), "recorded");
      assert.deepEqual([w.ghl.state.puts.length, w.ghl.state.values["f-next"]], [1, undefined], `${name}: a short payment has no next due date yet`);
      const before = { paid: w.ghl.state.paid, ...w.ghl.state.values };
      w.clock.now = Date.parse("2026-11-20T10:00:00Z");
      await complete(w);
      const due = paymentFacts((await loadPlan(w.database, id))!, 1, short, "2026-11-17").nextDueOn;
      assert.equal(due, "2026-12-29", "6 weeks after the deposit settled on 17 November");
      assert.deepEqual(w.ghl.state.puts.slice(1), [{ customFields: [{ id: "f-next", field_value: due }] }], `${name}: the date alone`);
      assert.deepEqual({ paid: w.ghl.state.paid, ...w.ghl.state.values }, { ...before, "f-next": due }, `${name}: Total Amount Paid did not move`);
      await quietly(() => runAirwallexJobs(w.flow));
      assert.equal(w.ghl.state.puts.length, 2, "sent once");
    } finally { await w.proxy.dispose(); }
  }
  // GHL fails: the date is tried again like any other write, and a person can read what to set.
  const w = await world([split]);
  try {
    await w.land("dep-short", await w.firstDue(split) - 5_000, await w.reference(split));
    w.ghl.state.failPuts = GHL_WRITE_TRIES;
    await override(w);
    for (let attempt = 0; attempt < GHL_WRITE_TRIES; attempt++) { w.clock.now += GHL_RETRY_BASE_MS * 16; await quietly(() => runGhlPaymentWrites(w.flow)); }
    const [failed] = await failedGhlWrites(w.database, id);
    assert.deepEqual([failed?.state, failed?.title], ["failed", "Next payment due on 2026-12-29"]);
    assert.match(failed!.message, /Set FXP Next Due Date 2026-12-29\. Change no other field\.$/);
    await act(w, { action: "retry_ghl_write", depositId: failed!.depositId });
    assert.equal(w.ghl.state.values["f-next"], "2026-12-29");
    assert.deepEqual(await failedGhlWrites(w.database, id), []);
  } finally { await w.proxy.dispose(); }
  // Nothing was ever sent to GHL for this plan, or its own write has the date already: no extra write.
  const none = await world([split]);
  try {
    await none.database.prepare("UPDATE onboarding_submissions SET status = 'proof_uploaded' WHERE id = ?").bind(id).run();
    await act(none, { action: "record_payment", seq: 1, method: "bank_transfer", amount: (await none.firstDue(split) / 100).toFixed(2), receivedIn: "revolut", receivedOn: "2026-11-17" });
    await act(none, { action: "funds_received" });
    assert.equal((await loadPlan(none.database, id))!.status, "funds_received");
    assert.deepEqual(none.ghl.state.puts, []);
  } finally { await none.proxy.dispose(); }
  const parts = await world([split]);
  try {
    const due = await parts.firstDue(split), reference = await parts.reference(split);
    await parts.land("dep-part", due - 5_000, reference); await parts.land("dep-rest", 5_000, reference);
    assert.deepEqual([parts.ghl.state.puts.length, parts.ghl.state.values["f-next"], Number(parts.ghl.state.paid)], [2, "2026-12-29", 1000 + due / 100]);
  } finally { await parts.proxy.dispose(); }
});

test("the field set and the note, pure: six fields with a next due date, Total Amount Paid = previous + amount, Instalment 2 of 3; a missing field or an unreadable total writes nothing", () => {
  const defs = matchFieldDefs(FIELDS), contact = { id: CONTACT, customFields: [{ id: "f-paid", value: "1.250,50" }] };
  const facts = { seq: 2, of: 3, amountMinor: 80_000, paidOn: "2026-12-20", method: "bank_transfer" as const, nextDueOn: "2027-01-20" };
  const resolved = ghlPaymentFields(defs, contact, facts);
  assert.ok(resolved.ok);
  assert.deepEqual(resolved.fields.map(field => field.id), GHL_PAYMENT_FIELDS.map(key => FIELD_IDS[key]), "exactly the six fields, in order, one each");
  assert.deepEqual(byId(resolved.fields), { "f-amount": "800.00", "f-date": "2026-12-20", "f-type": "Bank Transfer", "f-paid": "2050.50", "f-next": "2027-01-20", "f-note": "Instalment 2 of 3" });
  assert.equal(resolved.paidMinor, 205_050);
  assert.equal(paymentNote(1, 1), "Full payment"); assert.equal(paymentNote(4, 4), "Instalment 4 of 4");
  assert.equal(byId((ghlPaymentFields(defs, { id: CONTACT }, facts) as { fields: { id: string; field_value: string }[] }).fields)["f-paid"], "800.00", "an empty Total Amount Paid counts as 0");
  assert.deepEqual(ghlPaymentFields(matchFieldDefs(FIELDS.filter(field => field.id !== "f-note")), contact, facts), { ok: false, error: "field_missing", missing: ["paymentNote"] });
  assert.deepEqual(ghlPaymentFields(defs, { id: CONTACT, customFields: [{ id: "f-paid", value: "a lot" }] }, facts), { ok: false, error: "paid_unreadable" });
});

test("criterion 2: a deposit that has not settled writes nothing to GHL and queues nothing", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    const due = await w.firstDue("awaiting_payment"), reference = await w.reference("awaiting_payment");
    assert.equal(await w.land("dep-pending", due, reference, "PENDING"), "waiting");
    assert.equal(await w.land("dep-failed", due, reference, "FAILED"), "ignored");
    await quietly(() => runAirwallexJobs(w.flow));
    assert.equal(await w.queued("dep-pending"), null); assert.equal(await w.queued("dep-failed"), null);
    assert.deepEqual(w.ghl.state.calls, [], "GHL is not even read");
  } finally { await w.proxy.dispose(); }
});

test("extra criterion: in production with GHL_READ_ONLY on the queue row stays pending (no try counted) and D1 is unchanged; it is sent once the gate allows it", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    w.ghl.state.readOnly = true;
    const due = await w.firstDue("awaiting_payment");
    assert.equal(await w.land("dep-held", due, await w.reference("awaiting_payment")), "recorded");
    const recorded = await w.ledger("awaiting_payment");
    for (let run = 0; run < 3; run++) { w.clock.now += GHL_RETRY_BASE_MS; await quietly(() => runAirwallexJobs(w.flow)); }
    const row = await w.queued("dep-held");
    assert.equal(row?.done_at, null); assert.equal(row?.failed_at, null); assert.equal(row?.attempts, 0, "a held write is not a failed try");
    assert.deepEqual(w.ghl.state.calls, [], "nothing read or written while read-only");
    assert.equal(await w.ledger("awaiting_payment"), recorded, "the D1 payment record is unchanged");
    w.ghl.state.readOnly = false;
    assert.equal((await quietly(() => runAirwallexJobs(w.flow))).ghlPaymentWrites, 1);
    assert.ok((await w.queued("dep-held"))?.done_at);
  } finally { await w.proxy.dispose(); }
});

test("extra criterion: the first try fails, the second succeeds: GHL still holds the base, so the amount is added once; one entry per field, done_at is set", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    w.ghl.state.failPuts = 1;
    const due = await w.firstDue("awaiting_payment");
    assert.equal(await w.land("dep-retry", due, await w.reference("awaiting_payment")), "recorded", "a GHL failure never undoes the D1 record");
    let row = await w.queued("dep-retry");
    assert.equal(row?.attempts, 1); assert.equal(row?.last_error, "ghl_400"); assert.equal(row?.done_at, null);
    assert.equal(row?.next_at, new Date(NOW + GHL_RETRY_BASE_MS).toISOString(), "the next try in 15 minutes");
    const reads = () => w.ghl.state.calls.filter(call => call === `GET /contacts/${CONTACT}`).length, readsBefore = reads();
    assert.equal(JSON.parse(row!.payload_json).base, 100_000, "the base: GHL's total read before the first PUT");
    await quietly(() => runAirwallexJobs(w.flow));
    assert.equal((await w.queued("dep-retry"))?.attempts, 1, "not before its time");
    w.clock.now += GHL_RETRY_BASE_MS;
    assert.equal((await quietly(() => runAirwallexJobs(w.flow))).ghlPaymentWrites, 1);
    row = await w.queued("dep-retry");
    assert.ok(row?.done_at); assert.equal(row?.attempts, 2); assert.equal(row?.last_error, null);
    assert.equal(w.ghl.state.puts.length, 1, "one successful call");
    const fields = w.ghl.state.puts[0]!.customFields;
    assert.equal(new Set(fields.map(field => field.id)).size, fields.length, "one entry per field");
    assert.equal(byId(fields)["f-paid"], (1000 + due / 100).toFixed(2), "Total Amount Paid added once, to the base");
    assert.equal(reads(), readsBefore + 1, "the retry reads GHL again before it writes");
    assert.equal((await w.events("awaiting_payment", "ghl_payment_written"))[0]?.attempt, 2);
  } finally { await w.proxy.dispose(); }
});

test("criterion 6: after 5 failed tries the write stops, is logged on the plan and the funds reviewers are told; the D1 record stays", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    w.ghl.state.failPuts = 99;
    const due = await w.firstDue("awaiting_payment");
    await w.land("dep-fail", due, await w.reference("awaiting_payment"));
    const recorded = await w.ledger("awaiting_payment");
    for (let run = 0; run < 10; run++) { w.clock.now += 4 * GHL_RETRY_BASE_MS * 2; await quietly(() => runAirwallexJobs(w.flow)); }
    const row = await w.queued("dep-fail");
    assert.equal(row?.attempts, GHL_WRITE_TRIES); assert.ok(row?.failed_at); assert.equal(row?.done_at, null);
    assert.equal(w.ghl.writes().length, GHL_WRITE_TRIES, "no sixth try");
    assert.match(String((await w.events("awaiting_payment", "ghl_payment_failed"))[0]?.summary), /^GHL may or may not have been updated after 5 tries \(ghl_400\): it answered with an error after the update was sent\. Check GHL before you change it\. The payment is recorded in the portal\./);
    const notices = (await w.database.prepare("SELECT account_id, body FROM notifications WHERE kind = 'ghl_payment_failed' ORDER BY account_id").all<{ account_id: string; body: string }>()).results;
    assert.deepEqual(notices.map(row => row.account_id), ["jaden", "lore"], "every funds reviewer, once");
    // What a person needs to fix GHL by hand: the contact, the amount, the date and each value (Total Amount Paid as the target read on the first try, and the note).
    const euros = `€${(due / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`, target = `€${(1000 + due / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
    for (const part of [`Contact ${CONTACT}`, `FXP Last Payment Amount ${euros}`, "FXP Last Payment Date 2026-11-17", "FXP Payment Type Bank Transfer", `Total Amount Paid ${target}`, 'FXP Payment Note "Full payment"'])
      assert.ok(notices[0]!.body.includes(part), `${part} in: ${notices[0]!.body}`);
    assert.equal(await w.ledger("awaiting_payment"), recorded);
  } finally { await w.proxy.dispose(); }
});

/* ---------- Unmatched deposits ---------- */

test("criterion 3: an unmatched deposit opens a Payment task and emails each funds approver once, with the amount, date and reference only", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    assert.equal(await w.land("dep-nobody", 123_400, "FXP-ZZZZZZ thanks"), "task");
    const task = await w.database.prepare("SELECT kind FROM payment_tasks WHERE deposit_id = 'dep-nobody'").first<{ kind: string }>();
    assert.equal(task?.kind, "unmatched");
    assert.equal(w.sent.length, 1, "the approver only (Lore is a reviewer, not the approver)");
    const [mail] = w.sent;
    assert.equal(mail?.to, "jaden@example.test"); assert.equal(mail?.subject, UNMATCHED_DEPOSIT_SUBJECT);
    assert.match(mail!.text, /EUR 1,234\.00/); assert.match(mail!.text, /2026-11-17/); assert.match(mail!.text, /FXP-ZZZZZZ thanks/);
    assert.doesNotMatch(mail!.text, /Pat Payer/, "no payer name");
    assert.equal(await quietly(() => emailUnmatched(w.flow, { deposit_id: "dep-nobody", amount_minor: 123_400, currency: "EUR", reference_text: "x", settled_at: null, received_at: new Date(NOW).toISOString() }, NOW)), 0, "once per deposit");
    assert.equal(w.sent.length, 1);
    assert.equal(await w.queued("dep-nobody"), null, "unmatched money writes nothing to GHL");
    assert.deepEqual(w.ghl.state.calls, []);
  } finally { await w.proxy.dispose(); }
});

test("criterion 4: a deposit matched by hand updates GHL as in criterion 1", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    const due = await w.firstDue("awaiting_payment");
    await w.land("dep-typo", due, "FXP-TYP0OO");
    const task = (await w.database.prepare("SELECT id FROM payment_tasks WHERE deposit_id = 'dep-typo'").first<{ id: string }>())!;
    const request = new Request(`${ORIGIN}/api/payment-tasks/${task.id}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify({ action: "match", reference: await w.reference("awaiting_payment") }) });
    const response = await quietly(() => paymentTaskAction(request, w.flow, { id: "lore", role: "admin", status: "active", mustChangePassword: false }, task.id));
    assert.equal(response.status, 200);
    assert.ok((await w.queued("dep-typo"))?.done_at);
    assert.equal(byId(w.ghl.state.puts[0]!.customFields)["f-note"], "Full payment");
  } finally { await w.proxy.dispose(); }
});

/* ---------- Custom plans ---------- */

test("criterion 5: a Custom plan takes 2 to 4 instalments on a new save; 5 is refused; a stored plan with more stays valid", () => {
  assert.equal(MAX_INSTALMENTS, 4);
  const answers = (count: number) => ({ package: "one_window", paymentOption: "custom", btPrice: "4000", priceRowId: "", customAmount: "", splitFirst: "", splitSecond: "",
    instalments: JSON.stringify(Array.from({ length: count }, (_, index) => ({ amount: "500", dueOn: `2027-0${index + 1}-15` }))) });
  const five = planPrice(answers(5), "2026-12-10");
  assert.equal(five.errors.instalments, "Enter 2 to 4 instalments, each with an amount and a due date.");
  const four = planPrice(answers(4), "2026-12-10");
  assert.equal(four.errors.instalments, undefined); assert.equal(four.custom, true, "flagged for approval"); assert.equal(four.schedule?.length, 4);
  const stored = { payment_option: "split", paid_in_full_card: 0, paid_in_full_at: null, split_second_minor: 200_000, split_due_date: "2027-03-15", first_funds_on: "2026-12-01", second_due_pick_required: 0,
    schedule_json: JSON.stringify(Array.from({ length: 6 }, (_, index) => ({ amountMinor: 50_000, dueOn: `2027-0${index + 1}-15` }))) } as never;
  assert.equal(paymentFacts(stored, 3, 50_000, "2027-03-14").of, 6, "an existing 6-instalment plan is paid as saved");
});

test("extra criterion: a funds reviewer without the approver flag gets 403 on approve_split for a Custom plan; the funds approver approves it; a plain custom split stays a reviewer's", async () => {
  const w = await world(["awaiting_payment_split"]);
  try {
    const id = sub("awaiting_payment_split");
    await w.database.prepare("UPDATE payment_plans SET split_custom = 1, split_approved_at = NULL, split_declined_at = NULL, schedule_json = ? WHERE submission_id = ?")
      .bind(JSON.stringify([{ amountMinor: 100_000, dueOn: "2026-11-25" }, { amountMinor: 100_000, dueOn: "2026-12-25" }, { amountMinor: 100_000, dueOn: "2027-01-25" }]), id).run();
    const flow = { ...w.flow, defer: () => undefined };
    const refused = await quietly(async () => runPlanAction(flow, "lore", (await loadPlan(w.database, id))!, { action: "approve_split" }));
    assert.equal(refused.status, 403);
    assert.equal(((await refused.json()) as { error: string }).error, CUSTOM_APPROVER_ONLY);
    assert.equal((await w.database.prepare("SELECT split_approved_at FROM payment_plans WHERE submission_id = ?").bind(id).first<{ split_approved_at: string | null }>())?.split_approved_at, null);
    const approved = await quietly(async () => runPlanAction(flow, "jaden", (await loadPlan(w.database, id))!, { action: "approve_split" }));
    assert.equal(approved.status, 200);
    // A split with custom amounts but no dated schedule is not a Custom plan: a funds reviewer still approves it.
    await w.database.prepare("UPDATE payment_plans SET split_approved_at = NULL, split_approved_by = NULL, schedule_json = NULL WHERE submission_id = ?").bind(id).run();
    await w.database.prepare("DELETE FROM plan_events WHERE submission_id = ? AND kind = 'split_approved'").bind(id).run();
    assert.equal((await quietly(async () => runPlanAction(flow, "lore", (await loadPlan(w.database, id))!, { action: "approve_split" }))).status, 200);
  } finally { await w.proxy.dispose(); }
});

test("staging with its switch off: the write is skipped for good with its reason, and never sent, even after the switch is turned on", async () => {
  const w = await world(["awaiting_payment"], "staging");
  try {
    w.ghl.state.readOnly = true;
    const due = await w.firstDue("awaiting_payment");
    assert.equal(await w.land("dep-staging", due, await w.reference("awaiting_payment")), "recorded");
    const row = await w.database.prepare("SELECT skipped_at, skip_reason, done_at, attempts FROM ghl_payment_writes WHERE deposit_id = 'dep-staging'").first<{ skipped_at: string | null; skip_reason: string | null; done_at: string | null; attempts: number }>();
    assert.ok(row?.skipped_at); assert.equal(row?.skip_reason, "staging_read_only"); assert.equal(row?.done_at, null); assert.equal(row?.attempts, 0);
    assert.match(String((await w.events("awaiting_payment", "ghl_payment_skipped"))[0]?.summary), /never sent to GHL/);
    w.ghl.state.readOnly = false; // the switch is turned on later
    for (let run = 0; run < 3; run++) { w.clock.now += GHL_RETRY_BASE_MS; await quietly(() => runAirwallexJobs(w.flow)); }
    assert.deepEqual(w.ghl.writes(), [], "never sent to the production location");
  } finally { await w.proxy.dispose(); }
});

test("Retry GHL update when GHL's total changed after the failure (QA: 3500 then 3600): nothing is written, the row needs a person, Retry is refused until it is marked resolved", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    w.ghl.state.failPuts = 99; w.ghl.state.paid = 3500;
    const due = await w.firstDue("awaiting_payment"), id = sub("awaiting_payment");
    await w.land("dep-retry-hand", due, await w.reference("awaiting_payment"));
    for (let run = 0; run < 6; run++) { w.clock.now += 8 * GHL_RETRY_BASE_MS; await quietly(() => runAirwallexJobs(w.flow)); }
    assert.ok((await w.queued("dep-retry-hand"))?.failed_at);
    w.ghl.state.failPuts = 0; w.ghl.state.paid = 3600; // someone changed GHL by hand meanwhile (it was 3500 when the portal first read it)
    // The page's route (POST /api/approvals/[id]/plan), which answers with the review.
    const onPage = (body: Record<string, unknown>) => planAction(new Request(`${ORIGIN}/api/approvals/${id}/plan`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) }),
      w.flow, { id: "lore", role: "admin", status: "active", mustChangePassword: false }, id);
    const retried = await quietly(() => onPage({ action: "retry_ghl_write", depositId: "dep-retry-hand" }));
    assert.equal(retried.status, 200);
    const answer = (await retried.json()) as { ghlMessage: string; ghlFailed: boolean; review: { ghlFailed: { depositId: string; state: string; message: string }[] } };
    const target = `€${(3500 + due / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
    assert.equal(answer.ghlMessage, `GHL's total changed since the failed update (was €3,500.00, expected ${target}, now €3,600.00). Set it by hand.`);
    assert.equal(answer.ghlFailed, true);
    assert.equal(w.ghl.state.puts.length, 0, "nothing written"); assert.equal(w.ghl.state.paid, 3600);
    const row = await w.database.prepare("SELECT needs_manual_at, failed_at, done_at, last_error FROM ghl_payment_writes WHERE deposit_id = 'dep-retry-hand'").first<{ needs_manual_at: string | null; failed_at: string | null; done_at: string | null; last_error: string }>();
    assert.ok(row?.needs_manual_at); assert.equal(row?.done_at, null); assert.equal(row?.last_error, "total_changed");
    assert.deepEqual(answer.review.ghlFailed.map(item => item.state), ["needs_manual"], "the plan page lists it to set by hand");
    assert.match(answer.review.ghlFailed[0]!.message, /if €3,600\.00 does not include this €[\d,.]+ payment yet, set it to €[\d,.]+; if it does, leave it/);
    assert.equal((await w.events("awaiting_payment", "ghl_payment_needs_manual")).length, 1);
    assert.equal((await w.database.prepare("SELECT COUNT(*) AS n FROM notifications WHERE kind = 'ghl_payment_needs_manual'").first<{ n: number }>())?.n, 2, "each funds reviewer is told");
    // A later Retry is refused, and the cron never sends it.
    assert.equal((await quietly(async () => runPlanAction(w.flow, "lore", (await loadPlan(w.database, id))!, { action: "retry_ghl_write", depositId: "dep-retry-hand" }))).status, 409);
    w.clock.now += 8 * GHL_RETRY_BASE_MS; await quietly(() => runAirwallexJobs(w.flow));
    assert.equal(w.ghl.state.puts.length, 0);
    // A funds reviewer sets GHL by hand and marks it resolved: closed, off the page, still no Retry.
    const resolved = await quietly(() => onPage({ action: "resolve_ghl_write", depositId: "dep-retry-hand", confirmed: true }));
    assert.equal(resolved.status, 200);
    assert.deepEqual(((await resolved.json()) as { review: { ghlFailed: unknown[] } }).review.ghlFailed, []);
    assert.equal((await w.database.prepare("SELECT resolved_by FROM ghl_payment_writes WHERE deposit_id = 'dep-retry-hand'").first<{ resolved_by: string }>())?.resolved_by, "lore");
    assert.equal((await w.events("awaiting_payment", "ghl_payment_resolved")).length, 1);
    assert.equal((await quietly(async () => runPlanAction(w.flow, "lore", (await loadPlan(w.database, id))!, { action: "retry_ghl_write", depositId: "dep-retry-hand" }))).status, 409);
    assert.equal((await quietly(async () => runPlanAction(w.flow, "lore", (await loadPlan(w.database, id))!, { action: "resolve_ghl_write", depositId: "dep-retry-hand", confirmed: true }))).status, 409, "once");
  } finally { await w.proxy.dispose(); }
});

/* ---------- Retry after an ambiguous failure (QA re-check, check 3) ---------- */

/** Runs the cron until the write fails for good (5 tries). */
const failForGood = async (w: Awaited<ReturnType<typeof world>>, depositId: string) => {
  for (let run = 0; run < 8 && !(await w.queued(depositId))?.failed_at; run++) { w.clock.now += 8 * GHL_RETRY_BASE_MS; await quietly(() => runAirwallexJobs(w.flow)); }
  assert.ok((await w.queued(depositId))?.failed_at, "failed for good");
};
const retry = async (w: Awaited<ReturnType<typeof world>>, depositId: string, state: SeedState = "awaiting_payment") => {
  const response = await quietly(async () => runPlanAction(w.flow, "lore", (await loadPlan(w.database, sub(state)))!, { action: "retry_ghl_write", depositId }));
  return { status: response.status, body: await response.json() as { ghlMessage?: string; ghlFailed?: boolean; error?: string } };
};

test("Retry after GHL applied the write but answered with an error, then could not be read: GHL already holds the target, so nothing is added again and the row is done", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    w.ghl.state.applyThenFail = 1; // the first PUT is applied but answers with an error
    const due = await w.firstDue("awaiting_payment"), target = (1000 + due / 100).toFixed(2);
    await w.land("dep-ambiguous", due, await w.reference("awaiting_payment"));
    w.ghl.state.failGets = 99; // every later read fails
    await failForGood(w, "dep-ambiguous");
    assert.equal(w.ghl.state.paid, target, "GHL holds the target although the answer was an error");
    assert.match(String((await w.events("awaiting_payment", "ghl_payment_failed"))[0]?.summary), /^GHL may or may not have been updated after 5 tries \(ghl_401\)/, "never \"not updated\" after an ambiguous error");
    w.ghl.state.failGets = 0;
    const answer = await retry(w, "dep-ambiguous");
    assert.equal(answer.status, 200);
    assert.equal(answer.body.ghlMessage, "GHL already had this payment, so nothing was added again. Marked as done."); assert.equal(answer.body.ghlFailed, false);
    assert.equal(w.ghl.state.paid, target, "no double add (it was 2600 → 4200 before the fix)");
    assert.equal(w.ghl.state.puts.length, 0, "no new PUT");
    assert.ok((await w.queued("dep-ambiguous"))?.done_at);
    assert.equal((await w.events("awaiting_payment", "ghl_payment_already_applied")).length, 1);
  } finally { await w.proxy.dispose(); }
});

test("Retry after an error before the write: the amount is added once, and the page gets the real result", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    w.ghl.state.failPuts = 99;
    const due = await w.firstDue("awaiting_payment");
    await w.land("dep-before", due, await w.reference("awaiting_payment"));
    await failForGood(w, "dep-before");
    assert.equal(w.ghl.state.paid, 1000, "nothing reached GHL");
    w.ghl.state.failPuts = 0;
    const answer = await retry(w, "dep-before");
    assert.equal(answer.body.ghlMessage, "GHL updated."); assert.equal(answer.body.ghlFailed, false);
    assert.equal(w.ghl.state.paid, (1000 + due / 100).toFixed(2), "added once");
    assert.equal(w.ghl.state.puts.length, 1);
  } finally { await w.proxy.dispose(); }
});

test("two Retries: the first fails again after GHL applied it, the second finds the target and adds nothing; a second click on a done row is refused", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    w.ghl.state.failPuts = 99;
    const due = await w.firstDue("awaiting_payment"), target = (1000 + due / 100).toFixed(2);
    await w.land("dep-twice", due, await w.reference("awaiting_payment"));
    await failForGood(w, "dep-twice");
    // Retry 1: GHL applies the PUT but answers with an error; then every read fails until the row fails again.
    w.ghl.state.failPuts = 0; w.ghl.state.applyThenFail = 1;
    const first = await retry(w, "dep-twice");
    assert.equal(first.status, 200); assert.equal(first.body.ghlFailed, true);
    assert.match(String(first.body.ghlMessage), /^GHL may or may not have been updated \(ghl_400\): it answered with an error after the update was sent\. It is tried again automatically in 15 minutes, and GHL is read first, so nothing is added twice\.$/);
    assert.equal((await w.events("awaiting_payment", "ghl_payment_retry_failed")).length, 1, "the failed retry is in the evidence log");
    w.ghl.state.failGets = 99;
    await failForGood(w, "dep-twice");
    assert.equal(w.ghl.state.paid, target);
    // Retry 2: GHL already holds it.
    w.ghl.state.failGets = 0;
    const second = await retry(w, "dep-twice");
    assert.equal(second.body.ghlFailed, false); assert.match(String(second.body.ghlMessage), /^GHL already had this payment/);
    assert.equal(w.ghl.state.paid, target, "added once in total");
    assert.equal((await retry(w, "dep-twice")).status, 409, "a done row cannot be retried");
  } finally { await w.proxy.dispose(); }
});

/* ---------- The base and target rule on the cron's own retries (QA re-check of ffd7cd3a) ---------- */

test("cron retry after another payment (an automated one) moved GHL's total: nothing is written, the row needs a person, and the cron never sends it", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    w.ghl.state.failPuts = 1;
    const due = await w.firstDue("awaiting_payment");
    await w.land("dep-moved", due, await w.reference("awaiting_payment"));
    assert.equal((await w.queued("dep-moved"))?.attempts, 1);
    w.ghl.state.paid = "1500.00"; // another payment was added to GHL's total meanwhile (not by this row)
    for (let run = 0; run < 4; run++) { w.clock.now += 8 * GHL_RETRY_BASE_MS; await quietly(() => runAirwallexJobs(w.flow)); }
    assert.equal(w.ghl.state.puts.length, 0, "no write"); assert.equal(w.ghl.state.paid, "1500.00");
    const row = await w.database.prepare("SELECT needs_manual_at, failed_at, attempts FROM ghl_payment_writes WHERE deposit_id = 'dep-moved'").first<{ needs_manual_at: string | null; failed_at: string | null; attempts: number }>();
    assert.ok(row?.needs_manual_at); assert.equal(row?.failed_at, null); assert.equal(row?.attempts, 2, "stopped at the first read that saw the change");
    const target = `€${(1000 + due / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
    assert.ok(String((await w.events("awaiting_payment", "ghl_payment_needs_manual"))[0]?.summary).includes(`GHL's total changed since the failed update (was €1,000.00, expected ${target}, now €1,500.00). Set it by hand.`));
  } finally { await w.proxy.dispose(); }
});

test("cron retry after GHL applied the PUT but answered with an error: GHL holds the target, so the row is done with no second write", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    w.ghl.state.applyThenFail = 1;
    const due = await w.firstDue("awaiting_payment"), target = (1000 + due / 100).toFixed(2);
    await w.land("dep-applied", due, await w.reference("awaiting_payment"));
    assert.equal(w.ghl.state.paid, target); assert.equal((await w.queued("dep-applied"))?.done_at, null);
    w.clock.now += GHL_RETRY_BASE_MS; await quietly(() => runAirwallexJobs(w.flow));
    assert.ok((await w.queued("dep-applied"))?.done_at);
    assert.equal(w.ghl.state.puts.length, 0, "no second PUT"); assert.equal(w.ghl.state.paid, target);
    assert.equal((await w.events("awaiting_payment", "ghl_payment_already_applied")).length, 1);
  } finally { await w.proxy.dispose(); }
});

/** A database where the cron's run takes the row between Retry's reset and Retry's own try (just before Retry's lease), once. */
function racingCron(w: Awaited<ReturnType<typeof world>>) {
  let raced = false;
  const database = new Proxy(w.database, { get(target, key) {
    if (key === "prepare") return (sql: string) => {
      const statement = target.prepare(sql);
      if (raced || !sql.startsWith("UPDATE ghl_payment_writes SET claimed_until = ? WHERE deposit_id = ?")) return statement;
      raced = true;
      return { bind: (...values: unknown[]) => { const bound = statement.bind(...values); return { run: async () => { await quietly(() => runGhlPaymentWrites(w.flow)); return bound.run(); } }; } };
    };
    const value = Reflect.get(target, key); return typeof value === "function" ? value.bind(target) : value;
  } }) as D1Database;
  return { database, raced: () => raced };
}

test("the cron wins the race with Retry: the answer is the real outcome (GHL was already updated), not a failure, and no failed retry is logged", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    w.ghl.state.failPuts = 99;
    const due = await w.firstDue("awaiting_payment");
    await w.land("dep-race", due, await w.reference("awaiting_payment"));
    await failForGood(w, "dep-race");
    w.ghl.state.failPuts = 0;
    const { database, raced } = racingCron(w);
    const response = await quietly(async () => runPlanAction({ ...w.flow, database }, "lore", (await loadPlan(w.database, sub("awaiting_payment")))!, { action: "retry_ghl_write", depositId: "dep-race" }));
    assert.ok(raced(), "the cron ran first");
    assert.equal(response.status, 200);
    const body = await response.json() as { ghlMessage: string; ghlFailed: boolean };
    assert.equal(body.ghlMessage, "GHL was already updated."); assert.equal(body.ghlFailed, false);
    assert.equal(w.ghl.state.puts.length, 1, "written once, by the cron");
    assert.ok((await w.queued("dep-race"))?.done_at);
    assert.deepEqual(await w.events("awaiting_payment", "ghl_payment_retry_failed"), []);
  } finally { await w.proxy.dispose(); }
});

/* ---------- An unapproved Custom plan takes no first Airwallex deposit (QA re-check of ffd7cd3a) ---------- */

test("a Custom plan not approved (or approved but not activated) does not take its first Airwallex deposit: held as unmatched, one approver email, no payment, no GHL write", async () => {
  const w = await world(["awaiting_payment_split"]);
  try {
    const id = sub("awaiting_payment_split");
    await w.database.prepare("UPDATE payment_plans SET split_custom = 1, split_approved_at = NULL, split_approved_by = NULL, activated_at = NULL WHERE submission_id = ?").bind(id).run();
    const due = await w.firstDue("awaiting_payment_split"), reference = await w.reference("awaiting_payment_split");
    assert.equal(await w.land("dep-unapproved", due, reference), "task");
    assert.equal((await w.database.prepare("SELECT kind FROM payment_tasks WHERE deposit_id = 'dep-unapproved'").first<{ kind: string }>())?.kind, "unmatched");
    assert.deepEqual(w.sent.map(mail => [mail.to, mail.subject]), [["jaden@example.test", UNMATCHED_DEPOSIT_SUBJECT]], "one email, to the funds approver");
    assert.equal((await w.database.prepare("SELECT COUNT(*) AS n FROM plan_payments WHERE submission_id = ?").bind(id).first<{ n: number }>())?.n, 0, "no payment recorded");
    assert.equal(await w.queued("dep-unapproved"), null); assert.deepEqual(w.ghl.state.calls, [], "GHL is not touched");
    // Approved but not activated yet: still held.
    await w.database.prepare("UPDATE payment_plans SET split_approved_at = ?, split_approved_by = 'jaden' WHERE submission_id = ?").bind(new Date(NOW).toISOString(), id).run();
    assert.equal(await w.land("dep-not-active", due, reference), "task");
    assert.equal(w.sent.length, 2); assert.equal(await w.queued("dep-not-active"), null);
    // The recording step has the same guard (a caller that skips the match, such as a deposit matched before the plan changed back to needing approval).
    await w.database.prepare("UPDATE payment_plans SET split_approved_at = NULL WHERE submission_id = ?").bind(id).run();
    {
      w.airwallex.add("dep-direct", due, reference);
      await w.database.prepare("INSERT INTO airwallex_deposits(deposit_id, event_id, state, received_at, updated_at, amount_minor, currency, reference_text, settled_at, submission_id, seq) VALUES ('dep-direct','evt-dep-direct','received',?,?,?,'EUR',?,?,?,1)")
        .bind(new Date(NOW).toISOString(), new Date(NOW).toISOString(), due, reference, "2026-11-17T10:00:00Z", id).run();
      const row = (await w.database.prepare("SELECT * FROM airwallex_deposits WHERE deposit_id = 'dep-direct'").first<DepositRow>())!;
      const outcome = await quietly(async () => record(w.flow, row, (await loadPlan(w.database, id))!, 1, NOW, { eurMinor: due, conversion: null, by: AIRWALLEX_ACTOR, from: ["received"] }));
      assert.equal(outcome, "task");
      assert.equal((await w.database.prepare("SELECT kind FROM payment_tasks WHERE deposit_id = 'dep-direct'").first<{ kind: string }>())?.kind, "unmatched");
    }
    assert.equal((await w.database.prepare("SELECT COUNT(*) AS n FROM plan_payments WHERE submission_id = ?").bind(id).first<{ n: number }>())?.n, 0);
    assert.deepEqual(w.ghl.state.calls, []);
  } finally { await w.proxy.dispose(); }
});

test("the cron wins the race with Retry and its try fails: Retry shows that failure (not \"updating right now\") and logs it", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    w.ghl.state.failPuts = 99;
    await w.land("dep-race-fail", await w.firstDue("awaiting_payment"), await w.reference("awaiting_payment"));
    await failForGood(w, "dep-race-fail");
    w.ghl.state.failPuts = 1; // the cron's try fails
    const { database, raced } = racingCron(w);
    const response = await quietly(async () => runPlanAction({ ...w.flow, database }, "lore", (await loadPlan(w.database, sub("awaiting_payment")))!, { action: "retry_ghl_write", depositId: "dep-race-fail" }));
    assert.ok(raced());
    const body = await response.json() as { ghlMessage: string; ghlFailed: boolean };
    assert.equal(body.ghlFailed, true);
    assert.match(body.ghlMessage, /^GHL may or may not have been updated \(ghl_400\): .* It is tried again automatically in 15 minutes/);
    assert.equal((await w.events("awaiting_payment", "ghl_payment_retry_failed")).length, 1);
  } finally { await w.proxy.dispose(); }
});

/* ---------- One player's GHL updates in order; a target match must be this payment (QA of b4f0dbee) ---------- */

test("QA's two equal instalments: a failed first write holds the second (no false done), and both go out in order once Retry sends the first, ending at the full total", async () => {
  const w = await world(["awaiting_payment_split"]);
  try {
    const state = "awaiting_payment_split", id = sub(state);
    await w.database.prepare("UPDATE payment_plans SET split_first_minor = bt_price_minor / 2, split_second_minor = bt_price_minor - bt_price_minor / 2 WHERE submission_id = ?").bind(id).run();
    const plan = (await loadPlan(w.database, id))!, instalment = plan.split_first_minor!;
    assert.equal(plan.split_second_minor, instalment, "two equal instalments");
    w.ghl.state.failPuts = 99;
    assert.equal(await w.land("dep-i1", instalment, await w.reference(state)), "recorded");
    await failForGood(w, "dep-i1");
    w.ghl.state.failPuts = 0;
    // The second instalment comes in (a week before it is due) while the first write has failed for good.
    const secondDue = paymentFacts((await loadPlan(w.database, id))!, 1, instalment, "2026-11-17").nextDueOn!;
    w.clock.now = Math.max(w.clock.now, Date.parse(`${secondDue}T12:00:00Z`) - 86_400_000);
    assert.equal(await w.land("dep-i2", instalment, await w.reference(state)), "recorded");
    for (let run = 0; run < 3; run++) { w.clock.now += GHL_RETRY_BASE_MS; await quietly(() => runAirwallexJobs(w.flow)); }
    assert.equal(w.ghl.state.puts.length, 0, "the second is held: it never writes past the failed first");
    assert.equal(w.ghl.state.paid, 1000);
    assert.equal((await w.queued("dep-i2"))?.attempts, 0);
    const listed = await failedGhlWrites(w.database, id);
    assert.deepEqual(listed.map(item => [item.depositId, item.state]), [["dep-i1", "failed"], ["dep-i2", "waiting"]]);
    assert.match(listed[1]!.message, /^Waiting for the earlier GHL update/);
    // Retry the first: GHL still holds its base, so it adds once; the held second goes out after it, in order.
    const answer = await retry(w, "dep-i1", state);
    assert.equal(answer.body.ghlFailed, false);
    assert.equal(answer.body.ghlMessage, "GHL updated. 1 later GHL update that was waiting for it was sent too.");
    assert.deepEqual(w.ghl.state.puts.map(put => byId(put.customFields)["f-note"]), ["Instalment 1 of 2", "Instalment 2 of 2"]);
    assert.equal(w.ghl.state.paid, (1000 + (2 * instalment) / 100).toFixed(2), "the full total: base + both instalments");
    assert.ok((await w.queued("dep-i1"))?.done_at); assert.ok((await w.queued("dep-i2"))?.done_at);
    assert.deepEqual(await failedGhlWrites(w.database, id), []);
  } finally { await w.proxy.dispose(); }
});

test("a target match whose last payment is another one (another payment note) is not marked done: nothing is written and the row needs a person", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    w.ghl.state.failPuts = 99;
    const due = await w.firstDue("awaiting_payment"), target = (1000 + due / 100).toFixed(2);
    await w.land("dep-other", due, await w.reference("awaiting_payment"));
    await failForGood(w, "dep-other");
    w.ghl.state.failPuts = 0;
    // GHL reached this write's target through another payment of the same amount (not this one).
    w.ghl.state.paid = target; w.ghl.state.values = { "f-note": "Instalment 2 of 2", "f-amount": (due / 100).toFixed(2), "f-date": "2026-12-01" };
    const answer = await retry(w, "dep-other");
    assert.equal(answer.body.ghlFailed, true);
    const euros = (minor: number) => `€${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
    assert.equal(answer.body.ghlMessage, `GHL's total changed since the failed update (was €1,000.00, expected ${euros(100_000 + due)}, now ${euros(100_000 + due)}). Set it by hand. GHL's last payment is another one (FXP Payment Note "Instalment 2 of 2"), so this payment may be missing from the total.`);
    assert.equal(w.ghl.state.puts.length, 0, "nothing written"); assert.equal(w.ghl.state.paid, target);
    const row = await w.database.prepare("SELECT needs_manual_at, done_at, last_error FROM ghl_payment_writes WHERE deposit_id = 'dep-other'").first<{ needs_manual_at: string | null; done_at: string | null; last_error: string }>();
    assert.ok(row?.needs_manual_at); assert.equal(row?.done_at, null); assert.equal(row?.last_error, "other_payment");
    assert.deepEqual(await w.events("awaiting_payment", "ghl_payment_already_applied"), []);
  } finally { await w.proxy.dispose(); }
});

test("Mark resolved by hand has a confirm step: the page asks with what it does, and the action is refused without the confirmation", async () => {
  assert.equal(RESOLVE_GHL_CONFIRM.title, "GHL was set by hand; this closes the update for good.");
  assert.match(RESOLVE_GHL_CONFIRM.body, /^The portal will not send this payment to GHL again, and Retry is no longer offered\./);
  const page = readFileSync(new URL("../src/components/payment-plan-review.tsx", import.meta.url), "utf8");
  assert.match(page, /if \(await askConfirm\(\{ \.\.\.RESOLVE_GHL_CONFIRM, confirmLabel: "Mark resolved by hand" \}\)\) void act\(\{ action: "resolve_ghl_write", depositId: item\.depositId, confirmed: true \}/, "the button asks first");
  const w = await world(["awaiting_payment"]);
  try {
    w.ghl.state.failPuts = 99;
    await w.land("dep-confirm", await w.firstDue("awaiting_payment"), await w.reference("awaiting_payment"));
    await failForGood(w, "dep-confirm");
    const plan = async () => (await loadPlan(w.database, sub("awaiting_payment")))!;
    const unconfirmed = await quietly(async () => runPlanAction(w.flow, "lore", await plan(), { action: "resolve_ghl_write", depositId: "dep-confirm" } as never));
    assert.equal(unconfirmed.status, 400);
    assert.equal((await w.database.prepare("SELECT resolved_at FROM ghl_payment_writes WHERE deposit_id = 'dep-confirm'").first<{ resolved_at: string | null }>())?.resolved_at, null);
    assert.equal((await quietly(async () => runPlanAction(w.flow, "lore", await plan(), { action: "resolve_ghl_write", depositId: "dep-confirm", confirmed: true }))).status, 200);
  } finally { await w.proxy.dispose(); }
});

/* ---------- One GHL contact across plans; the cron skips held writes (QA of 9f719209) ---------- */

test("QA's two plans on one GHL contact (siblings under a parent's lead): plan B's write is held behind plan A's failed one, then both go out in order to the full total", async () => {
  const w = await world(["awaiting_payment", "awaiting_payment_split"]);
  try {
    const a = "awaiting_payment" as const, b = "awaiting_payment_split" as const;
    const dueA = await w.firstDue(a), dueB = await w.firstDue(b);
    w.ghl.state.failPuts = 99;
    await w.land("dep-plan-a", dueA, await w.reference(a));
    await failForGood(w, "dep-plan-a");
    w.ghl.state.failPuts = 0;
    assert.equal(await w.land("dep-plan-b", dueB, await w.reference(b)), "recorded");
    for (let run = 0; run < 3; run++) { w.clock.now += GHL_RETRY_BASE_MS; await quietly(() => runAirwallexJobs(w.flow)); }
    assert.equal(w.ghl.state.puts.length, 0, "plan B never writes past plan A's failed write to the same contact");
    assert.equal((await w.queued("dep-plan-b"))?.attempts, 0);
    const waiting = await failedGhlWrites(w.database, sub(b));
    assert.deepEqual(waiting.map(item => item.state), ["waiting"], "plan B's page shows it waiting");
    assert.match(waiting[0]!.message, /on another plan with the same GHL contact/);
    // Retry on plan A: GHL still holds the base, so A adds once, then B goes out after it.
    const answer = await retry(w, "dep-plan-a", a);
    assert.equal(answer.body.ghlMessage, "GHL updated. 1 later GHL update that was waiting for it was sent too.");
    assert.equal(w.ghl.state.puts.length, 2);
    assert.equal(w.ghl.state.paid, (1000 + (dueA + dueB) / 100).toFixed(2), "the base plus both payments");
    assert.ok((await w.queued("dep-plan-a"))?.done_at); assert.ok((await w.queued("dep-plan-b"))?.done_at);
  } finally { await w.proxy.dispose(); }
});

test("the cron leaves held writes out before its limit: with 60 writes held behind a failed one, a newer write for another contact is still sent", async () => {
  const w = await world(["awaiting_payment", "awaiting_payment_split"]);
  try {
    const a = sub("awaiting_payment"), b = sub("awaiting_payment_split"), facts = JSON.stringify({ seq: 1, of: 1, amountMinor: 10_000, paidOn: "2026-11-17", method: "bank_transfer", nextDueOn: null });
    await w.database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = 'ghl-contact-other' WHERE id = ?").bind(b).run();
    const at = (minute: number) => new Date(NOW - 120 * 60_000 + minute * 60_000).toISOString();
    await w.database.prepare("INSERT INTO ghl_payment_writes(deposit_id, submission_id, payload_json, attempts, next_at, created_at, failed_at) VALUES ('dep-old-failed',?,?,5,?,?,?)").bind(a, facts, at(0), at(0), at(1)).run();
    await w.database.batch(Array.from({ length: 60 }, (_, index) => w.database.prepare("INSERT INTO ghl_payment_writes(deposit_id, submission_id, payload_json, attempts, next_at, created_at) VALUES (?,?,?,0,?,?)")
      .bind(`dep-held-${String(index).padStart(2, "0")}`, a, facts, at(1 + index), at(1 + index))));
    await w.database.prepare("INSERT INTO ghl_payment_writes(deposit_id, submission_id, payload_json, attempts, next_at, created_at) VALUES ('dep-free',?,?,0,?,?)").bind(b, facts, at(90), at(90)).run();
    await quietly(() => runGhlPaymentWrites(w.flow));
    assert.ok(w.ghl.state.calls.includes("GET /contacts/ghl-contact-other"), "the sendable write was tried");
    assert.equal((await w.queued("dep-free"))?.attempts, 1);
    assert.equal((await w.database.prepare("SELECT SUM(attempts) AS n FROM ghl_payment_writes WHERE deposit_id LIKE 'dep-held-%'").first<{ n: number }>())?.n, 0, "the held writes stay untouched");
    assert.ok(!w.ghl.state.calls.includes(`GET /contacts/${CONTACT}`), "nothing sent to the held contact");
  } finally { await w.proxy.dispose(); }
});
