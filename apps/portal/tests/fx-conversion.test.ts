import assert from "node:assert/strict";
import test from "node:test";
import { handleOnboarding } from "../src/server/onboarding";
import type { OnboardingActor } from "../src/server/onboarding";
import { paymentScreen, planAction, planReview, setOfferExpiry, settingStatement, uploadProof } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { FAKE_RATES, FX_NOT_CONFIGURED, FX_UNAVAILABLE, airwallexSource, failingSource, fakeSource, takeRates } from "../src/server/fx-rates";
import { RECEIVABLE_CURRENCIES, ceilPerEur, invertRate, lockFromEurRates, normaliseRate, perEurOf, quoteUnits } from "../src/lib/fx";
import type { LockedRates } from "../src/lib/fx";
import { BANK_CURRENCIES, TERMS_VERSION, bankBlocks, settlementCurrency, toEurMinor } from "../src/lib/payment-plan";
import { OFFER_CURRENCIES } from "../src/lib/registration";
import { openPortalDb } from "./portal-db";
import { LETTER_SETUP, receiptFile, validAnswers } from "./onboarding-fixtures";

/*
 * Issue #175: offers in other currencies, converted from the EUR Price Book price at the Airwallex rate locked on the offer. The formula and its rounding, exact EUR, the
 * Airwallex client, offer creation that stops when the rates cannot be taken, the locked rates on the admin record, a switched-currency payment, a short transfer topped up
 * in another currency, and fresh rates for an expired offer that is reopened.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z");
const KAZ: OnboardingActor = { id: "closer-kaz", email: "kaz@example.test", role: "closer", status: "active", mustChangePassword: false, name: "Kaz Closer" };
const REVIEWER = { id: "lore", role: "admin", status: "active", mustChangePassword: false };

/** The lock a test writes by hand (issue #180's shape: both maps). */
const lockJson = (rates: Record<string, string>, takenAt = "2026-11-18T02:00:00.000Z"): string => JSON.stringify(lockFromEurRates(rates, takenAt, "test") satisfies LockedRates);

test("the formula: EUR ÷ rate (EUR × units per EUR), rounded up to the nearest 5; EUR stays exact; a quoted payment converted back always covers the EUR price", () => {
  assert.equal(perEurOf("0.92"), "1.086957", "1 ÷ 0.92 rounded up to 6 decimals"); assert.equal(perEurOf("1.17"), "0.854701"); assert.equal(ceilPerEur("1.0843"), "1.0843"); assert.equal(ceilPerEur("1.08430001"), "1.084301");
  assert.equal(quoteUnits(160000, perEurOf("0.92")), 1740, "€1,600 at 0.92 gives $1,740 (1,739.13 rounded up to the nearest 5)");
  assert.equal(quoteUnits(160000, "1"), 1600, "a whole multiple of 5 is not rounded further");
  assert.equal(quoteUnits(160001, "1"), 1605, "one cent over rounds up to the next 5");
  assert.equal(quoteUnits(139900, perEurOf("1.17")), 1200, "€1,399 at 1.17 is £1,195.73, so £1,200");
  assert.equal(quoteUnits(69900, perEurOf("0.05")), 13980, "MXN");
  const blocks = bankBlocks({ EUR: { accountName: "a", bankName: "b", accountNumber: "1", routing: "", address: "" } }, { settlement: "USD", rates: { USD: perEurOf("0.92") }, amountsMinor: [139950] });
  assert.deepEqual(blocks[0].amounts, ["€1,399.50"], "EUR keeps the exact price, no rounding");
  for (const [eur, rate] of [[160000, "0.92"], [69900, "1.17"], [80000, "0.6634"], [123457, "0.000123"], [99999, "3.9"]] as const) {
    const perEur = perEurOf(rate), quote = quoteUnits(eur, perEur);
    assert.equal(quote % 5, 0);
    assert.ok(toEurMinor(quote * 100, perEur) >= eur, `${quote} at ${rate} covers €${eur / 100}`);
    assert.ok(toEurMinor((quote - 5) * 100, perEur) < eur, "and 5 units less would not");
  }
  assert.equal(toEurMinor(174000, perEurOf("0.92")), 160079);
  assert.equal(invertRate("1.08"), "0.9259259259"); assert.equal(invertRate("4"), "0.25");
});

test("only the currencies FXP can receive are offered; any other country pays EUR", () => {
  assert.deepEqual([...RECEIVABLE_CURRENCIES], ["EUR", "GBP", "USD", "CAD", "AUD", "NZD", "SGD", "AED", "ILS", "MXN"]);
  assert.deepEqual([...BANK_CURRENCIES], [...RECEIVABLE_CURRENCIES]);
  assert.deepEqual(OFFER_CURRENCIES.map(item => item.value), [...RECEIVABLE_CURRENCIES]);
  assert.deepEqual(["NZ", "SG", "AE", "IL", "MX", "US", "GB", "DE", "NG", "BR", "JP"].map(settlementCurrency), ["NZD", "SGD", "AED", "ILS", "MXN", "USD", "GBP", "EUR", "EUR", "EUR", "EUR"]);
});

test("the Airwallex client: logs in, takes every rate (inverting EURX pairs), and fails clearly without credentials or on any error", async () => {
  const calls: string[] = [];
  const fetcher = (fail?: string): typeof fetch => async (input, init) => {
    const url = String(input); calls.push(url);
    if (url.endsWith("/authentication/login")) {
      assert.equal(new Headers(init?.headers).get("x-client-id"), "id"); return Response.json({ token: "t" });
    }
    const currency = new URL(url).searchParams.get("sell_currency")!;
    if (currency === fail) return new Response("down", { status: 500 });
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer t");
    return currency === "GBP" ? Response.json({ currency_pair: "GBPEUR", rate: 1.17 }) : Response.json({ currency_pair: `EUR${currency}`, rate: "1.08" });
  };
  const ok = await takeRates(airwallexSource({ clientId: "id", apiKey: "key", baseUrl: "https://api-demo.airwallex.com/", fetch: fetcher(), now: () => NOW }));
  assert.ok(ok.ok);
  assert.equal(ok.locked.rates.GBP, "1.17"); assert.equal(ok.locked.rates.USD, "0.9259259259"); assert.equal(ok.locked.source, "airwallex");
  assert.equal(ok.locked.perEur.GBP, "0.854701", "GBPEUR inverted, rounded up"); assert.equal(ok.locked.perEur.USD, "1.08", "EURUSD kept as quoted"); assert.equal(ok.locked.takenAt, new Date(NOW).toISOString());
  assert.ok(calls.every(url => url.startsWith("https://api-demo.airwallex.com/api/v1/")));
  const quiet = async <T>(work: () => Promise<T>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };
  assert.deepEqual(await quiet(() => takeRates(airwallexSource({}))), { ok: false, error: FX_NOT_CONFIGURED });
  assert.deepEqual(await quiet(() => takeRates(airwallexSource({ clientId: "id", apiKey: "key", fetch: fetcher("MXN") }))), { ok: false, error: FX_UNAVAILABLE }, "one currency failing stops all");
  assert.deepEqual(await quiet(() => takeRates(fakeSource({ USD: "0.92" }))), { ok: false, error: FX_UNAVAILABLE }, "a missing currency is a failure too");
});

async function world() {
  const { proxy, database, files } = await openPortalDb();
  let clock = NOW, source = fakeSource(FAKE_RATES, () => clock);
  const bank = (bankName: string) => JSON.stringify({ accountName: "FXP Ltd", bankName, accountNumber: "1", routing: "", address: "" });
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('closer-kaz','Kaz Closer','kaz@example.test','closer','active',1)"),
    database.prepare("INSERT INTO price_list_closers(account_id, list_id, assigned_at) VALUES ('closer-kaz', 'pl-kaz', '2026-11-01')"),
    settingStatement(database, "bank:EUR", bank("EU Bank"), "2026-11-01", "lore"), settingStatement(database, "bank:USD", bank("US Bank"), "2026-11-01", "lore"),
    settingStatement(database, "bank:GBP", bank("UK Bank"), "2026-11-01", "lore"),
  ]);
  const fx = { ratesNow: () => source.ratesNow() };
  const flow: FlowDeps = { database, files, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock, fx };
  const deps = { database, session: async () => KAZ, newFlow: true, flowDeps: async () => flow, zone: "UTC", now: () => clock, fx };
  const quiet = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
  const onboard = async (email: string, patch: Record<string, string> = {}) => {
    const form = new FormData();
    form.set("answers", JSON.stringify(validAnswers({ playerEmail: email, program: "" })));
    form.set("setup", JSON.stringify({ package: "one_window", windows: "Winter 2027", paymentOption: "split", priceRowId: "pr-kaz-one", offerExpiresOn: "2026-11-30", country: "US", currency: "USD",
      payerName: "Pat Parent", payerEmail: "parent@example.test", payerPhoneCountry: "us", payerWhatsappNational: "202 555 0148", ...LETTER_SETUP, ...patch }));
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
    return quiet(() => handleOnboarding(new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }), deps));
  };
  const json = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
  const act = (id: string, body: unknown) => quiet(() => planAction(json(`/api/approvals/${id}/plan`, body), flow, REVIEWER, id));
  const plan = (id: string) => database.prepare("SELECT * FROM payment_plans WHERE submission_id = ?").bind(id).first<Record<string, number | string | null>>();
  const player = async (email: string) => {
    const account = (await database.prepare("SELECT id FROM account WHERE email = ?").bind(email).first<{ id: string }>())!;
    await database.prepare("UPDATE account SET status = 'active' WHERE id = ?").bind(account.id).run();
    // Issue #180: no separate Terms step; they are accepted in the proof upload's tick.
    return { id: account.id, role: "player", status: "active" };
  };
  const proof = async (user: { id: string; role: string; status: string }) => {
    const file = receiptFile(), form = new FormData(); form.set("proof", file, file.name); form.set("terms", TERMS_VERSION);
    // Issue #186: a new Split offer's first proof carries the second payment date (the highlighted 4 weeks).
    const pick = (await paymentScreen(flow, user))?.secondPick;
    if (pick) form.set("secondDueOn", pick.highlight);
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
    return quiet(() => uploadProof(new Request(`${ORIGIN}/api/player/payment/proof`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }), flow, user));
  };
  return { proxy, database, flow, onboard, act, plan, player, proof, json, quiet, setSource: (next: typeof source) => { source = next; }, setClock: (ms: number) => { clock = ms; } };
}

test("offer creation stops with a clear error when the rates cannot be taken, and nothing is saved", async () => {
  const w = await world();
  try {
    w.setSource(failingSource());
    const failed = await w.onboard("down@example.test");
    assert.equal(failed.status, 503); assert.deepEqual(await failed.json(), { error: FX_UNAVAILABLE });
    w.setSource(airwallexSource({}));
    assert.deepEqual(await (await w.onboard("down@example.test")).json(), { error: FX_NOT_CONFIGURED });
    assert.equal((await w.database.prepare("SELECT COUNT(*) n FROM onboarding_submissions").first<{ n: number }>())?.n, 0);
  } finally { await w.proxy.dispose(); }
});

test("rates are locked on the offer and shown on the admin record; every amount uses them; a switched-currency payment and a short transfer topped up in another currency settle in EUR", async () => {
  const w = await world();
  try {
    const saved = await w.onboard("paul@example.test");
    assert.equal(saved.status, 200, await saved.clone().text());
    const { id } = await saved.json() as { id: string };
    const locked = JSON.parse(String((await w.plan(id))?.fx_rates_json)) as LockedRates;
    assert.deepEqual(locked.rates, Object.fromEntries(Object.entries(FAKE_RATES).map(([currency, rate]) => [currency, normaliseRate(rate)]))); assert.equal(locked.perEur.USD, "1.086957");
    assert.equal(locked.takenAt, new Date(NOW).toISOString());
    // The offer: Kaz One Window split, €699 + €800. A later rate change does not move it.
    w.setSource(fakeSource({ ...FAKE_RATES, USD: "0.5", GBP: "0.5" }));
    const review = await planReview(w.database, id, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() });
    assert.equal(review?.ratesLockedAt, new Date(NOW).toISOString()); assert.equal(review?.ratesSource, "test");
    assert.deepEqual(review?.lockedRates.find(row => row.currency === "USD"), { currency: "USD", rate: "1.086957" }, "1 ÷ 0.92, units per EUR");
    assert.equal(review?.lockedRates.length, 9, "every currency FXP can receive");

    const user = await w.player("paul@example.test");
    const screen = await paymentScreen(w.flow, user);
    assert.deepEqual(screen?.banks.map(block => [block.currency, block.primary, block.amounts]), [
      ["EUR", false, ["€699.00", "€800.00"]], ["GBP", false, ["£600.00", "£685.00"]], ["USD", true, ["$760.00", "$870.00"]],
    ], "first and second payment, each converted at the locked rate; the player can switch to any listed currency");

    // Instalment 1 (€699): a short £300 transfer (€350.99 at 0.854701 per EUR), then the rest topped up in USD at the quoted amount for the remaining €348.01.
    assert.equal((await w.proof(user)).status, 200);
    assert.equal((await w.act(id, { action: "record_payment", seq: 1, method: "bank_transfer", amount: "300", currency: "GBP", receivedOn: "2026-11-19" })).status, 200);
    const short = await planReview(w.database, id, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() });
    assert.equal(short?.amountStillDue, "€348.01"); assert.equal(short?.canFundsReceived, false);
    const part = short?.payments.find(payment => payment.recordedAt);
    assert.deepEqual([part?.receivedCurrency, part?.received, part?.paidRate, part?.amount], ["GBP", "£300.00", invertRate("0.854701"), "€350.99"]);
    const rest = await paymentScreen(w.flow, user);
    assert.deepEqual(rest?.banks.find(block => block.currency === "USD")?.amounts, ["$380.00"], "the remaining €348.01 at the locked rate, rounded up");
    assert.equal((await w.proof(user)).status, 200);
    assert.equal((await w.act(id, { action: "record_payment", seq: 1, method: "bank_transfer", amount: "379.99", currency: "USD", receivedOn: "2026-11-20" })).status, 200);
    assert.equal((await planReview(w.database, id, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))?.amountStillDue, null, "$379.99 is €349.58, which covers the €348.01 left");
    assert.equal((await w.act(id, { action: "funds_received" })).status, 200);

    // Instalment 2 (€800), switched to GBP: the exact quoted £685 clears it (€801.45); a cent less in EUR terms would not.
    assert.equal((await w.proof(user)).status, 200);
    assert.equal((await w.act(id, { action: "record_payment", seq: 2, method: "bank_transfer", amount: "683.76", currency: "GBP", receivedOn: "2026-12-10" })).status, 200);
    // Issue #344: £683.76 is €799.99, a cent short: within the €15 tolerance, so the instalment is paid in full and the cent is logged as FX variance.
    const second = (await planReview(w.database, id, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() }))?.second;
    assert.equal(second?.recorded, true); assert.equal(second?.stillDue, null);
    assert.equal(JSON.parse((await w.database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = 'fx_variance' AND json_extract(detail_json, '$.seq') = 2").bind(id).first<{ detail_json: string }>())!.detail_json).variance, "-€0.01");
    const event = await w.database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = 'payment_recorded' AND json_extract(detail_json, '$.currency') = 'GBP' AND json_extract(detail_json, '$.seq') = 2").bind(id).first<{ detail_json: string }>();
    assert.deepEqual(JSON.parse(event!.detail_json).received, "£683.76");
  } finally { await w.proxy.dispose(); }
});

test("a quoted payment in the offer currency clears exactly; a currency without a locked rate, or a card payment in another currency, is refused", async () => {
  const w = await world();
  try {
    const { id } = await (await w.onboard("full@example.test", { paymentOption: "full" })).json() as { id: string };
    const user = await w.player("full@example.test");
    assert.deepEqual((await paymentScreen(w.flow, user))?.banks.find(block => block.primary)?.amounts, ["$1,525.00"], "€1,399 ÷ 0.92 = 1,520.65, up to $1,525");
    assert.equal((await w.proof(user)).status, 200);
    assert.equal((await w.act(id, { action: "record_payment", seq: 1, method: "card", amount: "1525", currency: "USD", shopifyOrder: "1", receivedOn: "2026-11-19" })).status, 400);
    await w.database.prepare("UPDATE payment_plans SET fx_rates_json = ? WHERE submission_id = ?").bind(lockJson({ GBP: "1.17" }), id).run();
    assert.equal((await w.act(id, { action: "record_payment", seq: 1, method: "bank_transfer", amount: "1525", currency: "USD", receivedOn: "2026-11-19" })).status, 409, "no locked USD rate");
    await w.database.prepare("UPDATE payment_plans SET fx_rates_json = ? WHERE submission_id = ?").bind(lockJson(FAKE_RATES), id).run();
    assert.equal((await w.act(id, { action: "record_payment", seq: 1, method: "bank_transfer", amount: "1525", currency: "USD", receivedOn: "2026-11-19" })).status, 200);
    const review = await planReview(w.database, id, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() });
    assert.equal(review?.amountStillDue, null); assert.equal(review?.canFundsReceived, true);
    assert.equal(review?.payments.find(payment => payment.recordedAt)?.amount, "€1,402.99");
  } finally { await w.proxy.dispose(); }
});

test("the rates stay locked while the offer is open; an expired offer that is reopened takes fresh rates, and a failure leaves it unchanged", async () => {
  const w = await world();
  try {
    const { id } = await (await w.onboard("late@example.test", { paymentOption: "full", offerExpiresOn: "2026-11-25", expiryPreset: "" })).json() as { id: string };
    const kaz = { id: "closer-kaz", role: "closer", status: "active", mustChangePassword: false };
    const reopen = (date: string) => w.quiet(() => setOfferExpiry(w.json(`/api/approvals/${id}/expiry`, { offerExpiresOn: date }), w.flow, kaz, id));
    const rates = async () => JSON.parse(String((await w.plan(id))?.fx_rates_json)) as LockedRates;
    w.setSource(fakeSource({ ...FAKE_RATES, USD: "0.8" }, () => Date.parse("2026-11-20T00:00:00Z")));
    w.setClock(Date.parse("2026-11-20T00:00:00Z"));
    assert.equal((await reopen("2026-11-28")).status, 200);
    assert.equal((await rates())?.rates.USD, "0.92", "still open: the locked rate stays");

    w.setClock(Date.parse("2026-12-05T00:00:00Z"));
    w.setSource(failingSource());
    assert.equal((await reopen("2026-12-10")).status, 503);
    assert.equal((await w.plan(id))?.offer_expires_on, "2026-11-28", "a failed rate pull changes nothing");
    w.setSource(fakeSource({ ...FAKE_RATES, USD: "0.8" }, () => Date.parse("2026-12-05T00:00:00Z")));
    assert.equal((await reopen("2026-12-10")).status, 200);
    const fresh = await rates();
    assert.equal(fresh?.rates.USD, "0.8"); assert.equal(fresh?.takenAt, "2026-12-05T00:00:00.000Z");
  } finally { await w.proxy.dispose(); }
});

/*
 * Issue #428 (decision 5): GBP goes live with the Airwallex rollout. A UK offer pays in GBP once the Airwallex GBP rate is available, and the offer locks it as it does USD; without a
 * GBP rate the UK player pays EUR. A non-SEPA player (US) paying EUR opens on the SWIFT account when FXP has one.
 */
test("issue #428: a UK offer (GB) defaults to GBP at the locked Airwallex rate; a later rate change does not move it; without a GBP rate it pays EUR", async () => {
  const w = await world();
  try {
    const saved = await w.onboard("uk-player@example.test", { country: "GB", currency: "GBP", payerPhoneCountry: "gb", payerWhatsappNational: "7700 900123" });
    assert.equal(saved.status, 200, await saved.clone().text());
    const { id } = await saved.json() as { id: string };
    const plan = await w.plan(id);
    assert.equal(plan?.settlement_currency, "GBP"); assert.equal(plan?.country, "GB");
    const locked = JSON.parse(String(plan?.fx_rates_json)) as LockedRates;
    assert.equal(locked.rates.GBP, normaliseRate(FAKE_RATES.GBP!), "the GBP rate is locked on the offer, as USD is");
    assert.ok(locked.perEur.GBP, "units per EUR for the quotes");
    w.setSource(fakeSource({ ...FAKE_RATES, GBP: "0.5" }));
    const user = await w.player("uk-player@example.test");
    const screen = await paymentScreen(w.flow, user);
    const gbp = screen?.banks.find(block => block.currency === "GBP");
    assert.equal(gbp?.primary, true, "UK: GBP is the offer currency");
    assert.equal(screen?.banks.find(block => block.currency === "EUR")?.primary, false);
    assert.deepEqual(gbp?.amounts, bankBlocks({ EUR: gbp!.details, GBP: gbp!.details }, { settlement: "GBP", rates: { GBP: locked.perEur.GBP! }, amountsMinor: [69900, 80000] }).find(block => block.currency === "GBP")?.amounts,
      "the amounts use the rate locked on the offer, not the later one");
    for (const country of ["gg", "je", "im", "GB"]) assert.equal(settlementCurrency(country), "GBP", country);
    // No GBP rate on the offer: the UK player pays EUR (GBP shows only once the rate is available).
    assert.deepEqual(bankBlocks({ EUR: gbp!.details, GBP: gbp!.details }, { settlement: "GBP", rates: {}, amountsMinor: [69900] }).map(block => [block.currency, block.primary]), [["EUR", true]]);
  } finally { await w.proxy.dispose(); }
});

test("issue #428: a US player paying EUR opens on the SWIFT account when FXP has one; the switch to SEPA is on the page", async () => {
  const w = await world();
  try {
    const swift = { accountName: "FXP Ltd", bankName: "Example Receiving Bank", accountNumber: "XX00TEST0000000000", routing: "TESTXXSW", address: "", intermediaryBank: "Example Intermediary SA", intermediaryBic: "TESTXXIM" };
    await settingStatement(w.database, "bank:EUR:swift", JSON.stringify(swift), "2026-11-01", "lore").run();
    const saved = await w.onboard("us-eur@example.test", { currency: "EUR" });
    assert.equal(saved.status, 200, await saved.clone().text());
    const screen = await paymentScreen(w.flow, await w.player("us-eur@example.test"));
    const eur = screen?.banks.find(block => block.currency === "EUR");
    assert.equal(eur?.route, "swift", "US is outside the SEPA zone");
    assert.deepEqual(eur?.swift, swift); assert.equal(eur?.details.bankName, "EU Bank", "the SEPA account stays the block's details");
  } finally { await w.proxy.dispose(); }
});
