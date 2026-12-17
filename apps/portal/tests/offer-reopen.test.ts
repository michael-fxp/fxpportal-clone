import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { handleOnboarding } from "../src/server/onboarding";
import type { OnboardingActor } from "../src/server/onboarding";
import { evidenceRows, paymentScreen, requestReopen, setOfferExpiry, settingStatement } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { runPaymentJobs } from "../src/server/payment-flow-jobs";
import { FAKE_RATES, fakeSource } from "../src/server/fx-rates";
import type { LockedRates } from "../src/lib/fx";
import { reopenDeadline } from "../src/lib/letter-fields";
import { FLAG_BODY, FLAG_TITLE, OFFER_ENDED_SUBJECT, OFFER_REOPENED_SUBJECT, staffFlagMail } from "../src/lib/payment-flow-mail";
import { countryZone } from "../src/lib/registration";
import { PaymentScreenView, RELEASED_EYEBROW, RELEASED_TITLE, REOPEN_HOLD, REOPEN_PENDING_TEXT, REOPEN_TERMS, SPEAK_TO_TEAM } from "../src/components/payment-screen";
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
  const sent: { to: string; subject: string; text: string }[] = [];
  const flow: FlowDeps = { database, files, mailer: async mail => { sent.push({ to: mail.to, subject: mail.subject, text: mail.text }); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock, fx };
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
  const markup = async (messaging = false) => renderToStaticMarkup(createElement(PaymentScreenView, { screen: (await paymentScreen(flow, player))!, embedded: true, messaging }));
  const events = async (kind: string) => (await database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = ?").bind(id, kind).all<{ detail_json: string }>()).results;
  const setExpiry = (offerExpiresOn: string, offerExpiresTime?: string, offerZone?: string) => quiet(() => setOfferExpiry(new Request(`${ORIGIN}/api/approvals/${id}/expiry`, { method: "POST",
    body: JSON.stringify({ offerExpiresOn, offerExpiresTime, offerZone }), headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" } }), flow, KAZ, id));
  return { proxy, database, flow, id, player, plan, ask, markup, events, sent, setExpiry, jobs: () => quiet(() => runPaymentJobs(flow)), setClock: (ms: number) => { clock = ms; }, setSource: (next: typeof source) => { source = next; } };
}

test("a request reopens the offer on the first job run 25 minutes later, not before, once, at the same price with fresh rates; a second request is blocked on the screen and in the API", async () => {
  const w = await world();
  try {
    const price = (await w.plan())?.bt_price_minor;
    const expired = Date.parse("2026-11-27T12:00:00Z");
    w.setClock(expired);
    const offered = await w.markup();
    assert.ok(offered.includes(RELEASED_EYEBROW) && offered.includes(`>${RELEASED_TITLE}</h1>`), "screen 03 Released: the eyebrow and the title"); assert.match(offered, /Your offer expired on 25\/11\/2026/); assert.match(offered, /<s>€[\d,.]+<\/s>/, "the price struck through");
    assert.match(offered, /Request to reopen/); assert.doesNotMatch(offered, /Offer ends in/);
    // Issue #309 (screen 03): the "If reopened" panel and its line, with the fixed 24:00:00 in red flip tiles: nothing counts down until a reopen is approved.
    // Issue #364: "Speak to the team" is the onboarding email (the player has not paid), never WhatsApp.
    assert.ok(offered.includes(`<span class="ds-terms-panel__label">${REOPEN_TERMS.label}</span><strong class="ds-terms-panel__value">${REOPEN_TERMS.value}</strong>`), "the If reopened panel");
    assert.ok(offered.includes(`<p class="ds-terms-panel__note">${REOPEN_TERMS.note}</p>`));
    assert.ok(offered.includes(`role="img" aria-label="${REOPEN_HOLD.label}"`), "the hold shown as a still flip time");
    assert.equal([...offered.matchAll(/class="ds-flip__digit">(\d)</g)].map(match => match[1]).join(""), REOPEN_HOLD.value.replace(/:/g, ""), "24:00:00");
    assert.doesNotMatch(offered, /role="timer"|aria-live/, "no running countdown on Released");
    assert.match(offered, new RegExp(`Request to reopen</button>(?:</div>)*<a class="btn btn-secondary" href="mailto:onboarding@futxperform\\.com">${SPEAK_TO_TEAM}</a>`), "outlined, under Request to reopen, to the onboarding email");
    assert.equal((offered.match(/class="btn btn-primary/g) ?? []).length, 1, "Request to reopen stays the one primary");
    assert.doesNotMatch(offered, /wa\.me|whatsapp/i, "no WhatsApp");
    // Issue #438: the same screen with `support_messaging` on opens the player's team thread, from the Released screen (the table of every viewer and state is in support-target.test.ts).
    const messaging = await w.markup(true);
    assert.match(messaging, new RegExp(`<a class="btn btn-secondary" href="/player/messages/team\\?from=released">${SPEAK_TO_TEAM}</a>`), "Speak to the team opens the thread, with the screen it came from");
    assert.doesNotMatch(messaging, /mailto:/, "no support mailto left on the screen");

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
    assert.match(open, /Offer ends in/); assert.doesNotMatch(open, /Offer expired/); assert.ok(!open.includes(RELEASED_TITLE) && !open.includes("ds-terms-panel"), "screen 03 is gone once reopened");
    assert.ok(await w.database.prepare("SELECT 1 FROM notifications WHERE account_id = ? AND title = 'Your offer is open again'").bind(w.player.id).first(), "the in-app notice");

    // It expires again: the one reopen is used.
    w.setClock(Date.parse("2026-11-30T12:00:00Z"));
    const used = await w.markup();
    assert.match(used, /Speak with your closer/); assert.doesNotMatch(used, /Request to reopen/);
    assert.ok(!used.includes("ds-terms-panel") && !used.includes("ds-flip"), "issue #309: the one reopen is used: no If reopened panel");
    const refused = await w.ask();
    assert.equal(refused.status, 409); assert.match(((await refused.json()) as { error: string }).error, /Speak with your closer/);
    assert.equal((await w.events("offer_reopen_requested")).length, 1);
  } finally { await w.proxy.dispose(); }
});

test("issue #621: the reopen deadline and emails 25 and 26 use the stored offer zone staff corrected, not the country's zone", async () => {
  const w = await world();
  try {
    // A US player (New York by country) whom staff corrected to Los Angeles on the letter setup.
    await w.database.prepare("UPDATE payment_plans SET offer_zone = 'America/Los_Angeles' WHERE submission_id = ?").bind(w.id).run();
    const expired = Date.parse("2026-11-27T12:00:00Z");
    await w.jobs(); // the first run sets the launch time of email 25 (no backfill of older deadlines)
    w.setClock(Date.parse("2026-11-26T06:00:00Z"));
    await w.jobs();
    w.setClock(expired);
    const ended = w.sent.filter(mail => mail.subject === OFFER_ENDED_SUBJECT && mail.to === "parent@example.test");
    assert.equal(ended.length, 1);
    assert.match(ended[0].text, /\(Los Angeles\)/, "email 25 names the corrected zone's city");
    assert.doesNotMatch(ended[0].text, /New York/);
    assert.equal((await w.ask()).status, 200);
    w.setClock(expired + 25 * MINUTE);
    assert.equal((await w.jobs()).reopens, 1);
    const reopened = await w.plan();
    assert.equal(reopened?.offer_zone, "America/Los_Angeles", "the corrected zone is kept");
    assert.equal(reopened?.offer_deadline_at, "2026-11-29T07:59:00.000Z", "23:59 on 28 November in Los Angeles, not New York");
    const mails = w.sent.filter(mail => mail.subject === OFFER_REOPENED_SUBJECT);
    assert.ok(mails.length >= 2, "email 26 to the player and the payer");
    for (const mail of mails) {
      assert.match(mail.text, /28\/11\/2026, 23:59/, mail.text);
      if (mail.to === "parent@example.test") { assert.match(mail.text, /\(Los Angeles\)/); assert.doesNotMatch(mail.text, /New York/); }
    }
  } finally { await w.proxy.dispose(); }
});

/*
 * Issue #447 (R2 section 12): the reopened offer ends unpaid: one notice and one email to the closer and each active funds approver, once per deadline, never on the first expiry
 * and never after a proof. The "Your offer is open again" notice reads "New York time" and DD/MM/YYYY (R2 section 4).
 */
const SECOND_TITLE = "Offer ended a second time: Test Player";
async function reopened(w: Awaited<ReturnType<typeof world>>) {
  assert.equal((await w.jobs()).secondExpiryFlags, 0, "a run before the first deadline (the flag's launch)");
  const expired = Date.parse("2026-11-27T12:00:00Z");
  w.setClock(expired);
  assert.equal((await w.jobs()).secondExpiryFlags, 0, "the first expiry: the reopen is still available, no staff notice");
  assert.equal((await w.ask()).status, 200);
  w.setClock(expired + 25 * MINUTE);
  assert.equal((await w.jobs()).reopens, 1);
  assert.equal((await w.events("flag_raised")).filter(row => row.detail_json.includes("second_expiry")).length, 0, "no flag on the first expiry or the reopen");
}
const flagNotices = (w: Awaited<ReturnType<typeof world>>) => w.database.prepare("SELECT account_id, title, body, href FROM notifications WHERE kind = 'payment_flag_second_expiry' ORDER BY account_id")
  .all<{ account_id: string; title: string; body: string; href: string }>().then(result => result.results);

test("issue #447: the reopened offer ends unpaid: one notice and one email to the closer and the funds approver, once; a new date then a later expiry flags again", async () => {
  const w = await world();
  try {
    await reopened(w);
    const notice = await w.database.prepare("SELECT body FROM notifications WHERE account_id = ? AND title = 'Your offer is open again'").bind(w.player.id).first<{ body: string }>();
    assert.equal(notice?.body, "Your offer is now open until 28/11/2026, 23:59 New York time.", "zone label and DD/MM/YYYY");
    assert.doesNotMatch(notice!.body, /America\/New_York|November/);

    w.setClock(Date.parse("2026-11-29T04:58:00Z"));
    assert.equal((await w.jobs()).secondExpiryFlags, 0, "not before the second deadline");
    w.sent.length = 0;
    w.setClock(Date.parse("2026-11-29T05:00:00Z"));
    assert.equal((await w.jobs()).secondExpiryFlags, 1);
    w.setClock(Date.parse("2026-11-29T06:00:00Z"));
    assert.equal((await w.jobs()).secondExpiryFlags, 0, "once per deadline");
    const notices = await flagNotices(w);
    assert.deepEqual(notices.map(row => row.account_id), ["closer-kaz", "lore"], "the closer and the funds approver");
    for (const row of notices) {
      assert.equal(row.title, SECOND_TITLE);
      assert.equal(row.body, FLAG_BODY.second_expiry);
      assert.equal(row.href, `/approvals/${w.id}`);
    }
    const flagged = w.sent.filter(mail => mail.subject.includes("Offer ended a second time"));
    assert.deepEqual(flagged.map(mail => mail.to).sort(), ["kaz@example.test", "lore@example.test"], "one email each");
    const raised = (await w.events("flag_raised")).map(row => JSON.parse(row.detail_json) as Record<string, unknown>).filter(row => row.kind === "second_expiry");
    assert.equal(raised.length, 1);
    assert.equal(raised[0].kind, "second_expiry"); assert.equal(raised[0].audience, "closer_and_funds_reviewers"); assert.equal(raised[0].recipients, 2);
    assert.equal(raised[0].summary, "Offer ended a second time. Notice and email to kaz@example.test (closer), lore@example.test (funds approver).");
    const evidence = (await evidenceRows(w.database, w.id))!.filter(row => row.kind === "flag_raised" && row.detail.includes("second_expiry"));
    assert.equal(evidence.length, 1); assert.match(evidence[0].detail, /kaz@example\.test \(closer\)/); assert.match(evidence[0].detail, /lore@example\.test \(funds approver\)/);

    // Staff set a new expiry date; the later expiry gets its own flag (keyed by the deadline).
    const set = await w.setExpiry("2026-12-02", "18:00", "America/New_York");
    assert.equal(set.status, 200, await set.clone().text());
    w.setClock(Date.parse("2026-12-02T22:00:00Z"));
    assert.equal((await w.jobs()).secondExpiryFlags, 0, "the new deadline is still open");
    w.setClock(Date.parse("2026-12-02T23:01:00Z"));
    assert.equal((await w.jobs()).secondExpiryFlags, 1, "a new deadline, its own flag");
    assert.equal((await w.jobs()).secondExpiryFlags, 0);
    assert.equal((await flagNotices(w)).length, 4);
    assert.equal((await w.events("flag_raised")).filter(row => row.detail_json.includes("second_expiry")).length, 2);
  } finally { await w.proxy.dispose(); }
});

test("issue #447: a proof uploaded before the second deadline: no second-expiry flag", async () => {
  const w = await world();
  try {
    await reopened(w);
    await w.database.prepare("INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, created_at) VALUES ('proof-1', ?, 1, ?, ?)").bind(w.id, "2026-11-28T10:00:00.000Z", "2026-11-28T10:00:00.000Z").run();
    w.setClock(Date.parse("2026-11-29T05:00:00Z"));
    assert.equal((await w.jobs()).secondExpiryFlags, 0);
    assert.equal((await flagNotices(w)).length, 0);
    assert.equal((await w.events("flag_raised")).filter(row => row.detail_json.includes("second_expiry")).length, 0);
  } finally { await w.proxy.dispose(); }
});

test("issue #447: the second-expiry flag text and email", () => {
  assert.equal(FLAG_TITLE.second_expiry("Test Player"), SECOND_TITLE);
  assert.equal(FLAG_BODY.second_expiry, "The reopened offer ended with no payment. The player cannot reopen it again. Contact the player, or set a new expiry date on the registration.");
  const mail = staffFlagMail({ to: "kaz@example.test", kind: "second_expiry", playerName: "Test Player", reviewUrl: `${ORIGIN}/approvals/sub-1` });
  assert.equal(mail.subject, SECOND_TITLE);
  assert.ok(mail.html.includes(FLAG_BODY.second_expiry)); assert.ok(mail.text.includes(FLAG_BODY.second_expiry));
  assert.ok(mail.html.includes(`${ORIGIN}/approvals/sub-1`)); assert.match(mail.text, /Open the registration/);
});
