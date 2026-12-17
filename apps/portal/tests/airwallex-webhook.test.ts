import assert from "node:assert/strict";
import test from "node:test";
import { airwallexApi, minorOf } from "../src/server/airwallex";
import { AIRWALLEX_ACTOR, CONVERT_WAIT_MS, airwallexWebhook, fxpReferences, holdOf, processDeposit, runAirwallexJobs, signatureOf } from "../src/server/airwallex-deposits";
import { loadPlan } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { listPaymentTasks, openTaskCount, paymentTaskAction } from "../src/server/payment-tasks";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";

/*
 * Issue #344, PR B (PRD "Airwallex payment automation and the €15 tolerance", section 8 and "How we know it worked" 1 and 5): the Airwallex webhook against a local D1 and R2,
 * a recording mailer, a fixed clock and a local Airwallex stub behind the real client (its fetch). No network, no real mail, no real Airwallex.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), SECRET = "whsec_test_only", STUB = "https://airwallex.stub";
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
const sub = seedSubmissionId;
const LORE = { id: "lore", role: "admin", status: "active", mustChangePassword: false };

/** The Airwallex stub: login, deposits, conversions (create, read, list by request_id). It refuses a second create with the same request_id, as an idempotency check would. */
function airwallexStub() {
  const deposits = new Map<string, Record<string, unknown>>(), conversions = new Map<string, Record<string, unknown>>();
  const state = { creates: 0, createStatus: 201, settleAtOnce: true, buyMinor: null as number | null, rate: 0.917, calls: [] as string[] };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url), method = init?.method ?? "GET";
    state.calls.push(`${method} ${url.pathname}${url.search}`);
    if (url.pathname === "/api/v1/authentication/login") return reply({ token: "stub-token", expires_at: "2026-11-18T02:30:00Z" }, 201);
    if (new Headers(init?.headers).get("authorization") !== "Bearer stub-token") return reply({ code: "unauthorized" }, 401);
    const deposit = /^\/api\/v1\/deposits\/([^/]+)$/.exec(url.pathname);
    if (deposit && method === "GET") { const row = deposits.get(decodeURIComponent(deposit[1]!)); return row ? reply(row) : reply({ code: "not_found" }, 404); }
    if (url.pathname === "/api/v1/fx/conversions/create" && method === "POST") {
      const body = JSON.parse(String(init?.body)) as { request_id: string; sell_currency: string; buy_currency: string; sell_amount: string };
      if (state.createStatus >= 400) return reply({ code: "failed" }, state.createStatus);
      if ([...conversions.values()].some(row => row.request_id === body.request_id)) return reply({ code: "duplicate_request_id" }, 400);
      state.creates++;
      const sellMinor = minorOf(body.sell_amount)!, buyMinor = state.buyMinor ?? Math.floor(sellMinor * state.rate), id = `conv-${state.creates}`;
      const row = { conversion_id: id, request_id: body.request_id, status: state.settleAtOnce ? "SETTLED" : "SCHEDULED", sell_currency: body.sell_currency, buy_currency: body.buy_currency,
        sell_amount: Number(body.sell_amount), buy_amount: buyMinor / 100, client_rate: state.rate };
      conversions.set(id, row);
      return reply(row, 201);
    }
    if (url.pathname === "/api/v1/fx/conversions" && method === "GET") return reply({ has_more: false, items: [...conversions.values()].filter(row => row.request_id === url.searchParams.get("request_id")) });
    const conversion = /^\/api\/v1\/fx\/conversions\/([^/]+)$/.exec(url.pathname);
    if (conversion && method === "GET") { const row = conversions.get(decodeURIComponent(conversion[1]!)); return row ? reply(row) : reply({ code: "not_found" }, 404); }
    return reply({ code: "unknown" }, 404);
  };
  return {
    state, deposits, conversions, api: airwallexApi({ clientId: "stub-client", apiKey: "stub-key", baseUrl: STUB, fetch: fetcher }),
    deposit: (id: string, amount: number, currency: string, reference: string, status = "SETTLED") => deposits.set(id, { id, amount, currency, reference, status, payer: { name: "Pat Payer" }, settled_at: "2026-11-17T10:00:00Z", global_account_id: "ga-1" }),
    settle: (id: string) => { const row = conversions.get(id)!; row.status = "SETTLED"; },
  };
}

async function world(states: readonly SeedState[], options: { autoConvert?: boolean; defer?: boolean } = {}) {
  const opened = await openPortalDb(), { database, files } = opened, sent: Mail[] = [], stub = airwallexStub(), clock = { now: NOW }, deferred: Promise<unknown>[] = [];
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer,is_funds_approver) VALUES ('jaden','Jaden','jaden@example.test','admin','active',1,1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
  ]);
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  if (options.autoConvert) await database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES ('airwallex_auto_convert', 'on', '2026-11-01T00:00:00Z', 'jaden')").run();
  for (const state of states) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-25" }));
  const flow: FlowDeps = { database, files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock.now, airwallex: stub.api,
    ...(options.defer ? { defer: (work: Promise<unknown>) => { deferred.push(work); } } : {}) };
  let events = 0;
  /** Sends one signed event (a fresh event id unless given), as Airwallex would. `sign` overrides the signature, `at` the timestamp, `secret` the portal's secret. */
  /** The object goes flat under `data`, as Airwallex sends it (sandbox, 1 Dec 2026); `wrapped` sends it as `data.object` instead. */
  const deliver = async (name: string, object: Record<string, unknown>, extra: { id?: string; at?: number; sign?: string; secret?: string | null; timestamp?: string; wrapped?: boolean } = {}) => {
    const raw = JSON.stringify({ id: extra.id ?? `evt-${++events}`, name, account_id: "acct-1", data: extra.wrapped ? { object } : object, created_at: "2026-11-18T02:00:00+0000", version: "2026-08-21" });
    const timestamp = extra.timestamp ?? String(extra.at ?? clock.now), signature = extra.sign ?? await signatureOf(SECRET, timestamp, raw);
    const request = new Request(`${ORIGIN}/api/webhooks/airwallex`, { method: "POST", headers: { "content-type": "application/json", "x-timestamp": timestamp, "x-signature": signature }, body: raw });
    const response = await quietly(() => airwallexWebhook(request, flow, extra.secret === null ? undefined : extra.secret ?? SECRET));
    return { status: response.status, body: await response.json() as Record<string, unknown> };
  };
  const deposit = (id: string) => database.prepare("SELECT * FROM airwallex_deposits WHERE deposit_id = ?").bind(id).first<Record<string, string | number | null>>();
  const payments = (id: string) => database.prepare("SELECT * FROM plan_payments WHERE deposit_id = ?").bind(id).all<Record<string, string | number | null>>().then(result => result.results);
  const tasks = () => database.prepare("SELECT * FROM payment_tasks ORDER BY created_at, rowid").all<{ id: string; kind: string; submission_id: string | null; seq: number | null; deposit_id: string | null; status: string; outcome: string | null; eur_minor: number | null; currency: string | null; amount_minor: number | null }>().then(result => result.results);
  const status = async (state: SeedState) => (await database.prepare("SELECT status FROM onboarding_submissions WHERE id = ?").bind(sub(state)).first<{ status: string }>())?.status;
  const planEvents = async (state: SeedState, kind: string) => (await database.prepare("SELECT detail_json, actor_user_id FROM plan_events WHERE submission_id = ? AND kind = ? ORDER BY at, rowid").bind(sub(state), kind)
    .all<{ detail_json: string; actor_user_id: string | null }>()).results.map(row => ({ ...JSON.parse(row.detail_json) as Record<string, unknown>, actor: row.actor_user_id }));
  const plan = async (state: SeedState) => (await database.prepare("SELECT * FROM payment_plans WHERE submission_id = ?").bind(sub(state)).first<Record<string, string | number | null>>())!;
  /** The first payment's amount due (a full plan's bank transfer price, a split's first part). */
  const firstDue = async (state: SeedState) => { const row = await plan(state); return Number(row.payment_option === "split" ? row.split_first_minor : row.bt_price_minor); };
  const reference = async (state: SeedState) => String((await plan(state)).reference);
  const task = async (id: string, body: unknown) => {
    const response = await quietly(() => paymentTaskAction(new Request(`${ORIGIN}/api/payment-tasks/${id}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) }), flow, LORE, id));
    return { status: response.status, body: await response.json() as Record<string, unknown> };
  };
  return { ...opened, sent, stub, clock, flow, deliver, deposit, payments, tasks, status, planEvents, plan, firstDue, reference, task, deferred };
}
type World = Awaited<ReturnType<typeof world>>;
const major = (minor: number) => minor / 100;
const youreIn = (w: World) => w.sent.filter(mail => /you're in/i.test(mail.subject));

/* ---------- The webhook: signature, timestamp, once only ---------- */

test("a bad signature, a stale timestamp, a missing signature or no secret is refused, and nothing is stored", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    w.stub.deposit("dep-bad", 100, "EUR", "FXP-QAWAIT");
    assert.equal((await w.deliver("deposit.settled", { id: "dep-bad" }, { sign: "0".repeat(64) })).status, 401, "bad signature");
    assert.equal((await w.deliver("deposit.settled", { id: "dep-bad" }, { sign: await signatureOf("another-secret", String(NOW), "{}") })).status, 401, "signed with another secret");
    assert.equal((await w.deliver("deposit.settled", { id: "dep-bad" }, { at: NOW - 6 * 60_000 })).status, 401, "stale: 6 minutes old");
    assert.equal((await w.deliver("deposit.settled", { id: "dep-bad" }, { at: NOW + 6 * 60_000 })).status, 401, "6 minutes in the future");
    assert.equal((await w.deliver("deposit.settled", { id: "dep-bad" }, { timestamp: "yesterday" })).status, 401, "not a timestamp");
    assert.equal((await w.deliver("deposit.settled", { id: "dep-bad" }, { sign: "" })).status, 401, "no signature");
    assert.equal((await w.deliver("deposit.settled", { id: "dep-bad" }, { secret: null })).status, 503, "no secret: refused, Airwallex retries");
    assert.equal((await w.database.prepare("SELECT COUNT(*) AS n FROM airwallex_events").first<{ n: number }>())?.n, 0);
    assert.equal(await w.deposit("dep-bad"), null);
    assert.equal(w.stub.state.calls.length, 0, "Airwallex is never called for a refused event");
    // A timestamp 4 minutes old is still inside the window.
    assert.equal((await w.deliver("deposit.settled", { id: "dep-bad" }, { at: NOW - 4 * 60_000 })).status, 200);
  } finally { await w.proxy.dispose(); }
});

test("a signed EUR deposit for a test player is matched (case and spaces ignored), recorded with no proof and accepted within the tolerance: Funds received, You're in, FX variance, one evidence line", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    const due = await w.firstDue("awaiting_payment"), code = (await w.reference("awaiting_payment")).slice(4).toLowerCase();
    w.stub.deposit("dep-eur", major(due - 600), "EUR", `Payment fxp - ${code.slice(0, 3)} ${code.slice(3)} thanks`);
    const answer = await w.deliver("deposit.settled", { id: "dep-eur", amount: major(due - 600), currency: "EUR" });
    assert.equal(answer.status, 200); assert.equal(answer.body.ok, true);
    assert.equal(await w.status("awaiting_payment"), "funds_received", "Funds received with no staff click and no proof");
    const [payment] = await w.payments("dep-eur");
    assert.equal(payment?.source, "airwallex"); assert.equal(payment?.amount_minor, due - 600); assert.equal(payment?.recorded_by, AIRWALLEX_ACTOR);
    assert.equal((await w.planEvents("awaiting_payment", "fx_variance"))[0]?.variance, "-€6.00");
    const [line] = await w.planEvents("awaiting_payment", "airwallex_payment");
    assert.match(String(line?.summary), /^EUR [\d,]+\.\d\d received, accepted within tolerance \(-€6\.00\)\.$/);
    assert.equal(youreIn(w).length, 1, "the You're in email (and the welcome) go out as after a staff click");
    const row = await w.deposit("dep-eur");
    assert.equal(row?.state, "recorded"); assert.equal(row?.submission_id, sub("awaiting_payment")); assert.equal(row?.payer_name, "Pat Payer");
    assert.deepEqual(await w.tasks(), []);
    assert.equal(w.stub.state.creates, 0, "EUR is never converted");
  } finally { await w.proxy.dispose(); }
});

test("a duplicate delivery and a second event for the same deposit are handled once (200, nothing done again)", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    const due = await w.firstDue("awaiting_payment");
    w.stub.deposit("dep-dup", major(due), "EUR", await w.reference("awaiting_payment"));
    assert.equal((await w.deliver("deposit.settled", { id: "dep-dup" }, { id: "evt-same" })).status, 200);
    const again = await w.deliver("deposit.settled", { id: "dep-dup" }, { id: "evt-same" });
    assert.equal(again.status, 200); assert.equal(again.body.duplicate, true);
    assert.equal((await w.deliver("deposit.settled", { id: "dep-dup" }, { id: "evt-other" })).status, 200, "a new event for the same deposit");
    assert.equal((await w.payments("dep-dup")).length, 1);
    assert.equal((await w.planEvents("awaiting_payment", "airwallex_payment")).length, 1);
    assert.equal((await w.planEvents("awaiting_payment", "funds_received")).length, 1);
    assert.equal(youreIn(w).length, 1);
    assert.equal((await w.database.prepare("SELECT COUNT(*) AS n FROM airwallex_events").first<{ n: number }>())?.n, 2);
  } finally { await w.proxy.dispose(); }
});

test("concurrent deliveries of the same deposit (same and different event ids) record it once and convert it at most once", async () => {
  const w = await world(["awaiting_payment"], { autoConvert: true });
  try {
    const due = await w.firstDue("awaiting_payment");
    w.stub.state.buyMinor = due;
    w.stub.deposit("dep-race", 2720, "USD", await w.reference("awaiting_payment"));
    const answers = await Promise.all([
      w.deliver("deposit.settled", { id: "dep-race" }, { id: "evt-r1" }), w.deliver("deposit.settled", { id: "dep-race" }, { id: "evt-r1" }),
      w.deliver("deposit.settled", { id: "dep-race" }, { id: "evt-r2" }), w.deliver("deposit.settled", { id: "dep-race" }, { id: "evt-r3" }), w.deliver("deposit.settled", { id: "dep-race" }, { id: "evt-r4" }),
    ]);
    assert.deepEqual(answers.map(answer => answer.status), [200, 200, 200, 200, 200]);
    await quietly(() => runAirwallexJobs(w.flow));
    assert.equal(w.stub.state.creates, 1, "converted once");
    assert.equal((await w.payments("dep-race")).length, 1, "recorded once");
    assert.equal((await w.planEvents("awaiting_payment", "funds_received")).length, 1);
    assert.equal((await w.planEvents("awaiting_payment", "airwallex_payment")).length, 1);
    assert.equal(await w.status("awaiting_payment"), "funds_received");
  } finally { await w.proxy.dispose(); }
});

test("the answer is 200 at once and the work runs after it (waitUntil); an unhandled event is stored and ignored with 200", async () => {
  const w = await world(["awaiting_payment"], { defer: true });
  try {
    w.stub.deposit("dep-later", major(await w.firstDue("awaiting_payment")), "EUR", await w.reference("awaiting_payment"));
    assert.equal((await w.deliver("deposit.settled", { id: "dep-later" })).status, 200);
    assert.equal(w.deferred.length, 1, "the deposit is handled after the answer");
    // The work deferred after the answer may defer more (the welcome after Funds received): all of it finishes before the checks.
    await quietly(async () => { while (w.deferred.length) await Promise.all(w.deferred.splice(0)); });
    assert.equal((await w.deposit("dep-later"))?.state, "recorded");
    const other = await w.deliver("payout.completed", { id: "po-1" });
    assert.equal(other.status, 200); assert.equal(other.body.ignored, true);
    assert.equal((await w.database.prepare("SELECT state FROM airwallex_events WHERE name = 'payout.completed'").first<{ state: string }>())?.state, "ignored");
  } finally { await w.proxy.dispose(); }
});

/* ---------- Conversion ---------- */

test("auto convert on: a USD deposit is converted in full to EUR with request_id = the deposit id, then accepted; the evidence line has the conversion id", async () => {
  const w = await world(["awaiting_payment"], { autoConvert: true });
  try {
    const due = await w.firstDue("awaiting_payment");
    w.stub.state.buyMinor = due - 600;
    w.stub.deposit("dep-usd", 2720, "USD", await w.reference("awaiting_payment"));
    assert.equal((await w.deliver("deposit.settled", { id: "dep-usd" })).status, 200);
    const create = w.stub.state.calls.filter(call => call.startsWith("POST /api/v1/fx/conversions/create"));
    assert.equal(create.length, 1);
    const conversion = [...w.stub.conversions.values()][0]!;
    assert.equal(conversion.request_id, "dep-usd"); assert.equal(conversion.sell_currency, "USD"); assert.equal(conversion.buy_currency, "EUR"); assert.equal(conversion.sell_amount, 2720);
    assert.equal(await w.status("awaiting_payment"), "funds_received");
    const [payment] = await w.payments("dep-usd");
    assert.equal(payment?.currency, "USD"); assert.equal(payment?.received_minor, 272000); assert.equal(payment?.amount_minor, due - 600);
    const [line] = await w.planEvents("awaiting_payment", "airwallex_payment");
    assert.match(String(line?.summary), /^USD 2,720\.00 received, converted to €[\d,]+\.\d\d, accepted within tolerance \(-€6\.00\)\. Conversion conv-1\.$/);
    assert.equal(line?.conversionId, "conv-1");
    const row = await w.deposit("dep-usd");
    assert.equal(row?.conversion_id, "conv-1"); assert.equal(row?.eur_minor, due - 600); assert.ok(row?.rate);
  } finally { await w.proxy.dispose(); }
});

test("the real Airwallex deposit.settled (sandbox, 1 Dec 2026: the deposit flat under data, a fee, epoch-ms times) is processed, not ignored; a payload wrapped in data.object still works", async () => {
  const w = await world(["awaiting_payment"], { autoConvert: true });
  try {
    const due = await w.firstDue("awaiting_payment"), reference = await w.reference("awaiting_payment"), id = "f16027ab-d82c-46b3-a009-e571e50c4242";
    w.stub.state.buyMinor = due;
    w.stub.deposit(id, 1760, "USD", reference);
    // The data object exactly as the sandbox sent it (staging QA on issue #344), only the reference is this test player's.
    const answer = await w.deliver("deposit.settled", { amount: 1760, created_at: 1796128973487, currency: "USD", fee: { amount: 5.28, currency: "USD" }, global_account_id: "37204df7-b323-4044-995a-a84d7efdc6a7",
      id, payer: { name: "Christian Player 10" }, provider_transaction_id: "b525026f-b802-4b04-9274-29e33042d498", reference, settled_at: 1796128974345, status: "SETTLED", type: "BANK_TRANSFER" }, { id: `${id}_deposit.settled` });
    assert.equal(answer.status, 200); assert.equal(answer.body.ignored, undefined, "a deposit.settled with its id under data is handled");
    const event = await w.database.prepare("SELECT object_id, state FROM airwallex_events WHERE event_id = ?").bind(`${id}_deposit.settled`).first<{ object_id: string | null; state: string }>();
    assert.equal(event?.object_id, id); assert.notEqual(event?.state, "ignored");
    assert.equal((await w.deposit(id))?.state, "recorded");
    assert.equal(await w.status("awaiting_payment"), "funds_received");
    assert.equal((await w.payments(id))[0]?.received_minor, 176000, "the deposit amount (1,760.00), not net of the fee");

    const v = await world(["awaiting_payment"]);
    try {
      const vDue = await v.firstDue("awaiting_payment");
      v.stub.deposit("dep-wrapped", major(vDue), "EUR", await v.reference("awaiting_payment"));
      assert.equal((await v.deliver("deposit.settled", { id: "dep-wrapped" }, { wrapped: true })).status, 200);
      assert.equal((await v.deposit("dep-wrapped"))?.state, "recorded");
      assert.equal(await v.status("awaiting_payment"), "funds_received");
    } finally { await v.proxy.dispose(); }
  } finally { await w.proxy.dispose(); }
});

test("a conversion that settles later: recorded on conversion.settled (or by the cron), not before", async () => {
  const w = await world(["awaiting_payment", "proof_uploaded"], { autoConvert: true });
  try {
    w.stub.state.settleAtOnce = false; w.stub.state.buyMinor = await w.firstDue("awaiting_payment");
    w.stub.deposit("dep-wait", 2720, "USD", await w.reference("awaiting_payment"));
    await w.deliver("deposit.settled", { id: "dep-wait" });
    assert.equal((await w.deposit("dep-wait"))?.state, "converting");
    assert.equal((await w.payments("dep-wait")).length, 0, "nothing recorded until the EUR amount is confirmed");
    w.stub.settle("conv-1");
    assert.equal((await w.deliver("conversion.settled", { conversion_id: "conv-1", request_id: "dep-wait", status: "SETTLED" })).status, 200);
    assert.equal((await w.deposit("dep-wait"))?.state, "recorded");
    assert.equal(await w.status("awaiting_payment"), "funds_received");
    // The cron finishes one whose event never came.
    w.stub.deposit("dep-cron", 2720, "USD", await w.reference("proof_uploaded"));
    w.stub.state.buyMinor = await w.firstDue("proof_uploaded");
    await w.deliver("deposit.settled", { id: "dep-cron" });
    assert.equal((await w.deposit("dep-cron"))?.state, "converting");
    w.stub.settle("conv-2");
    w.clock.now += 15 * 60_000;
    assert.equal((await quietly(() => runAirwallexJobs(w.flow))).airwallexDeposits, 1);
    assert.equal((await w.deposit("dep-cron"))?.state, "recorded");
    assert.equal(w.stub.state.creates, 2);
  } finally { await w.proxy.dispose(); }
});

test("a conversion not settled within 24 hours, or one that fails, becomes a convert task; the money is not recorded", async () => {
  const w = await world(["awaiting_payment", "proof_uploaded"], { autoConvert: true });
  try {
    w.stub.state.settleAtOnce = false;
    w.stub.deposit("dep-slow", 2720, "USD", await w.reference("awaiting_payment"));
    await w.deliver("deposit.settled", { id: "dep-slow" });
    w.clock.now += 23 * 3_600_000;
    await quietly(() => runAirwallexJobs(w.flow));
    assert.equal((await w.deposit("dep-slow"))?.state, "converting", "23 hours: still waiting");
    w.clock.now = NOW + CONVERT_WAIT_MS + 60_000;
    await quietly(() => runAirwallexJobs(w.flow));
    assert.equal((await w.deposit("dep-slow"))?.state, "task");
    assert.match(String((await w.deposit("dep-slow"))?.note), /not settled within 24 hours/);
    w.clock.now = NOW;
    w.stub.state.createStatus = 400;
    w.stub.deposit("dep-fail", 1000, "GBP", await w.reference("proof_uploaded"));
    await w.deliver("deposit.settled", { id: "dep-fail" });
    assert.match(String((await w.deposit("dep-fail"))?.note), /conversion failed/);
    const kinds = (await w.tasks()).map(task => `${task.kind}:${task.deposit_id}`).sort();
    assert.deepEqual(kinds, ["convert:dep-fail", "convert:dep-slow"]);
    assert.equal((await w.payments("dep-slow")).length + (await w.payments("dep-fail")).length, 0);
  } finally { await w.proxy.dispose(); }
});

test("auto convert off: a foreign deposit becomes a convert task (no conversion); entering the EUR amount completes the payment and writes the evidence line", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    const due = await w.firstDue("awaiting_payment");
    w.stub.deposit("dep-off", 2720, "USD", await w.reference("awaiting_payment"));
    await w.deliver("deposit.settled", { id: "dep-off" });
    assert.equal(w.stub.state.creates, 0, "never converted with auto convert off");
    const [open] = await w.tasks();
    assert.equal(open?.kind, "convert"); assert.equal(open?.deposit_id, "dep-off"); assert.equal(open?.amount_minor, 272000);
    assert.equal(await openTaskCount(w.database), 1);
    const listed = (await listPaymentTasks(w.database, "open"))[0]!;
    assert.equal(listed.note, "Auto convert is off."); assert.equal(listed.payerName, "Pat Payer");
    const done = await w.task(open!.id, { action: "convert", eurAmount: (major(due - 300)).toFixed(2) });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(await w.status("awaiting_payment"), "funds_received");
    assert.equal((await w.payments("dep-off"))[0]?.source, "airwallex");
    const [line] = await w.planEvents("awaiting_payment", "airwallex_payment");
    assert.match(String(line?.summary), /^USD 2,720\.00 received, converted to €[\d,]+\.\d\d \(entered by hand\), accepted within tolerance \(-€3\.00\)\.$/);
    assert.equal(line?.actor, "lore");
    assert.equal((await w.deposit("dep-off"))?.state, "recorded");
  } finally { await w.proxy.dispose(); }
});

/* ---------- Matching ---------- */

test("no FXP reference: logged only (no task); an FXP reference with no match, or several, makes an unmatched task and is never converted", async () => {
  const w = await world(["awaiting_payment", "proof_uploaded"], { autoConvert: true });
  try {
    w.stub.deposit("dep-none", 500, "USD", "Invoice 42");
    await w.deliver("deposit.settled", { id: "dep-none" });
    assert.equal((await w.deposit("dep-none"))?.state, "ignored");
    w.stub.deposit("dep-nobody", 500, "USD", "FXP-ZZZZZZ");
    await w.deliver("deposit.settled", { id: "dep-nobody" });
    w.stub.deposit("dep-two", 500, "USD", `${await w.reference("awaiting_payment")} and ${await w.reference("proof_uploaded")}`);
    await w.deliver("deposit.settled", { id: "dep-two" });
    w.stub.deposit("dep-half", 500, "USD", "FXP-12");
    await w.deliver("deposit.settled", { id: "dep-half" });
    const tasks = await w.tasks();
    assert.deepEqual(tasks.map(task => [task.kind, task.deposit_id, task.submission_id]), [["unmatched", "dep-nobody", null], ["unmatched", "dep-two", null], ["unmatched", "dep-half", null]]);
    assert.match(String((await w.deposit("dep-nobody"))?.note), /FXP-ZZZZZZ matches no player/);
    assert.match(String((await w.deposit("dep-two"))?.note), /matches 2 players/);
    assert.equal(w.stub.state.creates, 0, "unmatched money is never converted");
    assert.equal((await listPaymentTasks(w.database, "open"))[0]?.playerName, "Unmatched");
  } finally { await w.proxy.dispose(); }
});

test("an unmatched deposit is matched by hand to one player's reference and then runs as usual (EUR: recorded and accepted); a wrong reference is refused; Mark as handled closes a task", async () => {
  const w = await world(["awaiting_payment"]);
  try {
    const due = await w.firstDue("awaiting_payment");
    w.stub.deposit("dep-typo", major(due), "EUR", "FXP-TYP0OO");
    await w.deliver("deposit.settled", { id: "dep-typo" });
    const [unmatched] = await w.tasks();
    assert.equal((await w.task(unmatched!.id, { action: "match", reference: "FXP-NOPE99" })).status, 409);
    assert.equal((await w.task(unmatched!.id, { action: "convert", eurAmount: "10.00" })).status, 409, "an unmatched deposit takes a player first");
    const matched = await w.task(unmatched!.id, { action: "match", reference: (await w.reference("awaiting_payment")).toLowerCase() });
    assert.equal(matched.status, 200, JSON.stringify(matched.body));
    assert.match(String(matched.body.message), /The payment is recorded/);
    assert.equal(await w.status("awaiting_payment"), "funds_received");
    assert.equal((await w.tasks())[0]?.outcome, "matched");
    assert.equal((await w.task(unmatched!.id, { action: "match", reference: "FXP-NOPE99" })).status, 409, "done once");
    w.stub.deposit("dep-junk", 100, "USD", "FXP-JUNK00");
    await w.deliver("deposit.settled", { id: "dep-junk" });
    const junk = (await w.tasks()).find(task => task.deposit_id === "dep-junk")!;
    assert.equal((await w.task(junk.id, { action: "resolve", reason: "" })).status, 400, "a note is needed");
    assert.equal((await w.task(junk.id, { action: "resolve", reason: "Refunded by hand to the payer." })).status, 200);
    assert.equal((await w.tasks()).find(task => task.deposit_id === "dep-junk")?.outcome, "handled");
    assert.equal(await openTaskCount(w.database), 0);
  } finally { await w.proxy.dispose(); }
});

/* ---------- Money that is matched but never accepted by itself ---------- */

test("money for an expired offer, a card link player or an instalment not due yet each makes its own task, is never converted and never accepted by itself", async () => {
  const w = await world(["expired", "card_link_sent", "funds_received_split"], { autoConvert: true });
  try {
    // The split's second payment is due in 30 days: not due yet (the window opens 7 days before).
    await w.database.prepare("UPDATE payment_plans SET split_due_date = '2026-12-18' WHERE submission_id = ?").bind(sub("funds_received_split")).run();
    w.stub.deposit("dep-expired", 2720, "USD", await w.reference("expired"));
    w.stub.deposit("dep-card", 2720, "USD", await w.reference("card_link_sent"));
    w.stub.deposit("dep-early", 900, "EUR", await w.reference("funds_received_split"));
    for (const id of ["dep-expired", "dep-card", "dep-early"]) await w.deliver("deposit.settled", { id });
    const tasks = await w.tasks();
    assert.deepEqual(tasks.map(task => [task.kind, task.deposit_id, task.submission_id, task.seq]), [
      ["expired_offer", "dep-expired", sub("expired"), 1], ["card_link", "dep-card", sub("card_link_sent"), 1], ["not_due", "dep-early", sub("funds_received_split"), 2],
    ]);
    assert.equal(w.stub.state.creates, 0, "never converted");
    for (const id of ["dep-expired", "dep-card", "dep-early"]) assert.equal((await w.payments(id)).length, 0, `${id}: never recorded by itself`);
    assert.equal(await w.status("expired"), "awaiting_payment");
    assert.equal(tasks[2]?.eur_minor, 90000, "an EUR deposit's amount is ready in the form");
    assert.equal((await w.planEvents("expired", "payment_task_opened"))[0]?.task, "expired_offer");
    // A funds reviewer records the not-due instalment: it is accepted as usual.
    const early = await w.task(tasks[2]!.id, { action: "convert", eurAmount: "900.00" });
    assert.equal(early.status, 200, JSON.stringify(early.body));
    assert.equal((await w.payments("dep-early"))[0]?.seq, 2);
    // The rule itself: due from 7 days before the due date.
    const plan = (await loadPlan(w.database, sub("funds_received_split")))!;
    assert.equal(holdOf({ ...plan, split_due_date: "2026-11-25" }, 2, "UTC", NOW), null, "7 days before: due");
    assert.equal(holdOf({ ...plan, split_due_date: "2026-11-26" }, 2, "UTC", NOW), "not_due");
  } finally { await w.proxy.dispose(); }
});

/* ---------- The tolerance on automatic payments ---------- */

test("short by more than the tolerance: a funds reviewer task, no Funds received, email 28 at once to the player and the payer (issue #594); over by more than it: paid in full and an approver task", async () => {
  const w = await world(["awaiting_payment", "proof_uploaded"]);
  try {
    const shortDue = await w.firstDue("awaiting_payment"), overDue = await w.firstDue("proof_uploaded");
    w.stub.deposit("dep-short", major(shortDue - 2000), "EUR", await w.reference("awaiting_payment"));
    w.stub.deposit("dep-over", major(overDue + 4000), "EUR", await w.reference("proof_uploaded"));
    await w.deliver("deposit.settled", { id: "dep-short" });
    await w.deliver("deposit.settled", { id: "dep-over" });
    assert.equal(await w.status("awaiting_payment"), "proof_uploaded", "recorded (no proof needed), not accepted");
    assert.equal(w.sent.filter(mail => /small balance/.test(mail.subject)).length, 2, "email 28 to the player and the payer, with no staff click");
    assert.equal(await w.status("proof_uploaded"), "funds_received", "over: paid in full at once");
    const tasks = await w.tasks();
    assert.deepEqual(tasks.map(task => [task.kind, task.submission_id, task.deposit_id]), [["short_payment", sub("awaiting_payment"), null], ["over_payment", sub("proof_uploaded"), null]]);
    assert.match(String((await w.planEvents("awaiting_payment", "airwallex_payment"))[0]?.summary), /€20\.00 short, more than the tolerance: a task for a funds reviewer\.$/);
    assert.match(String((await w.planEvents("proof_uploaded", "airwallex_payment"))[0]?.summary), /paid in full and €40\.00 over: a task for the funds approver\.$/);
  } finally { await w.proxy.dispose(); }
});

test("a later instalment that is due: recorded, the overdue flag clears and the last one sends the fully paid email (email 30)", async () => {
  const w = await world(["overdue"]);
  try {
    await w.database.prepare("UPDATE payment_plans SET overdue_flag_at = ? WHERE submission_id = ?").bind(new Date(NOW - 86_400_000).toISOString(), sub("overdue")).run();
    const row = await w.plan("overdue"), second = Number(row.next_due_minor ?? row.split_second_minor);
    w.stub.deposit("dep-second", major(second + 500), "EUR", await w.reference("overdue"));
    await w.deliver("deposit.settled", { id: "dep-second" });
    assert.equal((await w.payments("dep-second"))[0]?.seq, 2);
    assert.ok((await w.plan("overdue")).overdue_cleared_at, "the overdue flag cleared");
    assert.equal(w.sent.filter(mail => /fully paid/.test(mail.subject)).length, 1);
    assert.equal((await w.planEvents("overdue", "fx_variance"))[0]?.variance, "+€5.00");
  } finally { await w.proxy.dispose(); }
});

test("reminders stop while the money waits for a person: a convert task stops the payer reminders as a proof upload does (another unpaid player still gets theirs)", async () => {
  const w = await world(["awaiting_payment", "awaiting_payment_split"]);
  try {
    w.stub.deposit("dep-hold", 2720, "USD", await w.reference("awaiting_payment"));
    await w.deliver("deposit.settled", { id: "dep-hold" });
    assert.equal((await w.tasks())[0]?.kind, "convert");
    await quietly(() => runPaymentJobs(w.flow));
    const held = await w.plan("awaiting_payment"), other = await w.plan("awaiting_payment_split");
    assert.equal(held.reminder_1d_at, null, "no reminder while the deposit waits");
    assert.ok(other.reminder_3d_at, "the control player is reminded");
  } finally { await w.proxy.dispose(); }
});

/* ---------- Reading ---------- */

test("the reference reader and the amounts: case, spaces and a dash are ignored; FXP alone is still an FXP reference; amounts keep two decimals", () => {
  assert.deepEqual(fxpReferences("fxp-qapruf"), { found: true, references: ["FXP-QAPRUF"] });
  assert.deepEqual(fxpReferences("Ref: FXP QA PRUF / school fees"), { found: true, references: ["FXP-QAPRUF"] });
  assert.deepEqual(fxpReferences("FX payment for July"), { found: false, references: [] }, "FX PAYMENT is not FXP");
  assert.deepEqual(fxpReferences("FXP"), { found: true, references: [] });
  assert.equal(minorOf(2720), 272000); assert.equal(minorOf("2494.5"), 249450); assert.equal(minorOf("1.005"), null); assert.equal(minorOf(-5), null);
});

test("a deposit Airwallex cannot read yet waits for the cron, and after 12 tries becomes a check task", async () => {
  const w = await world([]);
  try {
    await w.deliver("deposit.settled", { id: "dep-missing" });
    assert.equal((await w.deposit("dep-missing"))?.state, "received");
    for (let index = 0; index < 12; index++) { w.clock.now += 15 * 60_000; await quietly(() => processDeposit(w.flow, "dep-missing")); }
    assert.equal((await w.deposit("dep-missing"))?.state, "task");
    assert.equal((await w.tasks())[0]?.kind, "check_deposit");
  } finally { await w.proxy.dispose(); }
});
