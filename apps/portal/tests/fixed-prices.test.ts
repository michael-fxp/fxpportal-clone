import assert from "node:assert/strict";
import test from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { handleOnboarding } from "../src/server/onboarding";
import type { OnboardingActor } from "../src/server/onboarding";
import { activatePlan, paymentScreen, planAction, planReview, setOfferExpiry, settingStatement, uploadProof } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { fixedPricesForForm } from "../src/server/fixed-prices";
import { bookFor, priceBookRoute, readPriceBook } from "../src/server/price-book";
import type { PriceBook } from "../src/server/price-book";
import { FAKE_RATES, fakeSource } from "../src/server/fx-rates";
import { FOREIGN_CURRENCIES, impliedPerEur, invertRate, lockFromEurRates, withFixedPrices } from "../src/lib/fx";
import type { LockedRates } from "../src/lib/fx";
import { TERMS_VERSION, fixedQuotesOf, quoteMinor, receivedEurMinor, toEurMinor } from "../src/lib/payment-plan";
import { paymentSection } from "../src/lib/letter-header";
import { PriceBookEditor } from "../src/components/price-book-editor";
import type { LetterValues } from "../src/lib/letter-fields";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";
import { LETTER_SETUP, receiptFile, validAnswers } from "./onboarding-fixtures";

Object.assign(globalThis, { React });

/*
 * Issue #257: live rate or fixed price per currency. Live stays the default and behaves as before; an admin sets fixed amounts per Price Book row and switches a currency to
 * fixed (refused while an active row has none); new letters use the fixed price, refreshed until the letter is sent and then frozen; a reopened offer takes the settings in force
 * then; each currency on the payment screen follows its own mode; custom amounts stay on the live rate; a fixed-price payment reconciles to the exact EUR price; admins only.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z");
const KAZ: OnboardingActor = { id: "closer-kaz", email: "kaz@example.test", role: "closer", status: "active", mustChangePassword: false, name: "Kaz Closer" };
const ADMIN = { id: "lore", role: "admin", status: "active" };
const REVIEWER = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
const ACTIVE_ROWS = ["pr-main-one", "pr-main-two", "pr-declan-one", "pr-declan-two", "pr-kaz-one", "pr-kaz-two"];
const live = () => lockFromEurRates(FAKE_RATES, new Date(NOW).toISOString(), "test");

test("pure: with no fixed currency the lock is exactly the live lock; a fixed currency quotes its fixed amounts and converts back to the exact EUR price", () => {
  const lock = live();
  assert.deepEqual(withFixedPrices(lock, {}, { fullMinor: 139900, firstMinor: 69900, secondMinor: 80000 }), lock, "live default: unchanged, no extra keys");
  const fixed = withFixedPrices(lock, { GBP: { fullMinor: 120000, firstMinor: 60000, secondMinor: 69000 } }, { fullMinor: 139900, firstMinor: 69900, secondMinor: 80000 });
  assert.equal(fixed.modes?.GBP, "fixed"); assert.equal(fixed.modes?.USD, "live");
  assert.deepEqual(fixed.fixed?.GBP, { "139900": 120000, "149900": 129000, "69900": 60000, "80000": 69000 });
  assert.equal(fixed.perEur.GBP, impliedPerEur(120000, 139900)); assert.equal(fixed.perEur.GBP, "0.857756", "£1,200 ÷ €1,399, rounded up");
  assert.equal(fixed.rates.GBP, invertRate("0.857756")); assert.equal(fixed.perEur.USD, lock.perEur.USD, "USD stays on the live rate");
  assert.equal(fixed.live?.perEur.GBP, lock.perEur.GBP, "the live GBP figure is kept");
  const quotes = fixedQuotesOf({ fx_rates_json: JSON.stringify(fixed) });
  assert.equal(quoteMinor(69900, "GBP", fixed.perEur, quotes), 60000); assert.equal(quoteMinor(80000, "GBP", fixed.perEur, quotes), 69000);
  assert.equal(quoteMinor(69900, "USD", fixed.perEur, quotes), quoteMinor(69900, "USD", lock.perEur), "USD: live quote");
  assert.equal(receivedEurMinor(60000, "GBP", fixed.perEur.GBP!, quotes), 69900, "the fixed first payment counts as exactly €699");
  assert.equal(receivedEurMinor(30000, "GBP", fixed.perEur.GBP!, quotes), toEurMinor(30000, fixed.perEur.GBP!), "a part payment converts at the implied rate");
  // Back to live: the earlier live figures come back, with no fixed keys.
  assert.deepEqual(withFixedPrices(fixed, {}, { fullMinor: 139900, firstMinor: 69900, secondMinor: 80000 }), lock);
  // The letter's section 7: fixed amounts, and no "converted from EUR at the live rate" line.
  const plan = { kind: "split" as const, lines: [{ minor: 69900, when: "" }, { minor: 80000, when: "due later" }] };
  const gbp = paymentSection({ pathway: "One Window", plan, currency: "GBP", perEur: fixed.perEur, fixed: quotes, rateOn: "18/11/2026", payBy: "2026-11-30" });
  assert.equal(gbp?.payment.planLine, "Split, GBP 600.00 by 30/11/2026 then GBP 690.00 due later."); assert.equal(gbp?.payment.youPay, ""); assert.equal(gbp?.payment.rateOn, "");
  const usd = paymentSection({ pathway: "One Window", plan, currency: "USD", perEur: fixed.perEur, fixed: quotes, rateOn: "18/11/2026", payBy: "2026-11-30" });
  assert.notEqual(usd?.payment.youPay, ""); assert.equal(usd?.payment.rateOn, "18/11/2026", "a live currency keeps its rate line");
});

async function world(options: { failMail?: (mail: Mail) => boolean } = {}) {
  const { proxy, database, files } = await openPortalDb();
  let clock = NOW, source = fakeSource(FAKE_RATES, () => clock);
  const rendered: LetterValues[] = [];
  const bank = (bankName: string) => JSON.stringify({ accountName: "FXP Ltd", bankName, accountNumber: "1", routing: "", address: "" });
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('closer-kaz','Kaz Closer','kaz@example.test','closer','active',1)"),
    database.prepare("INSERT INTO price_list_closers(account_id, list_id, assigned_at) VALUES ('closer-kaz', 'pl-kaz', '2026-11-01')"),
    settingStatement(database, "bank:EUR", bank("EU Bank"), "2026-11-01", "lore"), settingStatement(database, "bank:USD", bank("US Bank"), "2026-11-01", "lore"),
    settingStatement(database, "bank:GBP", bank("UK Bank"), "2026-11-01", "lore"),
  ]);
  const fx = { ratesNow: () => source.ratesNow() };
  const flow: FlowDeps = {
    database, files, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock, fx,
    mailer: async mail => { if (options.failMail?.(mail)) throw new Error("mail down"); },
    letterPdf: async values => { rendered.push(values); return new TextEncoder().encode("%PDF-1.7 worker"); },
  };
  const deps = { database, session: async () => KAZ, newFlow: true, flowDeps: async () => flow, zone: "UTC", now: () => clock, fx };
  const quiet = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
  const json = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
  const admin = (body: unknown, user: { id: string; role: string; status: string } | null = ADMIN) => quiet(() => priceBookRoute(json("/api/price-book", body), { database, now: () => clock }, user));
  const onboard = async (email: string, patch: Record<string, string> = {}) => {
    const form = new FormData();
    form.set("answers", JSON.stringify(validAnswers({ playerEmail: email, program: "" })));
    form.set("setup", JSON.stringify({ package: "one_window", windows: "Winter 2027", paymentOption: "split", priceRowId: "pr-kaz-one", offerExpiresOn: "2026-11-30", country: "GB", currency: "GBP",
      payerName: "Pat Parent", payerEmail: "parent@example.test", payerPhoneCountry: "us", payerWhatsappNational: "202 555 0148", ...LETTER_SETUP, ...patch }));
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
    const saved = await quiet(() => handleOnboarding(new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }), deps));
    assert.equal(saved.status, 200, await saved.clone().text());
    return (await saved.json() as { id: string }).id;
  };
  const plan = (id: string) => database.prepare("SELECT * FROM payment_plans WHERE submission_id = ?").bind(id).first<Record<string, number | string | null>>();
  const lockOf = async (id: string) => JSON.parse(String((await plan(id))?.fx_rates_json)) as LockedRates;
  const player = async (email: string) => {
    const account = (await database.prepare("SELECT id FROM account WHERE email = ?").bind(email).first<{ id: string }>())!;
    await database.prepare("UPDATE account SET status = 'active' WHERE id = ?").bind(account.id).run();
    return { id: account.id, role: "player", status: "active" };
  };
  /** Fixed GBP amounts for every active row (Kaz One Window: £1,200 in full, or £600 + £690), then GBP switched to fixed. */
  const fixGbp = async (kazOne = { full: "1200", first: "600", second: "690" }) => {
    for (const rowId of ACTIVE_ROWS) {
      const amounts = rowId === "pr-kaz-one" ? kazOne : { full: "2000", first: "1200", second: "900" };
      assert.equal((await admin({ action: "save_fixed", fixed: { rowId, currency: "GBP", ...amounts } })).status, 200);
    }
    assert.equal((await admin({ action: "set_mode", currency: "GBP", mode: "fixed" })).status, 200);
  };
  return { proxy, database, flow, rendered, admin, onboard, plan, lockOf, player, fixGbp, quiet, json, setClock: (ms: number) => { clock = ms; }, setSource: (next: typeof source) => { source = next; } };
}

test("live is the default for every currency: the migration seeds live, an offer's lock is the plain live lock and the screen quotes the live rate", async () => {
  const w = await world();
  try {
    const book = await readPriceBook(w.database);
    assert.deepEqual(book.currencies.map(item => [item.currency, item.mode]), FOREIGN_CURRENCIES.map(currency => [currency, "live"]));
    assert.deepEqual(book.fixed, []);
    const id = await w.onboard("live@example.test");
    const lock = await w.lockOf(id);
    assert.deepEqual(Object.keys(lock).sort(), ["perEur", "rates", "source", "takenAt"], "no fixed keys on a live offer");
    const screen = await paymentScreen(w.flow, await w.player("live@example.test"));
    assert.deepEqual(screen?.banks.find(block => block.currency === "GBP")?.amounts, ["£600.00", "£685.00"], "€699 and €800 at the live rate, rounded up to 5");
  } finally { await w.proxy.dispose(); }
});

test("admins only: switching to fixed is refused while an active row lacks a fixed price; every change is logged with who and when; an active row cannot be added with a gap", async () => {
  const w = await world();
  try {
    const closer = { id: "closer-kaz", role: "closer", status: "active" };
    assert.equal((await w.admin({ action: "set_mode", currency: "GBP", mode: "fixed" }, closer)).status, 403, "a closer cannot switch a currency");
    assert.equal((await w.admin({ action: "save_fixed", fixed: { rowId: "pr-kaz-one", currency: "GBP", full: "1200", first: "600", second: "690" } }, closer)).status, 403, "or set a fixed price");
    assert.equal((await w.admin({ action: "set_mode", currency: "GBP", mode: "fixed" }, null)).status, 401);
    assert.equal((await w.admin({ action: "save_fixed", fixed: { rowId: "pr-kaz-one", currency: "EUR", full: "1", first: "1", second: "1" } })).status, 400, "EUR has no fixed price");
    assert.equal((await w.admin({ action: "save_fixed", fixed: { rowId: "pr-kaz-one", currency: "GBP", full: "0", first: "600", second: "690" } })).status, 400);
    assert.equal((await w.admin({ action: "save_fixed", fixed: { rowId: "pr-gone", currency: "GBP", full: "1", first: "1", second: "1" } })).status, 404);

    assert.equal((await w.admin({ action: "save_fixed", fixed: { rowId: "pr-kaz-one", currency: "GBP", full: "1200", first: "600", second: "690" } })).status, 200);
    const refused = await w.admin({ action: "set_mode", currency: "GBP", mode: "fixed" });
    assert.equal(refused.status, 409);
    assert.match(((await refused.json()) as { error: string }).error, /Add a fixed GBP price to every active row first: Declan One Window, Declan Two Window, Kaz Two Window, Main One Window, Main Two Window/);
    assert.equal((await readPriceBook(w.database)).currencies.find(item => item.currency === "GBP")?.mode, "live", "still live");

    w.setClock(Date.parse("2026-11-19T10:00:00Z"));
    await w.fixGbp();
    const book = (await (await w.admin({ action: "set_mode", currency: "GBP", mode: "fixed" })).json() as { book: PriceBook }).book;
    const gbp = book.currencies.find(item => item.currency === "GBP");
    assert.deepEqual([gbp?.mode, gbp?.updatedBy, gbp?.updatedAt], ["fixed", "Lore", "2026-11-19T10:00:00.000Z"]);
    const log = (await w.database.prepare("SELECT actor_id, action, currency, row_id, at, detail_json FROM price_book_fixed_log ORDER BY at, action").all<Record<string, string>>()).results;
    assert.ok(log.every(row => row.actor_id === "lore"), "who");
    assert.deepEqual(JSON.parse(log.find(row => row.action === "mode")!.detail_json), { from: "live", to: "fixed" });
    assert.equal(log.find(row => row.action === "mode")?.at, "2026-11-19T10:00:00.000Z", "when");
    assert.equal(log.filter(row => row.action === "fixed" && row.row_id === "pr-kaz-one").length, 2, "the first save and the re-save are both logged");

    // A new active row would have no GBP price: refused; added as Archived it is allowed, and made Active once its GBP price is in.
    const row = { listName: "Kaz", program: "one_window", full: "1500", first: "800", second: "800" };
    const blocked = await w.admin({ action: "save_row", row: { ...row, archived: false } });
    assert.equal(blocked.status, 409); assert.match(((await blocked.json()) as { error: string }).error, /GBP uses fixed prices/);
    const added = (await (await w.admin({ action: "save_row", row: { ...row, archived: true } })).json() as { book: PriceBook }).book.rows.find(item => item.fullMinor === 150000)!;
    assert.equal((await w.admin({ action: "save_row", row: { ...row, id: added.id, archived: false } })).status, 409);
    assert.equal((await w.admin({ action: "save_fixed", fixed: { rowId: added.id, currency: "GBP", full: "1300", first: "700", second: "700" } })).status, 200);
    assert.equal((await w.admin({ action: "save_row", row: { ...row, id: added.id, archived: false } })).status, 200);

    // The editor shows the currency pricing section, the fixed prices table, amounts and audit attribution.
    const markup = renderToStaticMarkup(createElement(PriceBookEditor, { initial: await readPriceBook(w.database) }));
    assert.match(markup, /Currency &amp; Fixed Pricing/); assert.match(markup, /Fixed prices/); assert.match(markup, /GBP 1,200/); assert.match(markup, /Lore, 19 Nov 2026/);
  } finally { await w.proxy.dispose(); }
});

test("a new letter uses the fixed price: the lock, the letter, the payment screen and the staff review; a payment of the fixed amount reconciles to the exact EUR price", async () => {
  const w = await world();
  try {
    await w.fixGbp();
    const id = await w.onboard("fixed@example.test");
    const lock = await w.lockOf(id);
    assert.deepEqual(lock.fixed?.GBP, { "139900": 120000, "149900": 129000, "69900": 60000, "80000": 69000 });
    assert.equal(lock.modes?.USD, "live"); assert.equal(lock.perEur.USD, live().perEur.USD);
    // The letter went out with the fixed amounts and no live-rate line.
    assert.equal(w.rendered.length, 1);
    assert.equal(w.rendered[0].payment?.planLine, "Split, GBP 600.00 by 30/11/2026 then GBP 690.00 due on a date you choose in your portal, within 6 weeks.");
    assert.equal(w.rendered[0].payment?.youPay, "");
    const user = await w.player("fixed@example.test"), screen = await paymentScreen(w.flow, user);
    // The player can switch currency: GBP is fixed, USD stays on the live rate, EUR is the price.
    assert.deepEqual(screen?.banks.map(block => [block.currency, block.amounts]), [["EUR", ["€699.00", "€800.00"]], ["GBP", ["£600.00", "£690.00"]], ["USD", ["$760.00", "$870.00"]]]);
    const review = await planReview(w.database, id, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() });
    assert.deepEqual(review?.lockedRates.find(rate => rate.currency === "GBP"), { currency: "GBP", rate: "0.857756", fixed: true });
    assert.deepEqual(review?.quotes.filter(quote => quote.currency === "GBP").map(quote => quote.text), ["£600.00"]);

    const file = receiptFile(), form = new FormData(); form.set("proof", file, file.name); form.set("terms", TERMS_VERSION); form.set("currency", "GBP");
    const pick = screen?.secondPick; if (pick) form.set("secondDueOn", pick.highlight);
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
    const sent = await w.quiet(() => uploadProof(new Request(`${ORIGIN}/api/player/payment/proof`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }), w.flow, user));
    assert.equal(sent.status, 200, await sent.clone().text());
    const declared = await w.database.prepare("SELECT declared_currency, declared_amount_minor FROM plan_payments WHERE submission_id = ?").bind(id).first<{ declared_currency: string; declared_amount_minor: number }>();
    assert.deepEqual([declared?.declared_currency, declared?.declared_amount_minor], ["GBP", 60000], "the player declares the fixed amount");
    const recorded = await w.quiet(() => planAction(w.json(`/api/approvals/${id}/plan`, { action: "record_payment", seq: 1, method: "bank_transfer", amount: "600", currency: "GBP", receivedOn: "2026-11-19" }), w.flow, REVIEWER, id));
    assert.equal(recorded.status, 200, await recorded.clone().text());
    const payment = await w.database.prepare("SELECT amount_minor, received_minor, currency FROM plan_payments WHERE submission_id = ? AND recorded_at IS NOT NULL").bind(id).first<{ amount_minor: number; received_minor: number; currency: string }>();
    assert.deepEqual([payment?.amount_minor, payment?.received_minor, payment?.currency], [69900, 60000, "GBP"], "£600 counts as exactly €699");
    const after = await planReview(w.database, id, { id: "lore", reviewer: true, approver: false }, { zone: "UTC", nowMs: Date.now() });
    assert.equal(after?.amountStillDue, null, "the first payment is covered");
  } finally { await w.proxy.dispose(); }
});

test("issue #705: the closer form gets the fixed full prices of its own list in the currencies switched to fixed, and no admin name or date", async () => {
  const w = await world();
  try {
    const kaz = await bookFor(w.database, { id: "closer-kaz", role: "closer" });
    assert.deepEqual(await fixedPricesForForm(w.database, kaz), [], "every currency is live: nothing to show");
    assert.deepEqual(await fixedPricesForForm(w.database, []), [], "no rows, no read");
    // A fixed amount for a currency that is still on the live rate is not offered.
    assert.equal((await w.admin({ action: "save_fixed", fixed: { rowId: "pr-kaz-one", currency: "GBP", full: "1200", first: "600", second: "690" } })).status, 200);
    assert.deepEqual(await fixedPricesForForm(w.database, kaz), [], "GBP is live until it is switched");
    await w.fixGbp();
    const prices = await fixedPricesForForm(w.database, kaz);
    assert.deepEqual(prices.map(item => [item.rowId, item.currency, item.fullMinor]).sort(), [["pr-kaz-one", "GBP", 120000], ["pr-kaz-two", "GBP", 200000]], "Kaz's rows only, in GBP");
    assert.deepEqual(Object.keys(prices[0]).sort(), ["currency", "fullMinor", "rowId"], "no first or second payment, no updatedBy, no updatedAt");
  } finally { await w.proxy.dispose(); }
});

test("custom amounts and Custom schedules keep the live rate even when the currency is fixed", async () => {
  const w = await world();
  try {
    await w.fixGbp();
    const id = await w.onboard("custom@example.test", { paymentOption: "full", customAmount: "1300" });
    const row = await w.plan(id);
    assert.equal(row?.price_override, 1);
    const lock = await w.lockOf(id);
    assert.equal(lock.fixed, undefined); assert.equal(lock.perEur.GBP, live().perEur.GBP, "live GBP rate");
  } finally { await w.proxy.dispose(); }
});

test("the lock follows the settings until the letter is sent, then the letter and its lock are frozen; later changes reach only new letters", async () => {
  let down = true;
  const w = await world({ failMail: () => down });
  try {
    await w.fixGbp();
    const id = await w.onboard("held@example.test");
    assert.equal((await w.lockOf(id)).fixed?.GBP?.["69900"], 60000);
    // Not sent yet (mail down): the admin changes the price, and the send uses the new one.
    assert.equal((await w.admin({ action: "save_fixed", fixed: { rowId: "pr-kaz-one", currency: "GBP", full: "1250", first: "650", second: "700" } })).status, 200);
    down = false;
    assert.equal(await w.quiet(() => activatePlan(w.flow, id)), "activated");
    assert.equal((await w.lockOf(id)).fixed?.GBP?.["69900"], 65000, "locked at letter send");
    assert.equal(w.rendered.at(-1)?.payment?.planLine.startsWith("Split, GBP 650.00"), true);
    const sent = await w.plan(id);

    // After the send: price and mode changes do not touch this offer's lock or its frozen letter.
    assert.equal((await w.admin({ action: "save_fixed", fixed: { rowId: "pr-kaz-one", currency: "GBP", full: "1100", first: "550", second: "600" } })).status, 200);
    assert.equal((await w.admin({ action: "set_mode", currency: "GBP", mode: "live" })).status, 200);
    assert.equal(await w.quiet(() => activatePlan(w.flow, id)), "done");
    const still = await w.plan(id);
    assert.equal(still?.fx_rates_json, sent?.fx_rates_json); assert.equal(still?.letter_snapshot_json, sent?.letter_snapshot_json);
    const screen = await paymentScreen(w.flow, await w.player("held@example.test"));
    assert.deepEqual(screen?.banks.find(block => block.currency === "GBP")?.amounts, ["£650.00", "£700.00"]);

    // A new letter after the switch back to live: the live rate.
    const fresh = await w.onboard("fresh@example.test");
    assert.equal((await w.lockOf(fresh)).fixed, undefined);
  } finally { await w.proxy.dispose(); }
});

test("a reopened offer takes the price settings in force at reopen time", async () => {
  const w = await world();
  try {
    const id = await w.onboard("late@example.test", { paymentOption: "full", offerExpiresOn: "2026-11-25", expiryPreset: "" });
    assert.equal((await w.lockOf(id)).fixed, undefined, "made on the live rate");
    await w.fixGbp();
    const kaz = { id: "closer-kaz", role: "closer", status: "active", mustChangePassword: false };
    const reopen = (date: string) => w.quiet(() => setOfferExpiry(w.json(`/api/approvals/${id}/expiry`, { offerExpiresOn: date }), w.flow, kaz, id));
    // Still open: the lock stays.
    w.setClock(Date.parse("2026-11-20T00:00:00Z"));
    assert.equal((await reopen("2026-11-28")).status, 200);
    assert.equal((await w.lockOf(id)).fixed, undefined, "an open offer keeps its lock");
    // Expired and reopened: fresh rates and the fixed GBP price now in force.
    w.setClock(Date.parse("2026-12-05T00:00:00Z"));
    w.setSource(fakeSource({ ...FAKE_RATES, USD: "0.8" }, () => Date.parse("2026-12-05T00:00:00Z")));
    assert.equal((await reopen("2026-12-10")).status, 200);
    const lock = await w.lockOf(id);
    assert.deepEqual(lock.fixed?.GBP, { "139900": 120000 }); assert.equal(lock.rates.USD, "0.8");
    // Switched back to live and reopened again: the live rate.
    assert.equal((await w.admin({ action: "set_mode", currency: "GBP", mode: "live" })).status, 200);
    w.setClock(Date.parse("2026-12-15T00:00:00Z"));
    assert.equal((await reopen("2026-12-20")).status, 200);
    const back = await w.lockOf(id);
    assert.equal(back.fixed, undefined); assert.equal(back.perEur.GBP, live().perEur.GBP);
  } finally { await w.proxy.dispose(); }
});
