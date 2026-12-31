import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement as h } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { POST as payEarlyRoute } from "../src/app/api/player/payment/pay-early/route";
import { PaidHomeView } from "../src/components/paid-home";
import { PaymentScreenView } from "../src/components/payment-screen";
import { ReadinessHomeView } from "../src/components/readiness-home";
import { TERMS_VERSION, lockRates } from "../src/lib/payment-plan";
import { ACTIVE_CHILD_HEADER } from "../src/lib/portal-context";
import { airwallexApi, minorOf } from "../src/server/airwallex";
import { airwallexWebhook, processDeposit, signatureOf } from "../src/server/airwallex-deposits";
import { paidHome } from "../src/server/paid-home";
import { NOTHING_TO_PAY, PAYMENT_BEING_CHECKED, PAYMENT_CHANGED, choosePayEarly, readPayRest } from "../src/server/pay-early";
import { paymentScreen, planAction, planReview, uploadProof } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { PLACEHOLDER_RATES, seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { paymentTaskAction } from "../src/server/payment-tasks";
import { seedVideoSql } from "../src/server/videos";
import { openPortalDb, sessionCookieFor } from "./portal-db";
import { receiptFile } from "./onboarding-fixtures";

/*
 * Issue #762, "Pay the rest now", on local D1: the real POST route with real sessions, the signed Airwallex webhook against a local stub, and a recording mailer. No network.
 * The seeded Split player: first funds in, €1,250.00 open, registered under the video rule, so the second payment has no due date before the video is approved.
 */
// The components are compiled with the classic JSX runtime here.
Object.assign(globalThis, { React });
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STATE = "funds_received_split" as const, SUB = seedSubmissionId(STATE), ACCOUNT = `seed-pay-${STATE}`;
/** Read once: two presses at once would each keep the other's test clock as the real one, and leave it on for the rest of the file. */
const REAL_NOW = Date.now;
const NOW = Date.parse("2026-11-18T02:00:00Z"), SECRET = "whsec_test_only", STUB = "https://airwallex.stub", CONTEXT = Symbol.for("__cloudflare-context__");
const PLAYER = { id: ACCOUNT, role: "player", status: "active" }, LORE = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
const ASKED = "You have €1,250.00 left on your plan. You can pay it whenever you like.";
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error, warn = console.warn; console.log = console.error = console.warn = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; console.warn = warn; } };
const router = { push: () => undefined, replace: () => undefined, refresh: () => undefined, back: () => undefined, forward: () => undefined, prefetch: () => undefined };
const render = (node: ReactNode) => renderToStaticMarkup(h(AppRouterContext.Provider, { value: router }, node));
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = (async () => { throw new Error("Network is off in tests."); }) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

function airwallexStub() {
  const deposits = new Map<string, Record<string, unknown>>(), conversions = new Map<string, Record<string, unknown>>(), state = { creates: 0, settleAtOnce: true };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname === "/api/v1/authentication/login") return reply({ token: "stub-token", expires_at: "2026-11-18T02:30:00Z" }, 201);
    const deposit = /^\/api\/v1\/deposits\/([^/]+)$/.exec(url.pathname);
    if (deposit) return reply(deposits.get(deposit[1]!) ?? {}, deposits.has(deposit[1]!) ? 200 : 404);
    if (url.pathname === "/api/v1/fx/conversions/create") {
      const body = JSON.parse(String(init?.body)) as { request_id: string; sell_currency: string; sell_amount: string };
      const id = `conv-${++state.creates}`, row = { conversion_id: id, request_id: body.request_id, status: state.settleAtOnce ? "SETTLED" : "SCHEDULED", sell_currency: body.sell_currency,
        buy_currency: "EUR", sell_amount: Number(body.sell_amount), buy_amount: Math.floor(minorOf(body.sell_amount)! * 0.917) / 100 };
      conversions.set(id, row);
      return reply(row, 201);
    }
    if (url.pathname === "/api/v1/fx/conversions") return reply({ has_more: false, items: [...conversions.values()].filter(row => row.request_id === url.searchParams.get("request_id")) });
    return reply(conversions.get(url.pathname.split("/").at(-1)!) ?? {});
  };
  return {
    state, api: airwallexApi({ clientId: "stub-client", apiKey: "stub-key", baseUrl: STUB, fetch: fetcher }),
    add: (id: string, minor: number, currency: string, reference: string) => deposits.set(id, { id, amount: minor / 100, currency, reference, status: "SETTLED", payer: { name: "Pat Payer" }, settled_at: "2026-11-17T10:00:00Z" }),
    settle: () => { for (const row of conversions.values()) row.status = "SETTLED"; },
  };
}

async function world(options: { autoConvert?: boolean; custom?: number[] } = {}) {
  const opened = await openPortalDb(), { database, files } = opened, stub = airwallexStub(), clock = { now: NOW };
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer,is_funds_approver) VALUES ('lore','Lore','lore@example.test','admin','active',1,1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('ed','Eddie','ed@example.test','staff','active',1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('pat','Pat Parent','pat@example.test','parent','active',1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('sam','Sam Stranger','sam@example.test','parent','active',1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('old','Ola Old','ola@example.test','player','active',1)"),
  ]);
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  if (options.autoConvert) await database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES ('airwallex_auto_convert', 'on', '2026-11-01T00:00:00Z', 'lore')").run();
  await run(database, seedPlayerSql(STATE, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-25" }));
  await database.batch([
    database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES ('pat', ?)").bind(ACCOUNT),
    database.prepare("INSERT INTO payment_plan_extras(submission_id, second_due_after_video) VALUES (?, 1)").bind(SUB),
    // Issue #908: due on 27 December, 6 weeks after the first payment, so paying now is early.
    database.prepare("UPDATE payment_plans SET first_funds_on = '2026-11-15' WHERE submission_id = ?").bind(SUB),
    database.prepare("UPDATE payment_plans SET fx_rates_json = ? WHERE submission_id = ?").bind(lockRates(PLACEHOLDER_RATES, "2026-11-01T00:00:00Z"), SUB),
  ]);
  /** A Custom plan: the first instalment is paid; the rest follow, all dated far ahead. */
  if (options.custom) {
    const schedule = [125000, ...options.custom].map((amountMinor, index) => ({ amountMinor, dueOn: `2027-0${index + 1}-10` }));
    await database.prepare("UPDATE payment_plans SET split_custom = 1, split_approved_at = activated_at, schedule_json = ?, next_due_minor = ?, split_due_date = ? WHERE submission_id = ?")
      .bind(JSON.stringify(schedule), schedule[1]!.amountMinor, schedule[1]!.dueOn, SUB).run();
  }
  const flow: FlowDeps = { database, files, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock.now, airwallex: stub.api };
  const reference = (await database.prepare("SELECT reference FROM payment_plans WHERE submission_id = ?").bind(SUB).first<{ reference: string }>())!.reference;
  let events = 0;
  /** One signed `deposit.settled` event, as Airwallex sends it. */
  const deliver = async (id: string) => {
    const raw = JSON.stringify({ id: `evt-${++events}`, name: "deposit.settled", data: { id } }), timestamp = String(clock.now);
    const request = new Request(`${ORIGIN}/api/webhooks/airwallex`, { method: "POST", headers: { "content-type": "application/json", "x-timestamp": timestamp, "x-signature": await signatureOf(SECRET, timestamp, raw) }, body: raw });
    assert.equal((await quietly(() => airwallexWebhook(request, flow, SECRET))).status, 200);
  };
  const arrive = async (id: string, minor: number, currency = "EUR", text = reference) => { stub.add(id, minor, currency, text); await deliver(id); };
  const cookies = new Map<string, string>();
  /** The real route, with the session of `who` (null: signed out), on the test's clock: the route reads `Date.now`. */
  const press = async (who: string | null = ACCOUNT, extra: Record<string, string> = {}) => {
    if (who && !cookies.has(who)) cookies.set(who, await sessionCookieFor(database, who, LOCAL));
    const headers = { host: "portal.test", origin: ORIGIN, ...(who ? { cookie: cookies.get(who)! } : {}), ...extra };
    const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
    Date.now = () => clock.now;
    global[CONTEXT] = { env: { DB: database, PORTAL_FILES: files }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
    try {
      const response = await quietly(() => payEarlyRoute(new Request(`${ORIGIN}/api/player/payment/pay-early`, { method: "POST", headers })));
      return { status: response.status, body: await response.json() as { ok?: boolean; error?: string } };
    } finally { global[CONTEXT] = previous; Date.now = REAL_NOW; }
  };
  const mark = () => database.prepare("SELECT pay_early_seq AS seq, pay_early_due_minor AS due, pay_early_at AS at, pay_early_by AS by FROM payment_plan_extras WHERE submission_id = ?").bind(SUB)
    .first<{ seq: number | null; due: number | null; at: string | null; by: string | null }>();
  const chosen = async () => (await database.prepare("SELECT actor_user_id, detail_json FROM plan_events WHERE submission_id = ? AND kind = 'chose_to_pay_early' ORDER BY at, rowid").bind(SUB).all<{ actor_user_id: string; detail_json: string }>()).results
    .map(row => ({ actor: row.actor_user_id, ...JSON.parse(row.detail_json) as { summary: string; seq: number; by?: string } }));
  const recorded = async () => (await database.prepare("SELECT seq, amount_minor, deposit_id FROM plan_payments WHERE submission_id = ? AND seq >= 2 AND recorded_at IS NOT NULL ORDER BY seq, rowid").bind(SUB).all<{ seq: number; amount_minor: number; deposit_id: string | null }>()).results;
  const tasks = async () => (await database.prepare("SELECT id, kind, seq, deposit_id FROM payment_tasks WHERE deposit_id IS NOT NULL ORDER BY created_at, rowid").all<{ id: string; kind: string; seq: number | null; deposit_id: string }>()).results;
  const taskKinds = async () => (await tasks()).map(task => [task.deposit_id, task.kind]);
  /** A staff answer on a payment task, by the funds reviewer. */
  const answer = async (id: string, body: Record<string, string>) => (await quietly(() => paymentTaskAction(new Request(`${ORIGIN}/api/payment-tasks/${id}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) }), flow, LORE, id))).status;
  const home = () => readPayRest(database, ACCOUNT, { zone: "UTC", nowMs: clock.now });
  const liveHome = () => paidHome(flow, { id: ACCOUNT, name: "Pay Split" }, { positions: [], passports: [] }, undefined);
  const screen = async () => (await paymentScreen(flow, PLAYER))!;
  const act = async (body: unknown) => (await quietly(() => planAction(new Request(`${ORIGIN}/api/approvals/${SUB}/plan`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) }), flow, LORE, SUB))).status;
  const proof = async () => {
    const form = new FormData(); form.set("proof", receiptFile(), "proof.png"); form.set("terms", TERMS_VERSION);
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
    return (await quietly(() => uploadProof(new Request(`${ORIGIN}/api/player/payment/proof`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), host: "portal.test", origin: ORIGIN } }), flow, PLAYER))).status;
  };
  return { ...opened, database, flow, stub, clock, reference, deliver, arrive, press, mark, chosen, recorded, tasks, taskKinds, answer, home, liveHome, screen, act, proof };
}
type World = Awaited<ReturnType<typeof world>>;
const using = async (options: Parameters<typeof world>[0], work: (w: World) => Promise<void>) => { const w = await world(options); try { await work(w); } finally { await w.proxy.dispose(); } };

test("AC1: before the video, Home offers to pay the rest with the amount and no due date, and opening pages sets no mark", () => using({}, async w => {
  await w.database.exec(seedVideoSql({ statuses: ["player_review"], contactId: seedContactId(STATE), suffix: "v", playerName: "Pay Split", editorId: "ed" }).replaceAll("\n", " "));
  const pay = await w.home();
  assert.deepEqual(pay, { line: ASKED, button: "Pay the rest now", variant: "secondary" });
  const live = await w.liveHome();
  assert.deepEqual(live.payRest, pay);
  const ready = render(h(ReadinessHomeView, { readiness: { score: 60, rows: [], next: null }, plan: null, payRest: pay }));
  for (const markup of [ready, render(h(PaidHomeView, { home: live }))]) { assert.match(markup, /Pay the rest now/); assert.match(markup, /€1,250\.00 left/); assert.doesNotMatch(markup, /due on/); }
  assert.doesNotMatch(render(h(PaidHomeView, { home: live, preview: { sample: [], href: "/x" } })), /Pay the rest now/, "not in the locked-portal preview");
  assert.equal((await w.screen()).second, null, "no request on the payment screen");
  assert.equal((await w.mark())?.at, null);
  assert.deepEqual(await w.chosen(), []);
  assert.equal(await readPayRest(w.database, "old", { zone: "UTC", nowMs: NOW }), null, "no payment page: nothing");
  assert.equal(await quietly(() => readPayRest({ prepare: () => { throw new Error("down"); } } as unknown as D1Database, ACCOUNT, { zone: "UTC", nowMs: NOW })), null, "a failed read hides the card");
}));

test("AC2: after the press the payment step has bank details and the proof upload, until the balance is paid; staff see the choice; a double press writes it once", () => using({}, async w => {
  const both = await Promise.all([w.press(), w.press()]);
  assert.deepEqual(both.map(answer => answer.status), [200, 200], JSON.stringify(both));
  assert.equal((await w.press()).status, 200);
  assert.deepEqual(await w.chosen(), [{ actor: ACCOUNT, summary: "Chose to pay €1,250.00 (second payment) early.", seq: 2, due: "€1,250.00" }]);
  const first = await w.mark();
  assert.deepEqual([first?.seq, first?.due, first?.by], [2, 125000, ACCOUNT]);
  w.clock.now += 30 * 86_400_000;
  const second = (await w.screen()).second!;
  assert.equal(second.canUpload, true);
  assert.ok(second.banks.length > 0, "bank details");
  assert.equal((await w.mark())?.at, first?.at, "the first press stays");
  const review = (await planReview(w.database, SUB, { id: "lore", reviewer: true, approver: true }, { zone: "UTC", nowMs: w.clock.now }))!;
  assert.equal(review.second?.paidEarlyChosenAt, first?.at);
  assert.ok(review.events.some(event => event.kind === "chose_to_pay_early" && event.at === first?.at));
  assert.equal(await w.act({ action: "record_payment", seq: 2, method: "bank_transfer", amount: "1000.00", receivedOn: "2026-11-18" }), 200);
  assert.equal((await w.screen()).second?.canUpload, true, "part paid: still open");
  assert.equal((await w.home())?.line, "You have €250.00 left on your plan. It is due on 27/12/2026.", "part paid: asked for, with its date");
  assert.equal(await w.proof(), 200);
}));

test("AC3: a marked early deposit of the exact amount is accepted by itself and the plan is paid in full, with the proof waiting or not", async () => {
  for (const withProof of [false, true]) await using({}, async w => {
    await w.press();
    if (withProof) assert.equal(await w.proof(), 200);
    await w.arrive("dep-ok", 125000);
    assert.deepEqual(await w.recorded(), [{ seq: 2, amount_minor: 125000, deposit_id: "dep-ok" }]);
    assert.deepEqual(await w.tasks(), []);
    assert.equal((await w.screen()).second?.recorded, true);
    assert.ok((await w.database.prepare("SELECT club_outreach_started_at AS at FROM payment_plan_extras WHERE submission_id = ?").bind(SUB).first<{ at: string | null }>())?.at, "fully paid");
  });
});

test("AC3: another currency of the payment screen, exactly at the locked rate, is converted and accepted; with auto convert off it is a convert task", async () => {
  for (const autoConvert of [true, false]) await using({ autoConvert }, async w => {
    await w.press();
    await w.arrive("dep-usd", 135000, "USD");
    if (autoConvert) assert.deepEqual((await w.recorded()).map(row => row.deposit_id), ["dep-usd"]);
    else { assert.deepEqual(await w.recorded(), []); assert.deepEqual(await w.taskKinds(), [["dep-usd", "convert"]]); }
  });
});

test("AC4: a cent under or over, the wrong currency or an unclear reference goes to staff, and nothing is recorded or converted", () => using({ autoConvert: true }, async w => {
  await w.press();
  const cases: [string, number, string, string?][] = [
    ["under", 124999, "EUR"], ["over", 125001, "EUR"], ["usd-under", 134999, "USD"], ["usd-over", 135001, "USD"], ["euro-number-in-usd", 125000, "USD"], ["usd-number-in-eur", 135000, "EUR"],
    ["not-offered", 125000, "CHF"], ["two-references", 125000, "EUR", `${w.reference} FXP-ZZZZZZ`],
  ];
  for (const [id, minor, currency, text] of cases) await w.arrive(id, minor, currency, text);
  assert.deepEqual(await w.taskKinds(), cases.map(([id]) => [id, "not_due"]));
  await w.arrive("no-code", 125000, "EUR", "FXP payment");
  assert.equal((await w.taskKinds()).at(-1)?.[1], "unmatched");
  assert.deepEqual(await w.recorded(), []);
  assert.equal(w.stub.state.creates, 0);
}));

test("AC4: a deposit staff match by hand passes the same check; a retry of an automatic match is not taken for a person's", () => using({}, async w => {
  await w.press();
  await w.arrive("no-code", 125000, "EUR", "FXP payment");
  const [task] = await w.tasks();
  const matched = await quietly(() => paymentTaskAction(new Request(`${ORIGIN}/api/payment-tasks/${task!.id}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify({ action: "match", reference: w.reference }) }), w.flow, LORE, task!.id));
  assert.equal(matched.status, 200);
  assert.deepEqual((await w.recorded()).map(row => row.deposit_id), ["no-code"]);
}));

test("AC4: a row left with its automatic match (a run that stopped) still needs one reference", () => using({}, async w => {
  await w.press();
  await w.database.prepare("INSERT INTO airwallex_deposits(deposit_id, event_id, state, submission_id, seq, amount_minor, currency, reference_text, received_at, updated_at) VALUES ('stopped', 'evt-x', 'received', ?, 2, 125000, 'EUR', ?, ?, ?)")
    .bind(SUB, `${w.reference} FXP-ZZZZZZ`, new Date(NOW).toISOString(), new Date(NOW).toISOString()).run();
  assert.equal(await quietly(() => processDeposit(w.flow, "stopped")), "task");
  assert.deepEqual(await w.recorded(), []);
}));

test("AC5: without the press, an early deposit of the exact amount goes to staff as before", () => using({}, async w => {
  await w.arrive("dep-unmarked", 125000);
  assert.deepEqual(await w.taskKinds(), [["dep-unmarked", "not_due"]]);
  assert.deepEqual(await w.recorded(), []);
}));

test("AC5: a mark made before the plan changed no longer counts; pressing again replaces it", () => using({}, async w => {
  await w.press();
  await w.database.prepare("UPDATE payment_plans SET split_second_minor = 130000, bt_price_minor = 255000 WHERE submission_id = ?").bind(SUB).run();
  await w.arrive("dep-stale", 130000);
  assert.deepEqual(await w.taskKinds(), [["dep-stale", "not_due"]]);
  assert.equal((await w.screen()).second, null);
  assert.equal(await w.answer((await w.tasks())[0]!.id, { action: "resolve", reason: "Checked by hand." }), 200);
  assert.equal((await w.press()).status, 200);
  assert.equal((await w.mark())?.due, 130000);
  assert.equal((await w.chosen()).length, 2);
  await w.arrive("dep-fresh", 130000);
  assert.deepEqual((await w.recorded()).map(row => row.deposit_id), ["dep-fresh"]);
}));

test("AC6: the same deposit reported twice, in turn or at once, is counted once", () => using({}, async w => {
  await w.press();
  w.stub.add("dep-twice", 125000, "EUR", w.reference);
  await Promise.all([w.deliver("dep-twice"), w.deliver("dep-twice"), w.deliver("dep-twice")]);
  await w.deliver("dep-twice");
  await Promise.all([processDeposit(w.flow, "dep-twice"), processDeposit(w.flow, "dep-twice")]);
  assert.deepEqual((await w.recorded()).map(row => row.deposit_id), ["dep-twice"]);
}));

test("AC6: two different deposits of the exact amount at once pay the plan once; the other goes to staff", async () => {
  for (const at of [true, false]) await using({}, async w => {
    await w.press();
    w.stub.add("dep-a", 125000, "EUR", w.reference); w.stub.add("dep-b", 125000, "EUR", w.reference);
    if (at) await Promise.all([w.deliver("dep-a"), w.deliver("dep-b")]);
    else { await w.deliver("dep-a"); await w.deliver("dep-b"); }
    assert.equal((await w.recorded()).length, 1, JSON.stringify(await w.recorded()));
    assert.equal((await w.tasks()).length, 1);
  });
});

test("AC6, AC9: a Custom plan's second deposit of the same amount never pays the next instalment by itself", async () => {
  for (const at of [true, false]) await using({ custom: [50000, 50000, 25000] }, async w => {
    await w.press();
    w.stub.add("dep-a", 50000, "EUR", w.reference); w.stub.add("dep-b", 50000, "EUR", w.reference);
    if (at) await Promise.all([w.deliver("dep-a"), w.deliver("dep-b")]);
    else { await w.deliver("dep-a"); await w.deliver("dep-b"); }
    assert.deepEqual((await w.recorded()).map(row => row.seq), [2]);
    assert.equal((await w.tasks()).length, 1);
    assert.equal(await w.answer((await w.tasks())[0]!.id, { action: "resolve", reason: "Checked by hand." }), 200);
    assert.equal((await w.home())?.button, "Pay instalment 3 of 4 now");
    assert.equal((await w.screen()).second?.title, "Instalment 3 of 4");
    assert.equal((await w.mark())?.seq, 2, "the mark for instalment 2 does not count for 3");
  });
});

test("AC6: the amount left changed while the deposit was converting: it goes to staff", () => using({ autoConvert: true }, async w => {
  await w.press();
  w.stub.state.settleAtOnce = false;
  await w.arrive("dep-slow", 135000, "USD");
  assert.equal(await w.act({ action: "record_payment", seq: 2, method: "bank_transfer", amount: "100.00", receivedOn: "2026-11-18" }), 200);
  w.stub.settle();
  await quietly(() => processDeposit(w.flow, "dep-slow"));
  assert.deepEqual((await w.recorded()).map(row => row.amount_minor), [10000]);
  assert.deepEqual(await w.taskKinds(), [["dep-slow", "check_deposit"]]);
}));

test("a deposit within 7 days of the due date keeps today's rules: no press needed, the tolerance applies", () => using({}, async w => {
  await w.database.prepare("UPDATE payment_plans SET split_due_date = '2026-11-25' WHERE submission_id = ?").bind(SUB).run();
  await w.arrive("dep-due", 124400, "EUR", `${w.reference} FXP-ZZZZZZ`);
  assert.deepEqual((await w.recorded()).map(row => row.deposit_id), ["dep-due"]);
}));

test("AC7: a waiting proof says the payment is being checked and offers no button; a rejected one brings the button back", () => using({}, async w => {
  await w.press();
  assert.equal(await w.proof(), 200);
  assert.deepEqual(await w.home(), { line: PAYMENT_BEING_CHECKED, button: null, variant: "secondary" });
  assert.doesNotMatch(render(h(PaidHomeView, { home: await w.liveHome() })), /Pay the rest now/);
  assert.deepEqual(await w.press(), { status: 409, body: { error: PAYMENT_BEING_CHECKED } });
  const { id } = (await w.database.prepare("SELECT id FROM plan_payments WHERE submission_id = ? AND seq = 2").bind(SUB).first<{ id: string }>())!;
  assert.equal(await w.act({ action: "reject_proof", paymentId: id, reason: "The image cannot be read." }), 200);
  assert.equal((await w.home())?.button, "Pay the rest now");
}));

test("AC8: paid in full, the card is gone and the press is refused", () => using({}, async w => {
  assert.equal(await w.act({ action: "record_payment", seq: 2, method: "bank_transfer", amount: "1250.00", receivedOn: "2026-11-18" }), 200);
  assert.equal(await w.home(), null);
  assert.equal((await w.liveHome()).payRest, undefined);
  assert.deepEqual(await w.press(), { status: 409, body: { error: NOTHING_TO_PAY } });
}));

test("AC9: a Custom plan offers the next instalment by name and amount, and the rest only when one is left", () => using({ custom: [50000, 25000] }, async w => {
  assert.deepEqual(await w.home(), { line: "Instalment 2 of 3 is €500.00. You can pay it whenever you like.", button: "Pay instalment 2 of 3 now", variant: "secondary" });
  assert.equal(await w.act({ action: "record_payment", seq: 2, method: "bank_transfer", amount: "500.00", receivedOn: "2026-11-18" }), 200);
  assert.deepEqual(await w.home(), { line: "You have €250.00 left on your plan. You can pay it whenever you like.", button: "Pay the rest now", variant: "secondary" });
}));

test("after the request the card says when it is due; an overdue payment is asked for once on the live Home", () => using({}, async w => {
  await w.database.prepare("UPDATE payment_plans SET split_due_date = '2026-11-25' WHERE submission_id = ?").bind(SUB).run();
  assert.equal((await w.home())?.line, "You have €1,250.00 left on your plan. It is due on 25/11/2026.");
  w.clock.now = Date.parse("2026-11-27T10:00:00Z");
  assert.equal((await w.home())?.line, "You have €1,250.00 left on your plan. It was due on 25/11/2026.");
  const live = await quietly(() => w.liveHome());
  assert.equal(live.oneThing?.action.label, "Pay now");
  assert.equal(live.payRest, undefined);
}));

test("a Custom instalment says its date from 7 days before it, and its button turns primary then", async () => {
  for (const [custom, amount, button] of [
    [[50000, 25000], "Instalment 2 of 3 is €500.00.", "Pay instalment 2 of 3 now"],
    [[50000], "You have €500.00 left on your plan.", "Pay the rest now"],
  ] as const) await using({ custom: [...custom] }, async w => {
    // The instalment is dated 10 February 2027: 8 days before, 7 days before, the day after.
    for (const [day, when, variant] of [["2027-02-02", "You can pay it whenever you like.", "secondary"], ["2027-02-03", "It is due on 10/02/2027.", "primary"], ["2027-02-11", "It was due on 10/02/2027.", "primary"]] as const) {
      w.clock.now = Date.parse(`${day}T10:00:00Z`);
      assert.deepEqual(await w.home(), { line: `${amount} ${when}`, button, variant }, day);
    }
  });
});

test("both Homes draw the button secondary while paying is optional and primary once it is asked for", () => using({}, async w => {
  const button = (variant: string) => new RegExp(`<button\\b[^>]*\\bbtn-${variant}\\b[^>]*>(?:(?!</button>).)*Pay the rest now`);
  const homes = async () => [render(h(ReadinessHomeView, { readiness: { score: 60, rows: [], next: null }, plan: null, payRest: await w.home() })), render(h(PaidHomeView, { home: await w.liveHome() }))];
  for (const markup of await homes()) assert.match(markup, button("secondary"));
  await w.database.prepare("UPDATE payment_plans SET split_due_date = '2026-11-25' WHERE submission_id = ?").bind(SUB).run();
  for (const markup of await homes()) assert.match(markup, button("primary"));
}));

test("the payment step speaks of a due date only when there is one", () => using({}, async w => {
  await w.press();
  await w.database.prepare("UPDATE payment_plans SET first_funds_on = NULL WHERE submission_id = ?").bind(SUB).run();
  const step = async () => render(h(PaymentScreenView, { screen: await w.screen(), embedded: true }));
  const undated = await step();
  assert.match(undated, /You can send it now, with the same reference/);
  assert.doesNotMatch(undated, /before the due date/);
  await w.database.prepare("UPDATE payment_plans SET split_due_date = '2026-12-20' WHERE submission_id = ?").bind(SUB).run();
  assert.match(await step(), /You can send it now, before the due date, with the same reference/);
}));

test("money booked above the amount due but judged short can still be chosen, and the rest is accepted by itself", () => using({}, async w => {
  await w.database.prepare("UPDATE payment_plans SET fx_rates_json = ? WHERE submission_id = ?").bind(lockRates({ ...PLACEHOLDER_RATES, USD: "1.15" }, "2026-11-01T00:00:00Z"), SUB).run();
  await w.arrive("dep-usd", 138000, "USD");
  assert.deepEqual(await w.taskKinds(), [["dep-usd", "not_due"]]);
  assert.equal(await w.answer((await w.tasks())[0]!.id, { action: "convert", eurAmount: "1255.00" }), 200);
  assert.deepEqual((await w.recorded()).map(row => row.amount_minor), [125500], "booked above the €1,250.00 due");
  assert.equal((await w.home())?.line, "You have €50.00 left on your plan. It is due on 27/12/2026.");
  assert.deepEqual(await w.press(), { status: 200, body: { ok: true } });
  await w.arrive("dep-rest", 5000);
  assert.deepEqual((await w.recorded()).map(row => row.deposit_id), ["dep-usd", "dep-rest"]);
  assert.equal(await w.home(), null);
}));

test("a payment recorded between the read and the claim answers for what is there now, never that nothing is left while money is", async () => {
  for (const [amount, error] of [["100.00", PAYMENT_CHANGED], ["1250.00", NOTHING_TO_PAY]] as const) await using({}, async w => {
    let raced = false;
    const database = new Proxy(w.database, { get(target, key) {
      if (key === "batch") return async (statements: D1PreparedStatement[]) => {
        if (!raced) { raced = true; assert.equal(await w.act({ action: "record_payment", seq: 2, method: "bank_transfer", amount, receivedOn: "2026-11-18" }), 200); }
        return target.batch(statements);
      };
      const value = Reflect.get(target, key) as unknown;
      return typeof value === "function" ? value.bind(target) : value;
    } });
    const request = new Request(`${ORIGIN}/api/player/payment/pay-early`, { method: "POST", headers: { host: "portal.test", origin: ORIGIN } });
    const response = await quietly(() => choosePayEarly(request, { ...w.flow, database }, PLAYER));
    assert.deepEqual([response.status, await response.json()], [409, { error }]);
    assert.deepEqual(await w.chosen(), []);
    if (error === PAYMENT_CHANGED) assert.equal((await w.press()).status, 200, "the next press reads the new total");
  });
});

test("money that has arrived is being checked: a converting deposit or an open deposit task hides the button until it is handled", () => using({ autoConvert: true }, async w => {
  const checking = { line: PAYMENT_BEING_CHECKED, button: null, variant: "secondary" }, refused = { status: 409, body: { error: PAYMENT_BEING_CHECKED } };
  await w.press();
  w.stub.state.settleAtOnce = false;
  await w.arrive("dep-slow", 135000, "USD");
  assert.deepEqual(await w.home(), checking);
  assert.deepEqual((await w.liveHome()).payRest, checking);
  assert.deepEqual(await w.press(), refused);
  w.stub.settle();
  await quietly(() => processDeposit(w.flow, "dep-slow"));
  assert.equal(await w.home(), null, "recorded: nothing left");
}));

test("an open not_due task hides the button, and handling it brings the button back", () => using({}, async w => {
  await w.arrive("dep-unmarked", 125000);
  assert.deepEqual(await w.taskKinds(), [["dep-unmarked", "not_due"]]);
  assert.deepEqual(await w.home(), { line: PAYMENT_BEING_CHECKED, button: null, variant: "secondary" });
  assert.deepEqual(await w.press(), { status: 409, body: { error: PAYMENT_BEING_CHECKED } });
  assert.deepEqual(await w.chosen(), []);
  assert.equal(await w.answer((await w.tasks())[0]!.id, { action: "resolve", reason: "Sent back to the payer." }), 200);
  assert.equal((await w.home())?.button, "Pay the rest now");
  assert.equal((await w.press()).status, 200);
}));

test("a press records the choice only while the payment is more than 7 days early", async () => {
  // Today is 18 November 2026: dated 26 November is early, 25 November and a passed date are not.
  for (const [dueOn, marked] of [["2026-11-26", true], ["2026-11-25", false], ["2026-11-10", false]] as const) await using({}, async w => {
    await w.database.prepare("UPDATE payment_plans SET split_due_date = ? WHERE submission_id = ?").bind(dueOn, SUB).run();
    assert.deepEqual(await w.press(), { status: 200, body: { ok: true } }, dueOn);
    assert.equal(!!(await w.mark())?.at, marked, dueOn);
    assert.equal((await w.chosen()).length, marked ? 1 : 0, dueOn);
    assert.equal((await w.screen()).second?.canUpload, true, "the payment step opens either way");
  });
});

test("the route: a parent may press for the child and is stored as the presser; strangers, signed-out and foreign calls are refused; nothing payable is a 409", () => using({}, async w => {
  assert.equal((await w.press(null)).status, 401);
  assert.equal((await w.press("lore")).status, 401, "staff");
  assert.equal((await w.press("sam", { [ACTIVE_CHILD_HEADER]: ACCOUNT })).status, 403, "a parent of no one");
  assert.equal((await w.press("pat")).status, 409, "the page did not name the child");
  assert.equal((await w.press(ACCOUNT, { origin: "https://evil.test" })).status, 403);
  assert.deepEqual(await w.press("old"), { status: 409, body: { error: NOTHING_TO_PAY } }, "no payment page");
  assert.equal((await w.mark())?.at, null);
  assert.equal((await w.press("pat", { [ACTIVE_CHILD_HEADER]: ACCOUNT })).status, 200);
  assert.equal((await w.mark())?.by, "pat");
  assert.deepEqual((await w.chosen()).map(event => [event.actor, event.by]), [["pat", "parent"]]);
  for (const sql of ["UPDATE onboarding_submissions SET status = 'proof_uploaded' WHERE id = ?", "UPDATE payment_plans SET payment_option = 'full' WHERE submission_id = ?"]) {
    await w.database.prepare(sql).bind(SUB).run();
    assert.equal((await w.press()).status, 409, sql);
  }
}));
