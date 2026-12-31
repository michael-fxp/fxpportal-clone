import assert from "node:assert/strict";
import test from "node:test";
import { addDays, secondDueOn, secondDueText } from "../src/lib/payment-plan";
import { secondPaymentNow } from "../src/lib/second-payment";
import type { SecondFacts } from "../src/lib/second-payment";

/* Issues #758 and #908: the one rule for the second payment. First payment on 1 December 2026, so it is due on 12 January 2027; the clock is each case's `today`. */
const FUNDS = "2026-12-01", DUE = "2027-01-12";
type Overrides = Partial<Omit<SecondFacts, "due">> & { due?: Partial<SecondFacts["due"]> };
/** A plain Split, nothing paid beyond the first payment, no video yet. */
const facts = (today: string, over: Overrides = {}): SecondFacts => ({
  plain: true, paid: false, partPaid: false, proof: "none", videoDone: false, dateSet: false, remindersOff: false, payEarly: false, held: false, lastSentOn: null, ...over, today,
  due: { rule: "six_weeks" as const, splitDueDate: null, firstFundsOn: FUNDS, ...over.due },
});
const stored = (date: string, over: Overrides = {}): Overrides => ({ ...over, due: { splitDueDate: date } });

/** Runs the job every day (twice) from `from` to `to`, recording what it sends as the job's keys would: each kind once per due date. */
function days(from: string, to: string, over: Overrides = {}) {
  const sent: { on: string; kind: string }[] = [];
  for (let today = from; today <= to; today = addDays(today, 1)) for (let run = 0; run < 2; run++) {
    const { reminder } = secondPaymentNow(facts(today, { ...over, lastSentOn: sent.at(-1)?.on ?? null }));
    if (reminder && !sent.some(row => row.kind === reminder)) sent.push({ on: today, kind: reminder });
  }
  return sent;
}

test("#908 AC7, AC11: due 6 weeks after the first payment; a stored date wins; unknown before the first payment", () => {
  assert.equal(secondDueOn({ rule: "six_weeks", splitDueDate: null, firstFundsOn: FUNDS }), DUE);
  assert.equal(secondDueOn({ rule: "six_weeks", splitDueDate: null, firstFundsOn: FUNDS, pickRequired: true }), DUE, "a payer who never picked a date");
  assert.equal(secondDueOn({ rule: "six_weeks", splitDueDate: "2027-02-20", firstFundsOn: FUNDS }), "2027-02-20");
  assert.equal(secondDueOn({ rule: "six_weeks", splitDueDate: null, firstFundsOn: null }), null);
});

test("#908 AC1: the words before and after the first payment", () => {
  const text = (plan: Omit<Parameters<typeof secondDueOn>[0], "rule">) => secondDueText({ rule: "six_weeks", splitSecondMinor: 125000, ...plan });
  assert.equal(text({ splitDueDate: null, firstFundsOn: null }), "€1,250.00 due within 6 weeks of your first payment");
  assert.equal(text({ splitDueDate: null, firstFundsOn: FUNDS }), "€1,250.00 by January 12, 2027");
  assert.equal(text({ splitDueDate: "2027-02-20", firstFundsOn: null }), "€1,250.00 by February 20, 2027");
  assert.equal(text({ splitDueDate: null, firstFundsOn: null, pickRequired: true }), "€1,250.00 due on a date you choose in your portal, within 6 weeks");
});

test("#908 AC8: the video opens the card and never moves the date", () => {
  assert.deepEqual(secondPaymentNow(facts("2026-12-10")), { dueOn: DUE, card: false, requested: false, reminder: null, needsDate: false, stopped: false });
  assert.deepEqual(secondPaymentNow(facts("2026-12-10", { videoDone: true })), { dueOn: DUE, card: true, requested: true, reminder: null, needsDate: false, stopped: false });
});

test("#908 AC16, AC17: one reminder 7 days before and one the day before, with or without an approved video, and none after", () => {
  const expected = [{ on: "2027-01-05", kind: "second_7d" }, { on: "2027-01-11", kind: "second_1d" }];
  assert.deepEqual(days(FUNDS, "2027-03-31"), expected);
  assert.deepEqual(days(FUNDS, "2027-03-31", { videoDone: true }), expected);
  assert.deepEqual(days(FUNDS, "2027-03-31", stored("2027-02-20", { videoDone: true })), [{ on: "2027-02-13", kind: "second_7d" }, { on: "2027-02-19", kind: "second_1d" }], "a stored date");
});

test("a waiting proof, a paid balance, a hold and the switch send nothing; after a rejected proof the reminders go on", () => {
  const at = (over: Overrides) => secondPaymentNow(facts("2027-01-05", over));
  assert.equal(at({ proof: "rejected" }).reminder, "second_7d");
  for (const over of [{ proof: "waiting" }, { paid: true }, { held: true }, { remindersOff: true }] as const) assert.deepEqual([at(over).reminder, at(over).stopped], [null, true], JSON.stringify(over));
  assert.deepEqual([at({ lastSentOn: "2027-01-05" }).reminder, at({ lastSentOn: "2027-01-05" }).stopped], [null, false], "one message a day");
  // 28 days past the due date the program is paused.
  assert.equal(secondPaymentNow(facts(addDays(DUE, 27))).stopped, false);
  assert.equal(secondPaymentNow(facts(addDays(DUE, 28))).stopped, true);
});

test("the card shows before the approval for a proof, a part payment, a date staff set, the player's choice to pay early, and from 7 days before the due date", () => {
  for (const over of [{ proof: "waiting" }, { proof: "rejected" }, { partPaid: true }, { payEarly: true }, stored("2027-05-01", { dateSet: true })] as Overrides[])
    assert.equal(secondPaymentNow(facts("2026-12-10", over)).card, true, JSON.stringify(over));
  assert.equal(secondPaymentNow(facts("2027-01-04")).card, false);
  assert.equal(secondPaymentNow(facts("2027-01-05")).card, true);
});

test("#908 AC20: a Custom plan keeps its own date, its card and its reminders, whatever the hold or the switch", () => {
  const custom = stored("2027-03-01", { plain: false, held: true, remindersOff: true });
  assert.deepEqual([secondPaymentNow(facts("2026-12-05", custom)).card, secondPaymentNow(facts("2026-12-05", custom)).dueOn], [true, "2027-03-01"]);
  assert.deepEqual(days(FUNDS, "2027-05-01", custom), [{ on: "2027-02-22", kind: "second_7d" }, { on: "2027-02-28", kind: "second_1d" }]);
});
