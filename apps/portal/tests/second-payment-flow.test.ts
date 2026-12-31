import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PaymentScreenView } from "../src/components/payment-screen";
import { onboardingManual } from "../src/data/manual/onboarding";
import { TERMS_VERSION } from "../src/lib/payment-plan";
import { paymentFacts } from "../src/server/ghl-payment-writes";
import { agreementView, loadPlan, planReview } from "../src/server/payment-flow";
import { seedPlayerSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { secondPaymentWaiting } from "../src/server/second-payment";
import { balanceView } from "../src/server/shortlist";
import { SUB, CONTACT, ACCOUNT, ADMIN, START, OVERDUE_SUBJECT, at, run, world } from "./second-payment-world";

/* Issues #758, #777 and #908, end to end: the rules. The races and the one-message-a-day limit are in second-payment-races.test.ts. */

// tsx compiles the design-system sources with the classic JSX runtime, which looks up a global React.
Object.assign(globalThis, { React });
/** The criteria's plan: the first payment received and recorded on 1 December 2026. */
const DECEMBER = { newPlan: true, video: "player_review", fundsOn: "2026-12-01", fundsRecordedAt: "2026-12-01T15:00:00Z" } as const;
type World = Awaited<ReturnType<typeof world>>;
const using = async (options: Parameters<typeof world>[0], work: (s: World) => Promise<void>) => { const s = await world(options); try { await work(s); } finally { await s.proxy.dispose(); } };
const reviewDue = async (s: World, day: string) => (await planReview(s.database, SUB, { id: "lore", reviewer: true }, { zone: "UTC", nowMs: at(day) }))?.second?.dueOn;
const overdueMails = (s: World) => s.sent.filter(mail => OVERDUE_SUBJECT.test(mail.subject)).map(mail => mail.to).sort();

test("#908 AC7 to AC10: paid on 1 December, due on 12 January 2027 on every screen and in GHL, before and after the video's approval", () => using(DECEMBER, async s => {
  s.setDay("2026-12-05");
  const before = await s.screen();
  assert.equal(before.second, null, "the card waits for the video");
  assert.equal(before.split?.secondText, "€1,250.00 by 12/01/2027");
  assert.match(renderToStaticMarkup(createElement(PaymentScreenView, { screen: before, playerName: "Pay" })), /Second payment.*€1,250\.00 by 12\/01\/2027/, "the payment screen names the date without the card");
  assert.equal(await reviewDue(s, "2026-12-05"), "2027-01-12");
  assert.equal(paymentFacts((await loadPlan(s.database, SUB))!, 1, 125000, "2026-12-01").nextDueOn, "2027-01-12");
  const balance = await balanceView(s.flow, ACCOUNT);
  assert.deepEqual([balance.canSet, balance.agreedOn], [false, "2027-01-12"], "the player is not asked for a settle date");

  s.setDay("2026-12-10");
  await s.approve();
  const after = await s.screen();
  assert.equal(after.second?.dueText, "€1,250.00 due on 12/01/2027");
  assert.equal(after.second?.canUpload, true);
  assert.ok(after.second!.banks.length, "bank details");
  assert.equal(await reviewDue(s, "2026-12-10"), "2027-01-12");
  assert.equal(await secondPaymentWaiting(s.database, ACCOUNT), true, "the payment step follows the YouTube link");
}));

test("#908 AC16 to AC18: reminders on 5 and 11 January only, then the overdue email and flag on 13 January; no staff task", () => using(DECEMBER, async s => {
  s.setDay("2026-12-10");
  await s.approve();
  assert.deepEqual(await s.daily("2026-12-10", "2026-12-20"), [], "none every 3 days after the video");
  assert.deepEqual(await s.daily("2027-01-03", "2027-01-12"), ["2027-01-05", "2027-01-11"]);
  for (const mail of s.reminders()) { assert.match(mail.subject, /is due 12\/01\/2027$/); assert.match(mail.text, /due on 12\/01\/2027/); }
  assert.deepEqual(overdueMails(s), []);
  assert.deepEqual(await s.daily("2027-01-13", "2027-01-20"), []);
  assert.deepEqual(overdueMails(s), ["pay-funds-received-split@example.test", "payer@example.test"]);
  assert.ok(await s.database.prepare("SELECT 1 FROM admin_flags WHERE submission_id = ? AND kind = 'second_payment_overdue' AND resolved_at IS NULL").bind(SUB).first());
  assert.deepEqual(await s.daily("2027-02-09", "2027-02-10"), [], "28 days late");
  assert.ok(await s.flagDetails());
  assert.deepEqual(await s.taskStates(), []);
}));

test("a waiting proof and the switch stop the reminders; a rejected proof shows its reason", () => using({ newPlan: true, video: "player_review" }, async s => {
  await s.approve();
  await s.uploadProof("p2", "2026-11-20T08:00:00Z");
  assert.deepEqual(await s.daily("2026-11-21", "2026-11-22"), [], "a proof is waiting");
  assert.equal((await s.act({ action: "reject_proof", paymentId: "p2", reason: "The image cannot be read." })).status, 200);
  assert.deepEqual(await s.daily("2026-11-22", "2026-11-23"), ["2026-11-23"], "the rejection email on the 22nd, then the reminder");
  assert.equal((await s.screen()).second?.rejection, "The image cannot be read.");
  assert.equal((await s.act({ action: "second_reminders", on: false })).status, 200);
  assert.deepEqual(await s.daily("2026-11-27", "2026-11-27"), [], "turned off for this player");
  assert.equal((await s.act({ action: "second_reminders", on: false })).status, 409);
  assert.equal((await s.act({ action: "second_reminders", on: true })).status, 200);
  assert.deepEqual(await s.daily("2026-11-27", "2026-11-27"), ["2026-11-27"]);
}));

for (const plan of ["newPlan", "pick"] as const) test(`#908 AC11: a stored date stays through the approval on the screen, the review and the reminders (${plan})`, () => using({ [plan]: true, agreedOn: "2026-12-20", video: "player_review" }, async s => {
  await s.approve();
  assert.ok((await s.extras())?.video_approved_at);
  assert.equal((await s.screen()).second?.dueText, "€1,250.00 due on 20/12/2026");
  assert.equal(await reviewDue(s, START), "2026-12-20");
  assert.deepEqual(await s.daily("2026-11-27", "2026-11-28"), [], "not the 6-week date, 28 November");
  assert.deepEqual(await s.daily("2026-12-12", "2026-12-24"), ["2026-12-13", "2026-12-19"]);
}));

test("#908 AC11: a funds reviewer sets the date with a reason, others cannot; it moves the reminders and no approval moves it", () => using({ newPlan: true, video: "player_review" }, async s => {
  const set = { action: "set_second_date", date: "2026-12-20", reason: "Agreed with the payer on the phone" };
  assert.equal((await s.act(set, ADMIN)).status, 403);
  assert.equal((await s.act({ ...set, reason: " " })).status, 400);
  assert.equal((await s.act({ ...set, date: START })).status, 400, "not today or earlier");
  assert.equal((await s.act(set)).status, 200);
  const event = await s.database.prepare("SELECT detail_json, actor_user_id FROM plan_events WHERE submission_id = ? AND kind = 'second_date_set'").bind(SUB).first<{ detail_json: string; actor_user_id: string }>();
  assert.equal(event?.actor_user_id, "lore");
  assert.match(event!.detail_json, /Agreed with the payer on the phone/);
  const notice = await s.database.prepare("SELECT title, body FROM notifications WHERE account_id = ? AND kind = 'payment_due_date'").bind(ACCOUNT).first<{ title: string; body: string }>();
  assert.deepEqual(notice, { title: "Your second payment date is set", body: "Your second payment is due on 20/12/2026." });
  assert.equal((await s.screen()).second?.dueText, "€1,250.00 due on 20/12/2026", "the set date shows the card");
  s.setDay("2026-12-10");
  await s.approve();
  assert.equal((await s.screen()).second?.dueText, "€1,250.00 due on 20/12/2026");
  assert.deepEqual(await s.daily("2026-12-10", "2026-12-23"), ["2026-12-13", "2026-12-19"]);
}));

test("#777: an older Split whose payer never picked a date keeps its rule: 7 days after the video approval, and no date picker is promised", () => using({ oldRule: "older", pick: true, video: "player_review" }, async s => {
  assert.equal((await s.screen()).split?.secondText, "€1,250.00 due 7 days after you approve your highlight video");
  await s.approve();
  const screen = await s.screen();
  assert.deepEqual([screen.second?.dueText, screen.second?.canUpload, screen.second?.overdue], ["€1,250.00 due on 25/11/2026", true, false]);
}));

test("staff tasks left from before #908: a known date closes \"Agree a payment date\", also while a deposit waits; the paid balance closes \"Call the payer\"", () => using({ newPlan: true, agreedOn: "2026-12-20" }, async s => {
  const task = (id: string, kind: string, deposit: string | null = null) => s.database.prepare("INSERT INTO payment_tasks(id, kind, submission_id, seq, status, deposit_id, created_at) VALUES (?, ?, ?, 2, 'open', ?, '2026-11-17T11:00:00Z')").bind(id, kind, SUB, deposit).run();
  await task("t-date", "second_date"); await task("t-call", "call_payer"); await task("t-dep", "not_due", "dep-1");
  await s.jobs();
  assert.deepEqual(await s.taskStates(), [["second_date", "done", "date_set"], ["call_payer", "open", null], ["not_due", "open", null]]);
  assert.equal((await s.act({ action: "record_payment", seq: 2, method: "bank_transfer", amount: "1250.00", receivedOn: START })).status, 200);
  await s.jobs();
  assert.deepEqual((await s.taskStates())[1], ["call_payer", "done", "balance_paid"]);
}));

test("#777: an approval counts for the player's own plans only, not for another player with the same GHL contact", () => using({ pick: true, video: "player_review" }, async s => {
  const other = "funds_received" as const;
  await run(s.database, seedPlayerSql(other, { passwordHash: "hash", now: new Date(at(START)).toISOString(), offerExpiresOn: "2026-11-25" }));
  await s.database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = ? WHERE id = ?").bind(CONTACT, seedSubmissionId(other)).run();
  await s.approve();
  const { results } = await s.database.prepare("SELECT submission_id FROM payment_plan_extras WHERE video_approved_at IS NOT NULL").all<{ submission_id: string }>();
  assert.deepEqual(results.map(row => row.submission_id), [SUB]);
}));

test("#908 AC14, AC15: the Player Agreement keeps the Terms version the player accepted; a letter issued now names the new one", () => using({ newPlan: true }, async s => {
  const OLD = "terms-of-service-2.0-2026-11-23";
  const letter = (termsVersion: string) => s.database.prepare("UPDATE payment_plans SET terms_version = ?, letter_snapshot_json = ? WHERE submission_id = ?").bind(OLD, JSON.stringify({ termsVersion }), SUB).run();
  await letter(OLD);
  const old = await agreementView(s.database, ACCOUNT);
  assert.deepEqual([old?.termsVersion, old?.acceptedVersion], [OLD, OLD]);
  await letter(TERMS_VERSION);
  const now = await agreementView(s.database, ACCOUNT);
  assert.deepEqual([now?.termsVersion, now?.acceptedVersion], ["terms-of-service-2.1-2026-12-31", OLD]);
}));

test("#908 AC19: the staff manual says 6 weeks from the first payment, with the two reminders", () => {
  const text = JSON.stringify(onboardingManual);
  assert.match(text, /the second payment is due within 6 weeks of the first payment\. The payer gets a reminder 7 days before the due date and 1 day before it\./);
  assert.doesNotMatch(text, /7 days after the player approves|every 3 days/);
});
