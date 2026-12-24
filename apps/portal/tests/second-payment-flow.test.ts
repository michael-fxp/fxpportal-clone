import assert from "node:assert/strict";
import test from "node:test";
import { seedPlayerSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { paymentTaskAction } from "../src/server/payment-tasks";
import { secondPaymentWaiting } from "../src/server/second-payment";
import { balanceView } from "../src/server/shortlist";
import { seedVideoSql } from "../src/server/videos";
import { SUB, CONTACT, ACCOUNT, REVIEWER, ADMIN, START, at, run, quietly, post, world } from "./second-payment-world";

/* Issues #758 and #777, end to end: the rules. The races and the one-message-a-day limit are in second-payment-races.test.ts. */

test("AC1, AC2, AC3: no card before the video; the approval sets the date 7 days later, shows the card with the upload and starts the reminders without a YouTube link", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    const before = await s.screen();
    assert.equal(before.second, null);
    assert.equal(before.split?.secondText, "€1,250.00 due 7 days after you approve your highlight video");
    await s.jobs();
    assert.equal(s.reminders().length, 0);
    assert.equal(await secondPaymentWaiting(s.database, ACCOUNT), false);
    assert.equal((await balanceView(s.flow, ACCOUNT)).canSet, false, "the player is not asked for a settle date either");

    await s.approve();
    const after = await s.screen();
    assert.equal(after.second?.dueText, "€1,250.00 due on 25/11/2026");
    assert.equal(after.second?.canUpload, true);
    assert.ok(after.second!.banks.length, "bank details");
    assert.equal(await secondPaymentWaiting(s.database, ACCOUNT), true, "the payment step follows the YouTube link");
    assert.deepEqual(await s.daily("2026-11-18", "2026-11-21"), ["2026-11-21"]);
    assert.match(s.reminders()[0].subject, /is due 25\/11\/2026$/);
  } finally { await s.proxy.dispose(); }
});

test("AC4, AC5, AC6: every 3 days, paused by a waiting proof and by the switch, 10 at most, then one task to call the payer that moves into the 28-day overdue flag", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    await s.approve();
    assert.deepEqual(await s.daily("2026-11-19", "2026-11-24"), ["2026-11-21", "2026-11-24"]);

    await s.database.prepare("INSERT INTO plan_payments (id, submission_id, seq, uploaded_at, created_at) VALUES ('p2', ?, 2, ?, ?)").bind(SUB, "2026-11-25T08:00:00Z", "2026-11-25T08:00:00Z").run();
    assert.deepEqual(await s.daily("2026-11-25", "2026-11-28"), [], "a proof is waiting");
    assert.equal((await s.act({ action: "reject_proof", paymentId: "p2", reason: "The image cannot be read." })).status, 200);
    assert.deepEqual(await s.daily("2026-11-28", "2026-11-30"), ["2026-11-30"], "the rejection email on the 28th, the deferred 8.2 on the 29th, then the reminder");
    assert.match(s.reminders().at(-1)!.subject, /was due 25\/11\/2026$/);
    assert.equal((await s.screen()).second?.rejection, "The image cannot be read.");

    assert.equal((await s.act({ action: "second_reminders", on: false })).status, 200);
    assert.deepEqual(await s.daily("2026-12-01", "2026-12-03"), [], "turned off for this player");
    assert.equal((await s.act({ action: "second_reminders", on: false })).status, 409);
    assert.equal((await s.act({ action: "second_reminders", on: true })).status, 200);
    assert.deepEqual(await s.daily("2026-12-04", "2026-12-19"), ["2026-12-04", "2026-12-07", "2026-12-10", "2026-12-13", "2026-12-16"], "none 28 days after the first, 21 November");
    assert.deepEqual((await s.tasks()).map(task => [task.kind, task.status]), [["call_payer", "open"]]);
    // The program pauses 28 days after the due date: its flag takes the call with it.
    assert.deepEqual(await s.daily("2026-12-20", "2026-12-26"), []);
    assert.match((await s.flagDetails())!, /"next_step":"Call the payer"/);
    assert.deepEqual((await s.tasks()).map(task => [task.kind, task.status, task.outcome]), [["call_payer", "done", "flagged"]]);
  } finally { await s.proxy.dispose(); }
});

test("AC6: with the 28-day overdue flag already open, the call goes into it and no open task is added", async () => {
  const s = await world({ agreedOn: "2026-11-01", video: "player_review" });
  try {
    await s.approve();
    assert.deepEqual(await s.daily("2026-11-18", "2026-12-05"), ["2026-11-21", "2026-11-24", "2026-11-27"], "the program pauses on 29 November");
    assert.match((await s.flagDetails())!, /"next_step":"Call the payer"/);
    assert.deepEqual((await s.tasks()).map(task => [task.kind, task.status, task.outcome]), [["call_payer", "done", "flagged"]]);
  } finally { await s.proxy.dispose(); }
});

test("AC7: a video approved before this release gets no 3-day reminder, and new footage approved later does not start them", async () => {
  const s = await world({ agreedOn: "2026-11-30", video: "done" });
  try {
    await s.database.exec(seedVideoSql({ statuses: ["player_review"], contactId: CONTACT, suffix: "u", playerName: "Pay Split", editorId: "ed" }).replaceAll("\n", " "));
    await s.database.prepare("UPDATE player_videos SET is_update = 1, created_at = '2030-01-01T00:00:00Z' WHERE id = 'seed-u-player_review'").run();
    await s.approve();
    assert.equal((await s.extras())?.video_approved_at ?? null, null);
    assert.deepEqual(await s.daily("2026-11-18", "2026-12-12"), ["2026-11-23", "2026-11-29"], "only the 7-day and 1-day reminders of the agreed date");
  } finally { await s.proxy.dispose(); }
});

test("AC8: an agreed date stays through the approval and no 3-day reminder goes before it", async () => {
  const s = await world({ agreedOn: "2026-11-30", video: "player_review" });
  try {
    await s.approve();
    assert.ok((await s.extras())?.video_approved_at);
    assert.equal((await s.screen()).second?.dueText, "€1,250.00 due on 30/11/2026");
    assert.deepEqual(await s.daily("2026-11-18", "2026-12-06"), ["2026-11-23", "2026-11-29", "2026-12-03", "2026-12-06"]);
  } finally { await s.proxy.dispose(); }
});

test("AC10, AC11: 6 weeks with no video and no date opens one task; a funds reviewer sets the date with a reason, others cannot, and a later approval does not move it", async () => {
  const s = await world({ newPlan: true, video: "player_review" });
  try {
    assert.deepEqual(await s.daily("2026-12-01", "2026-12-08"), []);
    assert.deepEqual((await s.tasks()).map(task => [task.kind, task.status]), [["second_date", "open"]], "from 6 December, once");

    const set = { action: "set_second_date", date: "2026-12-20", reason: "Agreed with the payer on the phone" };
    assert.equal((await s.act(set, ADMIN)).status, 403);
    assert.equal((await s.act({ ...set, reason: " " })).status, 400);
    assert.equal((await s.act({ ...set, date: "2026-12-08" })).status, 400, "not today or earlier");
    assert.equal((await s.act(set)).status, 200);
    assert.deepEqual((await s.tasks()).map(task => [task.status, task.outcome]), [["done", "date_set"]]);
    const event = await s.database.prepare("SELECT detail_json, actor_user_id FROM plan_events WHERE submission_id = ? AND kind = 'second_date_set'").bind(SUB).first<{ detail_json: string; actor_user_id: string }>();
    assert.equal(event?.actor_user_id, "lore");
    assert.match(event!.detail_json, /Agreed with the payer on the phone/);
    const notice = await s.database.prepare("SELECT title, body FROM notifications WHERE account_id = ? AND kind = 'payment_due_date'").bind(ACCOUNT).first<{ title: string; body: string }>();
    assert.deepEqual(notice, { title: "Your second payment date is set", body: "Your second payment is due on 20/12/2026." });
    assert.equal((await s.screen()).second?.dueText, "€1,250.00 due on 20/12/2026", "the set date shows the card");

    s.setDay("2026-12-10");
    await s.approve();
    assert.equal((await s.screen()).second?.dueText, "€1,250.00 due on 20/12/2026");
    assert.deepEqual(await s.daily("2026-12-10", "2026-12-23"), ["2026-12-13", "2026-12-19", "2026-12-23"]);
  } finally { await s.proxy.dispose(); }
});

test("AC6, AC10: a balance paid closes the staff task and ends the reminders; a task staff closed is not opened again", async () => {
  const s = await world({ newPlan: true });
  try {
    s.setDay("2026-12-07");
    await s.jobs();
    assert.equal((await s.act({ action: "record_payment", seq: 2, method: "bank_transfer", amount: "1250.00", receivedOn: "2026-12-07" })).status, 200);
    await s.jobs();
    assert.deepEqual((await s.tasks()).map(task => [task.kind, task.status, task.outcome]), [["second_date", "done", "balance_paid"]]);
    assert.equal(s.reminders().length, 0);
  } finally { await s.proxy.dispose(); }
  const other = await world({ newPlan: true });
  try {
    other.setDay("2026-12-07");
    await other.jobs();
    const [task] = await other.tasks();
    const answer = await quietly(() => paymentTaskAction(post(`/api/payment-tasks/${task.id}`, { action: "resolve", reason: "Spoke to the payer." }), other.flow, REVIEWER, task.id));
    assert.equal(answer.status, 200);
    other.setDay("2026-12-08");
    await other.jobs();
    assert.deepEqual((await other.tasks()).map(row => [row.status, row.outcome]), [["done", "handled"]]);
  } finally { await other.proxy.dispose(); }
});

test("#777 AC1, AC2: an existing Split with no agreed date is due 7 days after the approval, with the card, the 3-day reminders and no date task", async () => {
  const s = await world({ pick: true, video: "player_review" });
  try {
    assert.equal((await s.screen()).split?.secondText, "€1,250.00 due 7 days after you approve your highlight video", "the first payment is in, so no date picker is left to promise");
    await s.approve();
    const screen = await s.screen();
    assert.equal(screen.second?.canUpload, true);
    assert.equal(screen.second?.overdue, false);
    assert.equal(screen.second?.dueText, "€1,250.00 due on 25/11/2026");
    assert.equal(await secondPaymentWaiting(s.database, ACCOUNT), true, "the payment step is next");
    assert.deepEqual(await s.daily("2026-11-18", "2026-11-24"), ["2026-11-21", "2026-11-24"], "every 3 days from the approval, as on a new plan");
    assert.deepEqual(await s.taskStates(), []);
  } finally { await s.proxy.dispose(); }
});

for (const closed of [false, true]) {
  test(`#777 AC3: the approval ends the 6-week date task (${closed ? "one staff closed" : "still open"}), and none comes back`, async () => {
    const s = await world({ pick: true, video: "player_review" });
    try {
      s.setDay("2026-12-07");
      await s.jobs();
      assert.deepEqual(await s.taskStates(), [["second_date", "open", null]]);
      if (closed) {
        const task = (await s.tasks())[0]!;
        assert.equal((await quietly(() => paymentTaskAction(post(`/api/payment-tasks/${task.id}`, { action: "resolve", reason: "No answer yet." }), s.flow, REVIEWER, task.id))).status, 200);
      }
      s.setDay("2026-12-09");
      await s.approve();
      await s.daily("2026-12-09", "2026-12-14");
      assert.deepEqual((await s.taskStates()).filter(([kind]) => kind === "second_date"), [["second_date", "done", closed ? "handled" : "date_set"]]);
    } finally { await s.proxy.dispose(); }
  });
}

for (const when of ["before", "after"] as const) {
  test(`#777 AC4: a date a funds reviewer sets ${when} the approval counts, not the 7 days`, async () => {
    const s = await world({ pick: true, video: "player_review" });
    const set = async () => assert.equal((await s.act({ action: "set_second_date", date: "2026-12-20", reason: "Agreed with the payer on the phone" })).status, 200);
    try {
      if (when === "before") await set();
      await s.approve();
      if (when === "after") await set();
      assert.equal((await s.screen()).second?.dueText, "€1,250.00 due on 20/12/2026");
      assert.deepEqual(await s.daily("2026-11-18", "2026-12-23"), ["2026-12-13", "2026-12-19", "2026-12-23"]);
    } finally { await s.proxy.dispose(); }
  });
}

test("#777: an approval counts for the player's own plans only, not for another player with the same GHL contact", async () => {
  const s = await world({ pick: true, video: "player_review" });
  const other = "funds_received" as const;
  try {
    await run(s.database, seedPlayerSql(other, { passwordHash: "hash", now: new Date(at(START)).toISOString(), offerExpiresOn: "2026-11-25" }));
    await s.database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = ? WHERE id = ?").bind(CONTACT, seedSubmissionId(other)).run();
    await s.approve();
    const { results } = await s.database.prepare("SELECT submission_id FROM payment_plan_extras WHERE video_approved_at IS NOT NULL").all<{ submission_id: string }>();
    assert.deepEqual(results.map(row => row.submission_id), [SUB]);
  } finally { await s.proxy.dispose(); }
});

test("#777 AC3: the date task closes at the approval also while a deposit waits for staff", async () => {
  const s = await world({ pick: true, video: "player_review" });
  try {
    s.setDay("2026-12-07");
    await s.jobs();
    await s.database.prepare("INSERT INTO payment_tasks(id, kind, submission_id, seq, status, deposit_id, created_at) VALUES ('t-dep', 'not_due', ?, 2, 'open', 'dep-1', '2026-12-07T11:00:00Z')").bind(SUB).run();
    await s.approve();
    await s.jobs();
    assert.deepEqual(await s.taskStates(), [["second_date", "done", "date_set"], ["not_due", "open", null]]);
  } finally { await s.proxy.dispose(); }
});

test("#777 AC5: with no approval recorded, a plan with no date keeps no due date and gets no reminder", async () => {
  const s = await world({ pick: true, video: "done" });
  try {
    assert.equal(await secondPaymentWaiting(s.database, ACCOUNT), false);
    assert.equal((await s.screen()).second?.dueText, "€1,250.00 on a date our team agrees with you", "no date picker is left, and the video is approved already");
    assert.deepEqual(await s.daily("2026-11-18", "2026-12-12"), []);
    assert.deepEqual(await s.taskStates(), []);
  } finally { await s.proxy.dispose(); }
});
