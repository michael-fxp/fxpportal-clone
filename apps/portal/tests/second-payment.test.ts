import assert from "node:assert/strict";
import test from "node:test";
import { addDays } from "../src/lib/payment-plan";
import { secondPaymentNow } from "../src/lib/second-payment";
import type { SecondFacts } from "../src/lib/second-payment";

/* Issue #758: the one rule for the second payment. First funds on 1 January; the clock is each case's `today`. */
const FUNDS = "2027-01-01";
type Overrides = Partial<Omit<SecondFacts, "due" | "sent">> & { due?: Partial<SecondFacts["due"]>; sent?: Partial<SecondFacts["sent"]> };
/** A plain Split registered under the video rule, nothing paid beyond the first payment, no video yet. */
const facts = (today: string, over: Overrides = {}): SecondFacts => ({
  plain: true, paid: false, partPaid: false, proof: "none", videoDone: false, dateSet: false, remindersOff: false, payEarly: false, held: false, ...over, today,
  due: { splitDueDate: null, firstFundsOn: FUNDS, followsVideo: true, videoApprovedOn: null, ...over.due },
  sent: { first: null, last: null, any: null, ...over.sent },
});
/** An older plan with an agreed date (the player's pick). */
const agreed = (date: string, over: Overrides = {}) => ({ ...over, due: { splitDueDate: date, followsVideo: false, ...over.due } });
const approvedOn = (date: string, over: Overrides = {}): Overrides => ({ videoDone: true, ...over, due: { videoApprovedOn: date, ...over.due } });

/** Runs the job every day (twice) from `from` to `to`, recording what it sends as the job's keys would. */
function days(from: string, to: string, over: Overrides = {}) {
  const sent: { on: string; kind: string }[] = [], tasks: { on: string; task: string }[] = [];
  let first: string | null = null, last: string | null = null, any: string | null = null;
  for (let today = from; today <= to; today = addDays(today, 1)) {
    for (let run = 0; run < 2; run++) {
      const now = secondPaymentNow(facts(today, { ...over, sent: { first, last, any } }));
      // As the job's keys: the 7-day and 1-day reminders go once per date.
      if (now.reminder && !(now.reminder !== "second_3d" && sent.some(row => row.kind === now.reminder))) {
        sent.push({ on: today, kind: now.reminder });
        any = today;
        if (now.reminder === "second_3d") { first ??= today; last = today; }
      }
      if (now.task && !tasks.some(row => row.task === now.task)) tasks.push({ on: today, task: now.task });
    }
  }
  return { sent, tasks, dates: sent.map(row => row.on) };
}

test("AC1: first funds in and no approved video: no card, no due date, no reminder", () => {
  assert.deepEqual(secondPaymentNow(facts("2027-01-20")), { dueOn: null, card: false, reminder: null, task: null, stopped: false });
});

test("AC2, AC3: the approval sets the date 7 days later and shows the card; a date a person stored is not moved by it", () => {
  const now = secondPaymentNow(facts("2027-01-10", approvedOn("2027-01-10")));
  assert.equal(now.dueOn, "2027-01-17");
  assert.equal(now.card, true);
  assert.equal(secondPaymentNow(facts("2027-03-01", approvedOn("2027-03-01", { dateSet: true, due: { splitDueDate: "2027-03-20" } }))).dueOn, "2027-03-20");
  // An approval recorded before the first funds counts from the funds, so nothing is overdue before it was asked for.
  assert.equal(secondPaymentNow(facts("2027-01-02", approvedOn("2026-12-20"))).dueOn, "2027-01-08");
});

test("AC4, AC6: a reminder every 3 days, one a day at most however often the job runs, none 28 days after the first, then one call task; no 7-day or 1-day one", () => {
  const run = days("2027-01-10", "2027-03-10", approvedOn("2027-01-10"));
  assert.deepEqual(run.dates, ["2027-01-13", "2027-01-16", "2027-01-19", "2027-01-22", "2027-01-25", "2027-01-28", "2027-01-31", "2027-02-03", "2027-02-06", "2027-02-09"]);
  assert.ok(run.sent.every(row => row.kind === "second_3d"));
  assert.deepEqual(run.tasks, [{ on: "2027-02-10", task: "call_payer" }]);
});

test("AC5: a waiting proof sends nothing; rejected, the reminders go on; a paid balance, a hold, the switch and the 28-day pause end them", () => {
  const approved = approvedOn("2027-01-10");
  const at = (over: Overrides) => secondPaymentNow(facts("2027-01-13", { ...approved, ...over }));
  assert.equal(at({ proof: "waiting" }).reminder, null);
  assert.equal(at({ proof: "rejected" }).reminder, "second_3d");
  assert.equal(at({ paid: true }).reminder, null);
  assert.equal(at({ held: true }).reminder, null);
  assert.equal(at({ remindersOff: true }).reminder, null);
  // 28 days past the due date (17 January) the program is paused.
  assert.equal(secondPaymentNow(facts("2027-02-14", approved)).reminder, null);
});

test("AC7: a video finished before this release (no recorded approval) never gets a 3-day reminder", () => {
  const before = days("2027-01-01", "2027-04-01", agreed("2027-02-01", { videoDone: true }));
  assert.deepEqual(before.sent.map(row => row.kind), ["second_7d", "second_1d"]);
  assert.deepEqual(before.tasks, []);
});

test("AC8: an agreed date stays, and no 3-day reminder goes before it or before the approval, whichever is later", () => {
  const early = days("2027-01-05", "2027-02-10", agreed("2027-02-01", approvedOn("2027-01-05")));
  assert.equal(secondPaymentNow(facts("2027-01-06", agreed("2027-02-01", approvedOn("2027-01-05")))).dueOn, "2027-02-01");
  assert.deepEqual(early.sent.slice(0, 3), [{ on: "2027-01-25", kind: "second_7d" }, { on: "2027-01-31", kind: "second_1d" }, { on: "2027-02-04", kind: "second_3d" }]);
  const late = days("2027-02-01", "2027-02-20", agreed("2027-02-01", approvedOn("2027-02-10")));
  assert.equal(late.sent.find(row => row.kind === "second_3d")?.on, "2027-02-13");
});

test("AC9: the card shows before the approval for a waiting or rejected proof, a part payment, an overdue payment and a date staff set", () => {
  assert.equal(secondPaymentNow(facts("2027-01-20", { proof: "waiting" })).card, true);
  assert.equal(secondPaymentNow(facts("2027-01-20", { proof: "rejected" })).card, true);
  assert.equal(secondPaymentNow(facts("2027-01-20", { partPaid: true })).card, true);
  assert.equal(secondPaymentNow(facts("2027-03-02", agreed("2027-03-01"))).card, true);
  assert.equal(secondPaymentNow(facts("2027-01-20", { dateSet: true, due: { splitDueDate: "2027-05-01" } })).card, true);
  // An older agreed date: hidden until the reminder that links to it is due.
  assert.equal(secondPaymentNow(facts("2027-02-21", agreed("2027-03-01"))).card, false);
  assert.equal(secondPaymentNow(facts("2027-02-22", agreed("2027-03-01"))).card, true);
});

test("AC10: 6 weeks after the first funds with no video and no date, one task; none once there is a video, a date or full payment", () => {
  assert.equal(secondPaymentNow(facts("2027-02-11")).task, null);
  assert.equal(secondPaymentNow(facts("2027-02-12")).task, "second_date");
  assert.equal(secondPaymentNow(facts("2027-03-01", approvedOn("2027-02-20"))).task, null);
  assert.equal(secondPaymentNow(facts("2027-03-01", { videoDone: true, due: { followsVideo: false, pickRequired: true } })).task, null);
  // A returning player's older video is not this plan's: no card, and the money is still followed up.
  assert.deepEqual(secondPaymentNow(facts("2027-03-01", { videoDone: true })), { dueOn: null, card: false, reminder: null, task: "second_date", stopped: false });
  assert.equal(secondPaymentNow(facts("2027-03-01", agreed("2027-03-20"))).task, null);
  assert.equal(secondPaymentNow(facts("2027-03-01", { paid: true })).task, null);
});

test("AC12: a Custom plan keeps its card and its 7-day and 1-day reminders, with no 3-day one, task, pause or switch", () => {
  const custom: Overrides = { plain: false, held: true, remindersOff: true, due: { splitDueDate: "2027-03-01", followsVideo: false, videoApprovedOn: "2027-01-10" }, videoDone: true };
  assert.equal(secondPaymentNow(facts("2027-01-05", { ...custom, videoDone: false })).card, true);
  const run = days("2027-01-10", "2027-05-01", custom);
  assert.deepEqual(run.sent, [{ on: "2027-02-22", kind: "second_7d" }, { on: "2027-02-28", kind: "second_1d" }]);
  assert.deepEqual(run.tasks, []);
});
