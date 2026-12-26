import assert from "node:assert/strict";
import test from "node:test";
import { creditExpiry, openWindow, paidMoment, priceAfterCredit, referralPeriods, referralProgress, referralStanding } from "../src/lib/referral-rewards";
import type { ApplicationFact, RewardFact, RewardKind, SettlementFact } from "../src/lib/referral-rewards";

/* Issue #796: the reward rules on plain facts. Day 0 is the first application, at 10:00 UTC. The stored side (payments, statuses, admins) is in referral-rewards-796.test.ts. */
const START = Date.parse("2026-06-01T10:00:00.000Z"), DAY = 86_400_000;
const day = (count: number, ms = 0) => new Date(START + count * DAY + ms).toISOString(), at = (count: number) => START + count * DAY;
type Friend = { applied: number; paid?: number; kind?: RewardKind; two?: boolean; upgraded?: number; stands?: boolean } & Partial<RewardFact>;
function standing(friends: readonly Friend[], now: number, settlements: readonly SettlementFact[] = []) {
  const applications: ApplicationFact[] = friends.map((friend, index) => ({ id: `f${index + 1}`, appliedAt: day(friend.applied) }));
  const rewards = friends.flatMap(({ paid, kind = "cash", two, upgraded, paidAt, ...more }, index): RewardFact[] => paid === undefined ? [] : [{ applicationId: `f${index + 1}`, paidAt: paidAt ?? day(paid), amountMinor: two ? 15_000 : 10_000,
    upgradedAt: upgraded === undefined ? null : day(upgraded), kind, payee: more.payee ?? "player", confirmed: more.confirmed ?? true, fullSince: more.stands === false ? null : more.fullSince ?? paidAt ?? day(paid) }]);
  return referralStanding({ applications, rewards, settlements }, at(now));
}
const five = (kind: RewardKind, more: Partial<Friend> = {}): Friend[] => [0, 10, 20, 30, 40].map(applied => ({ applied, paid: applied + 5, kind, ...more }));
const bonuses = (result: ReturnType<typeof standing>) => result.lines.filter(line => line.part === "bonus");

test("AC2 and AC3: €100 for one window, €150 for two, and an upgrade adds €50, of the same kind as the first part", () => {
  assert.equal(standing([{ applied: 0, paid: 5 }], 6).earnedMinor, 10_000);
  assert.equal(standing([{ applied: 0, paid: 5, two: true }], 6).earnedMinor, 15_000);
  for (const kind of ["cash", "credit"] as const) {
    const upgraded = standing([{ applied: 0, paid: 5, kind, upgraded: 30 }], 31);
    assert.equal(upgraded.earnedMinor, 15_000);
    assert.deepEqual([upgraded.cashOwedMinor, upgraded.creditMinor], kind === "cash" ? [15_000, 0] : [0, 15_000], "never both");
  }
});

test("AC6 and AC7: a period is exactly 90 × 24 hours from the first application; its end is outside it; the next one starts with the next application, not at once", () => {
  const applied = (...days: string[]) => days.map((appliedAt, index) => ({ id: `f${index}`, appliedAt }));
  assert.deepEqual(referralPeriods(applied(day(0), day(90, -1), day(90))).map(period => [period.startsAt, period.applicationIds]), [[day(0), ["f0", "f1"]], [day(90), ["f2"]]]);
  assert.deepEqual(referralPeriods(applied(day(0), day(140))).map(period => [period.startsAt, period.endsAt]), [[day(0), day(90)], [day(140), day(230)]], "a gap belongs to no period");

  const paidAt = (iso: string) => standing([...five("cash").slice(0, 4), { applied: 50, paid: 60, paidAt: iso }], 95);
  assert.equal(paidAt(day(90, -1)).earnedMinor, 70_000, "the last moment that counts");
  assert.equal(paidAt(day(90)).earnedMinor, 50_000, "too late for the 5, still €100");
  const gap = standing([{ applied: 0, paid: 5 }], 100);
  assert.equal(gap.period, null);
  assert.deepEqual([referralProgress(gap, null, at(100)).paid, referralProgress(gap, null, at(100)).daysLeft, referralProgress(gap, null, at(100)).started], [0, 90, false]);
});

test("AC4: five friends in one period give an active referrer €200 on top; a sixth and more give their own amount only; one who applied before the period does not count in it", () => {
  const result = standing(five("cash", { two: true }), 50);
  assert.equal(result.earnedMinor, 5 * 15_000 + 20_000); assert.equal(result.cashOwedMinor, 95_000);
  assert.deepEqual(bonuses(result).map(line => [line.applicationId, line.earnedAt]), [["f1", day(45)]]);
  assert.equal(standing([...five("cash"), ...five("cash").map(friend => ({ ...friend, applied: friend.applied + 41, paid: friend.paid! + 41 }))], 89).earnedMinor, 10 * 10_000 + 20_000, "once in the period, also with ten");
  assert.equal(standing([...five("cash"), ...five("cash").map(friend => ({ ...friend, applied: friend.applied + 100, paid: friend.paid! + 100 }))], 189).earnedMinor, 10 * 10_000 + 2 * 20_000, "and again in the next");
  const carried = standing([{ applied: 0, paid: 1 }, { applied: 80, paid: 95 }, ...[91, 92, 93, 94].map(applied => ({ applied, paid: 96 }))], 97);
  assert.equal(carried.period!.paid, 4, "the friend of the first period who paid in the second counts in neither"); assert.equal(bonuses(carried).length, 0);
});

test("AC5: five friends give a completed referrer the next window free, and the five amounts are not credited; a sixth keeps its own credit", () => {
  const result = standing(five("credit"), 50);
  assert.deepEqual([result.creditMinor, result.earnedMinor, result.cashOwedMinor], [0, 0, 0]); assert.equal(bonuses(result).length, 0);
  assert.equal(openWindow(result)?.earnedAt, day(45)); assert.equal(priceAfterCredit(120_000, result), 0);
  assert.equal(referralProgress(result, 120_000, at(50)).earned, "Free window");
  assert.deepEqual(referralProgress(result, 120_000, at(50)).price, { now: "Free", before: "€1,200" });
  const sixth = standing([...five("credit"), { applied: 45, paid: 48, kind: "credit" }], 50);
  assert.equal(sixth.creditMinor, 10_000); assert.equal(sixth.windows.length, 1);
  assert.equal(standing(five("credit", { upgraded: 47 }), 50).creditMinor, 0, "a later upgrade is part of an amount that the window replaced");
});

test("the bonus follows the status on the day the fifth friend pays: cash already earned stays, credit is replaced by the window", () => {
  const thenCompleted = standing([...five("cash").slice(0, 4), { applied: 40, paid: 45, kind: "credit" }], 50);
  assert.deepEqual([thenCompleted.cashOwedMinor, thenCompleted.creditMinor, thenCompleted.windows.length], [40_000, 0, 1]);
  const thenActive = standing([...five("credit").slice(0, 4), { applied: 40, paid: 45, kind: "cash" }], 50);
  assert.deepEqual([thenActive.cashOwedMinor, thenActive.creditMinor, thenActive.windows.length], [30_000, 40_000, 0]);
  const held = standing(five("held"), 50);
  assert.deepEqual([held.heldMinor, held.cashOwedMinor, held.creditMinor, held.windows.length], [70_000, 0, 0, 0], "a held bonus is neither yet");
});

test("AC10: credit and a free window end 12 months after they were earned, to the moment", () => {
  assert.equal(creditExpiry("2027-03-10T08:00:00.000Z"), "2028-03-10T08:00:00.000Z"); assert.equal(creditExpiry("2028-02-29T08:00:00.000Z"), "2029-03-01T08:00:00.000Z");
  const one: Friend[] = [{ applied: 0, paid: 5, kind: "credit", upgraded: 65 }], facts = (now: string) => referralStanding({ applications: [{ id: "f1", appliedAt: day(0) }], rewards: [{ applicationId: "f1", paidAt: day(5), amountMinor: 10_000, upgradedAt: day(65), kind: "credit", payee: "player", confirmed: true, fullSince: day(5) }], settlements: [] }, Date.parse(now));
  assert.equal(standing(one, 66).creditMinor, 15_000);
  const last = new Date(Date.parse(creditExpiry(day(5))) - 1).toISOString();
  assert.equal(facts(last).creditMinor, 15_000); assert.equal(facts(creditExpiry(day(5))).creditMinor, 5_000, "the upgrade was earned later, so it ends later"); assert.equal(facts(creditExpiry(day(65))).creditMinor, 0);
  assert.equal(priceAfterCredit(120_000, facts(creditExpiry(day(65)))), 120_000);
  const window = standing(five("credit"), 45 + 366);
  assert.equal(window.windows[0].state, "expired"); assert.equal(window.creditMinor, 0); assert.equal(priceAfterCredit(120_000, window), 120_000);
  assert.equal(standing([{ applied: 0, paid: 5 }], 900).cashOwedMinor, 10_000, "cash does not expire");
});

test("AC11 and AC13: credit above the price makes it €0, never less, and what was not used stays", () => {
  const friends = [0, 91, 182].flatMap(start => [0, 1, 2, 3].map(more => ({ applied: start + more, paid: start + more + 1, kind: "credit" as const, two: true }))), rich = standing(friends, 190);
  assert.equal(rich.creditMinor, 180_000);
  assert.equal(priceAfterCredit(120_000, rich), 0); assert.deepEqual(referralProgress(rich, 120_000, at(190)).price, { now: "Free", before: "€1,200" });
  const used: SettlementFact[] = friends.slice(0, 8).map((_, index) => ({ applicationId: `f${index + 1}`, part: "base", kind: "credit", amountMinor: 15_000 }));
  assert.equal(standing(friends, 190, used).creditMinor, 60_000); assert.equal(priceAfterCredit(120_000, standing(friends, 190, used)), 60_000);
  assert.equal(standing(friends, 190, used).earnedMinor, 180_000, "what was used was still earned");
  assert.equal(priceAfterCredit(95_000, standing([{ applied: 0, paid: 5, kind: "credit" }], 6)), 85_000, "the player's own price");
});

test("AC14: with no price there is none on the card, not even in its data", () => {
  const progress = referralProgress(standing([{ applied: 0, paid: 5, kind: "credit" }], 6), null, at(6));
  assert.equal(progress.earned, "€100"); assert.ok(!("price" in progress)); assert.ok(!JSON.stringify(progress).includes("1,200"));
});

test("AC12: referrals paid of 5, days left of 90 and the amount earned; ten friends still read 5 of 5", () => {
  const progress = (friends: Friend[], now: number) => referralProgress(standing(friends, now), null, at(now));
  const two = progress([{ applied: 0, paid: 5 }, { applied: 3, paid: 9, two: true }, { applied: 4 }], 10);
  assert.deepEqual([two.paid, two.daysLeft, two.earned, two.cash], [2, 80, "€250", [{ payee: "player", total: "€250", owed: "€250" }]]);
  assert.equal(progress([{ applied: 0 }], 0).daysLeft, 90); assert.equal(referralProgress(standing([{ applied: 0 }], 0), null, at(90) - 1).daysLeft, 1);
  assert.equal(progress([...five("cash"), { applied: 41, paid: 42 }], 50).paid, 5);
  assert.deepEqual([progress([], 0).paid, progress([], 0).daysLeft, progress([], 0).earned], [0, 90, "€0"]);
});

test("a voided, refunded or unconfirmed referral: out of the 5 and out of what is owed; what was paid stays with the referrer", () => {
  const paidOut: SettlementFact[] = [{ applicationId: "f1", part: "base", kind: "cash", amountMinor: 10_000 }, { applicationId: "f1", part: "bonus", kind: "cash", amountMinor: 20_000 }];
  const voided = standing([{ ...five("cash")[0], stands: false }, ...five("cash").slice(1)], 50);
  assert.deepEqual([voided.period!.paid, voided.earnedMinor, bonuses(voided).length], [4, 40_000, 0]);
  const after = standing([{ ...five("cash")[0], stands: false }, ...five("cash").slice(1)], 50, paidOut);
  assert.deepEqual([after.period!.paid, after.earnedMinor, after.cashOwedMinor], [4, 70_000, 40_000], "no clawback");
  const again = standing([{ ...five("cash")[0], stands: false }, ...five("cash").slice(1), { applied: 41, paid: 48 }], 50, paidOut);
  assert.equal(again.period!.paid, 5); assert.equal(again.cashOwedMinor, 50_000, "a new fifth friend gives no second bonus in the period");
  const unsure = standing([{ ...five("cash")[0], confirmed: false }, ...five("cash").slice(1)], 50);
  assert.deepEqual([unsure.period!.paid, unsure.earnedMinor, unsure.lines.find(line => line.applicationId === "f1")!.state], [4, 40_000, "to_confirm"]);
});

test("a used window keeps what it replaced: when a friend is refunded later, the other four amounts do not come back; an unused one goes and they do", () => {
  const used: SettlementFact[] = [{ applicationId: "f1", part: "bonus", kind: "window", amountMinor: 0 }, ...["f1", "f2", "f3", "f4", "f5"].map(applicationId => ({ applicationId, part: "base" as const, kind: "window" as const, amountMinor: 0 }))];
  const refunded = [{ ...five("credit")[0], stands: false }, ...five("credit").slice(1)];
  assert.deepEqual([standing(refunded, 50).creditMinor, standing(refunded, 50).windows.length], [40_000, 0]);
  assert.deepEqual([standing(refunded, 50, used).creditMinor, standing(refunded, 50, used).windows.map(window => window.state)], [0, ["used"]]);
  assert.equal(standing([...refunded, { applied: 41, paid: 48, kind: "credit" }], 50, used).creditMinor, 10_000, "a later friend earns their own amount, and no second window");
  assert.equal(priceAfterCredit(120_000, standing(five("credit"), 50, used)), 120_000, "one free window is one window");
});

test("a bonus that was paid stays the period's when a late application moves its start", () => {
  const paid: SettlementFact[] = [{ applicationId: "f2", part: "bonus", kind: "cash", amountMinor: 20_000 }], late = [{ applied: -3 }, ...five("cash")];
  assert.equal(standing(late, 50, paid).lines.filter(line => line.part === "bonus").length, 1); assert.equal(standing(late, 50, paid).cashOwedMinor, 50_000);
});

test("when money counts as paid: the time it was recorded, or the start of the earlier day it was dated to", () => {
  assert.equal(paidMoment("2026-06-10T08:00:00.000Z", "2026-06-10"), "2026-06-10T08:00:00.000Z"); assert.equal(paidMoment("2026-06-10T08:00:00.000Z", "2026-06-07"), "2026-06-07T00:00:00.000Z");
  assert.equal(paidMoment("2026-06-10T20:00:00Z", "2026-06-11"), "2026-06-10T20:00:00.000Z", "already tomorrow in Manila"); assert.equal(paidMoment("2026-06-10T08:00:00Z", null), "2026-06-10T08:00:00.000Z");
});

/* ---------- Risk review of PR #807 ---------- */

test("review 3: a settled reward keeps its money, but a friend who paid again after the 90 days does not count again; a bonus that was paid stays", () => {
  const cash: SettlementFact = { applicationId: "f5", part: "base", kind: "cash", amountMinor: 10_000, payee: "player" };
  const again = [...five("cash").slice(0, 4), { ...five("cash")[4], fullSince: day(95) }], result = standing(again, 96, [cash]);
  assert.equal(bonuses(result).length, 0); assert.deepEqual([result.earnedMinor, result.cashOwedMinor], [50_000, 40_000]);
  assert.equal(bonuses(standing([...again.slice(0, 4), { ...again[4], fullSince: day(89) }], 89, [cash])).length, 1, "in time it counts");
  const paid = standing(again, 96, [cash, { applicationId: "f1", part: "bonus", kind: "cash", amountMinor: 20_000, payee: "parent" }]);
  assert.deepEqual(bonuses(paid).map(line => [line.state, line.settledMinor, line.payee]), [["settled", 20_000, "parent"]]);
});

test("review 5: credit already used from the five is what the free window costs, at most the price; the whole benefit is one free window", () => {
  const used = (minor: number): SettlementFact[] => [{ applicationId: "f1", part: "base", kind: "credit", amountMinor: minor }], price = (minor: number, own: number | null = 120_000) => referralProgress(standing(five("credit", { two: true }), 50, used(minor)), own, at(50));
  assert.deepEqual([price(15_000).price, price(15_000).freeExcept, price(15_000).earned], [{ now: "€150", before: "€1,200" }, "€150", "Free window"]);
  assert.deepEqual([price(15_000, 10_000).price, price(15_000, 10_000).freeExcept], [{ now: "€100" }, "€100"], "never above their price");
  assert.deepEqual([price(15_000, null).price, price(15_000, null).freeExcept], [undefined, "€150"]);
  const other = standing([...five("credit"), { applied: 41, paid: 48, kind: "credit" }], 50, [{ applicationId: "f6", part: "base", kind: "credit", amountMinor: 4_000 }]);
  assert.equal(priceAfterCredit(120_000, other), 0, "credit of a friend outside the five costs nothing");
  assert.equal(standing(five("credit"), 45 + 366, used(4_000)).earnedMinor, 4_000, "an expired window took nothing: the credit that was used is what they had");
});

test("review 6: a used window closes only the parts that existed; a later upgrade gives its €50", () => {
  const closed: SettlementFact[] = [{ applicationId: "f1", part: "bonus", kind: "window", amountMinor: 0 }, ...["f1", "f2", "f3", "f4", "f5"].map(applicationId => ({ applicationId, part: "base" as const, kind: "window" as const, amountMinor: 0 })), { applicationId: "f2", part: "upgrade", kind: "window", amountMinor: 0 }];
  const friends = five("credit").map((friend, index) => ({ ...friend, ...(index === 0 ? { upgraded: 60 } : index === 1 ? { upgraded: 46 } : {}) }));
  assert.equal(standing(friends, 61, closed).creditMinor, 5_000); assert.equal(priceAfterCredit(120_000, standing(friends, 61, closed)), 115_000);
});

test("review 7: an undone upgrade takes its €50 away, unless it was already paid out", () => {
  const settled: SettlementFact[] = [{ applicationId: "f1", part: "base", kind: "cash", amountMinor: 10_000 }, { applicationId: "f1", part: "upgrade", kind: "cash", amountMinor: 5_000 }];
  assert.equal(standing([{ applied: 0, paid: 5 }], 6).earnedMinor, 10_000);
  const kept = standing([{ applied: 0, paid: 5 }], 6, settled); assert.deepEqual([kept.earnedMinor, kept.cashOwedMinor], [15_000, 0]);
});

test("second review 4: a used part that lost its record counts as earned once: inside the free window that charges it back, or on its own when no window does", () => {
  const upgrade: SettlementFact = { applicationId: "f1", part: "upgrade", kind: "credit", amountMinor: 5_000 }, base: SettlementFact = { applicationId: "f1", part: "base", kind: "credit", amountMinor: 10_000 };
  const lineOf = (result: ReturnType<typeof standing>, part: string) => result.lines.find(line => line.applicationId === "f1" && line.part === part)!;
  const undone = standing(five("credit"), 50, [upgrade]);
  assert.deepEqual([undone.windows[0].creditUsedMinor, undone.earnedMinor, lineOf(undone, "upgrade").state], [5_000, 0, "replaced"]);
  assert.deepEqual([standing(five("credit").slice(0, 4), 50, [upgrade]).earnedMinor, lineOf(standing(five("credit").slice(0, 4), 50, [upgrade]), "upgrade").state], [45_000, "withdrawn"], "no window: the credit they used stays");
  assert.equal(standing(five("credit"), 45 + 366, [upgrade]).earnedMinor, 5_000, "an expired window took nothing");
  // A base reward that was withdrawn after its credit was used: its friend is not among the five, so no window charges it back and it stays earned.
  const six = [{ ...five("credit")[0], stands: false }, ...five("credit").slice(1), { applied: 41, paid: 47, kind: "credit" as const }], other = standing(six, 50, [base]);
  assert.deepEqual([other.windows[0].replaces, other.windows[0].creditUsedMinor, other.earnedMinor, lineOf(other, "base").state], [["f2", "f3", "f4", "f5", "f6"], 0, 10_000, "withdrawn"]);
  // Withdrawn after the window was used: the window had closed it and charged it.
  const closed: SettlementFact[] = [{ applicationId: "f1", part: "bonus", kind: "window", amountMinor: 0 }, ...["f1", "f2", "f3", "f4", "f5"].map(applicationId => ({ applicationId, part: "base" as const, kind: "window" as const, amountMinor: 0 }))];
  const gone = standing([{ ...five("credit")[0], stands: false }, ...five("credit").slice(1)], 50, [base, ...closed]);
  assert.deepEqual([gone.windows[0].creditUsedMinor, gone.earnedMinor, lineOf(gone, "base").state], [10_000, 0, "replaced"]);
});
