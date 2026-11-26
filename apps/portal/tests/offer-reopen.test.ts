import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { handleOnboarding } from "../src/server/onboarding";
import type { OnboardingActor } from "../src/server/onboarding";
import { paymentScreen, requestReopen, settingStatement } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { FAKE_RATES, fakeSource } from "../src/server/fx-rates";
import type { LockedRates } from "../src/lib/fx";
import { reopenDeadline } from "../src/lib/letter-fields";
import { countryZone } from "../src/lib/registration";
import { PaymentScreenView, REOPEN_PENDING_TEXT, REOPEN_TERMS, SPEAK_TO_TEAM, speakToTeamHref } from "../src/components/payment-screen";
import { openPortalDb } from "./portal-db";
import { LETTER_SETUP, validAnswers } from "./onboarding-fixtures";

/*
 * Issue #185: the player's one request to reopen an expired offer. The deadline (23:59 tomorrow in the player's country), the 25-minute wait before the scheduled job reopens
 * it (fake clock), and a second request blocked on the screen and in the API.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z");
const KAZ: OnboardingActor = { id: "closer-kaz", email: "kaz@example.test", role: "closer", status: "active", mustChangePassword: false, name: "Kaz Closer" };
const MINUTE = 60_000;
// tsx compiles the design-system sources with the classic JSX runtime, which looks up a global React (see payment-link-ui.test.ts).
Object.assign(globalThis, { React });

test("the reopen deadline is 23:59 tomorrow in the player's country, counted from the reopen, across clock changes", () => {
  const at = (now: string, country: string) => { const found = reopenDeadline(Date.parse(now), countryZone(country)); return [found.date, new Date(found.ms).toISOString()]; };
  assert.deepEqual(at("2026-11-24T10:00:00Z", "US"), ["2026-11-25", "2026-11-26T04:59:00.000Z"], "New York, EST (UTC-5)");
  assert.deepEqual(at("2026-11-25T03:00:00Z", "US"), ["2026-11-25", "2026-11-26T04:59:00.000Z"], "still 24 November in New York: tomorrow is the 25th");
  assert.deepEqual(at("2026-11-24T10:00:00Z", "GB"), ["2026-11-25", "2026-11-25T23:59:00.000Z"], "London, GMT");
  assert.deepEqual(at("2026-11-24T10:00:00Z", "AU"), ["2026-11-25", "2026-11-25T12:59:00.000Z"], "Sydney, AEDT (UTC+11)");
  assert.deepEqual(at("2026-11-24T14:00:00Z", "AU"), ["2026-11-26", "2026-11-26T12:59:00.000Z"], "already 25 November in Sydney");
  assert.deepEqual(at("2026-03-07T15:00:00Z", "US"), ["2026-03-08", "2026-03-09T03:59:00.000Z"], "New York springs forward on 8 March: EDT (UTC-4) at 23:59");
  assert.deepEqual(at("2026-03-28T12:00:00Z", "GB"), ["2026-03-29", "2026-03-29T22:59:00.000Z"], "London springs forward on 29 March: BST (UTC+1)");
  assert.deepEqual(at("2026-04-04T12:00:00Z", "AU"), ["2026-04-05", "2026-04-05T13:59:00.000Z"], "Sydney falls back on 5 April: AEST (UTC+10)");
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
  ]);
  const fx = { ratesNow: () => source.ratesNow() };
  const flow: FlowDeps = { database, files, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock, fx };
  const deps = { database, session: async () => KAZ, newFlow: true, flowDeps: async () => flow, zone: "UTC", now: () => clock, fx };
  const quiet = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
  const form = new FormData();
  form.set("answers", JSON.stringify(validAnswers({ playerEmail: "late@example.test", program: "" })));
  form.set("setup", JSON.stringify({ package: "one_window", windows: "Winter 2027", paymentOption: "full", priceRowId: "pr-kaz-one", offerExpiresOn: "2026-11-25", expiryPreset: "", country: "US", currency: "USD",
    payerName: "Pat Parent", payerEmail: "parent@example.test", payerPhoneCountry: "us", payerWhatsappNational: "202 555 0148", ...LETTER_SETUP }));
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  const saved = await quiet(() => handleOnboarding(new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }), deps));
  assert.equal(saved.status, 200, await saved.clone().text());
  const { id } = await saved.json() as { id: string };
  const account = (await database.prepare("SELECT id FROM account WHERE email = 'late@example.test'").first<{ id: string }>())!;
  await database.prepare("UPDATE account SET status = 'active' WHERE id = ?").bind(account.id).run();
  const player = { id: account.id, role: "player", status: "active" };
  const plan = () => database.prepare("SELECT * FROM payment_plans WHERE submission_id = ?").bind(id).first<Record<string, string | null>>();
  const ask = () => quiet(() => requestReopen(new Request(`${ORIGIN}/api/player/payment/reopen`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test" } }), flow, player));
  const markup = async () => renderToStaticMarkup(createElement(PaymentScreenView, { screen: (await paymentScreen(flow, player))!, embedded: true }));
  const events = async (kind: string) => (await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = ?").bind(id, kind).all<{ detail_json: string }>()).results;
  return { proxy, database, flow, id, player, plan, ask, markup, events, jobs: () => quiet(() => runPaymentJobs(flow)), setClock: (ms: number) => { clock = ms; }, setSource: (next: typeof source) => { source = next; } };
}

test("a request reopens the offer on the first job run 25 minutes later, not before, once, at the same price with fresh rates; a second request is blocked on the screen and in the API", async () => {
  const w = await world();
  try {
    const price = (await w.plan())?.bt_price_minor;
    const expired = Date.parse("2026-11-27T12:00:00Z");
    w.setClock(expired);
    const offered = await w.markup();
    assert.match(offered, /Offer expired/); assert.match(offered, /Your offer expired on 25\/11\/2026/); assert.match(offered, /<s>€[\d,.]+<\/s>/, "the price struck through");
    assert.match(offered, /Request to reopen/); assert.doesNotMatch(offered, /Offer ends in/);
    // Issue #309 (mockup frame 03): the "If reopened" panel and its line, no countdown; "Speak to the team" is hidden with no SUPPORT_WHATSAPP and no Messages (this flow has neither).
    assert.ok(offered.includes(`<span class="ds-result__terms-label">${REOPEN_TERMS.label}</span><strong class="ds-result__terms-value">${REOPEN_TERMS.value}</strong>`), "the If reopened panel");
    assert.ok(offered.includes(`<p class="ds-result__terms-note">${REOPEN_TERMS.note}</p>`));
    assert.doesNotMatch(offered, /ds-flip|role="timer"/, "no countdown on Released");
    assert.doesNotMatch(offered, new RegExp(SPEAK_TO_TEAM), "no support contact and no Messages: no Speak to the team");
    const screen = (await paymentScreen(w.flow, w.player))!;
    const withWhatsapp = renderToStaticMarkup(createElement(PaymentScreenView, { screen: { ...screen, help: { ...screen.help, whatsappUrl: "https://wa.me/447700900000" } }, embedded: true }));
    assert.match(withWhatsapp, /Request to reopen<\/button><\/div><a class="btn btn-secondary" href="https:\/\/wa\.me\/447700900000" target="_blank" rel="noopener noreferrer">Speak to the team<\/a><\/div>/, "outlined, under Request to reopen, to the support WhatsApp");
    assert.equal((withWhatsapp.match(/class="btn btn-primary/g) ?? []).length, 1, "Request to reopen stays the one primary");
    const withMessages = renderToStaticMarkup(createElement(PaymentScreenView, { screen, embedded: true, canMessage: true }));
    assert.match(withMessages, /<a class="btn btn-secondary" href="\/player\/messages">Speak to the team<\/a>/, "no WhatsApp: the player's Messages");
    assert.equal(speakToTeamHref("https://wa.me/1", true), "https://wa.me/1", "WhatsApp first");
    assert.equal(speakToTeamHref(null, true), "/player/messages");
    assert.equal(speakToTeamHref(null, false), null);

    const asked = await w.ask();
    assert.equal(asked.status, 200);
    assert.equal((await w.plan())?.reopen_requested_at, new Date(expired).toISOString());
    assert.equal((await w.events("offer_reopen_requested")).length, 1);
    assert.equal((await w.ask()).status, 409, "a repeat request is refused");
    const pending = await w.markup();
    assert.ok(pending.includes(REOPEN_PENDING_TEXT.replace("'", "&#x27;")), "the pending message");
    assert.doesNotMatch(pending, /Request to reopen/); assert.doesNotMatch(pending, /Offer ends in/);
    assert.ok(pending.includes(REOPEN_TERMS.value), "issue #309: the panel stays while the request waits");

    // Fake clock: 24 minutes is too early; the first run at 25 minutes reopens. The job takes fresh rates for this USD offer.
    w.setSource(fakeSource({ ...FAKE_RATES, USD: "0.8" }, () => expired + 25 * MINUTE));
    w.setClock(expired + 24 * MINUTE);
    assert.equal((await w.jobs()).reopens, 0);
    assert.equal((await w.plan())?.reopened_at, null);
    w.setClock(expired + 25 * MINUTE);
    assert.equal((await w.jobs()).reopens, 1);
    w.setClock(expired + 40 * MINUTE);
    assert.equal((await w.jobs()).reopens, 0, "a second run does not reopen again");
    const reopened = await w.plan();
    assert.equal(reopened?.reopened_at, new Date(expired + 25 * MINUTE).toISOString());
    assert.equal(reopened?.offer_deadline_at, "2026-11-29T04:59:00.000Z", "23:59 on 28 November in New York");
    assert.equal(reopened?.offer_zone, "America/New_York"); assert.equal(reopened?.bt_price_minor, price, "the same price");
    assert.equal((JSON.parse(String(reopened?.fx_rates_json)) as LockedRates).rates.USD, "0.8", "fresh rates");
    const done = await w.events("offer_reopened");
    assert.equal(done.length, 1);
    assert.deepEqual((({ trigger, deadlineAt, zone }) => ({ trigger, deadlineAt, zone }))(JSON.parse(done[0].detail_json)), { trigger: "player_request", deadlineAt: "2026-11-29T04:59:00.000Z", zone: "America/New_York" });
    const open = await w.markup();
    assert.match(open, /Offer ends in/); assert.doesNotMatch(open, /Offer expired/);
    assert.ok(await w.database.prepare("SELECT 1 FROM notifications WHERE account_id = ? AND title = 'Your offer is open again'").bind(w.player.id).first(), "the in-app notice");

    // It expires again: the one reopen is used.
    w.setClock(Date.parse("2026-11-30T12:00:00Z"));
    const used = await w.markup();
    assert.match(used, /Speak with your closer/); assert.doesNotMatch(used, /Request to reopen/);
    assert.ok(!used.includes("ds-result__terms"), "issue #309: the one reopen is used: no If reopened panel");
    const refused = await w.ask();
    assert.equal(refused.status, 409); assert.match(((await refused.json()) as { error: string }).error, /Speak with your closer/);
    assert.equal((await w.events("offer_reopen_requested")).length, 1);
  } finally { await w.proxy.dispose(); }
});
