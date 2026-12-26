import { euroText } from "./ghl-balance";
import { playerDate } from "./dates";
import type { CreditPrice } from "./next-window";

/**
 * Issue #796 (epic #787): what a referrer has earned. Pure: every total is worked out here from stored facts (applications, rewards, upgrades, settlements), so no amount is kept in
 * two places. Amounts are EUR cents. Times are ISO strings in UTC.
 */
export const REWARD_MINOR = { one_window: 10_000, two_window: 15_000 } as const;
/** A friend's later upgrade from one to two windows. */
export const REWARD_UPGRADE_MINOR = REWARD_MINOR.two_window - REWARD_MINOR.one_window;
export const REFERRAL_BONUS_MINOR = 20_000;
export const REFERRALS_FOR_BONUS = 5;
export const REFERRAL_PERIOD_DAYS = 90;
const DAY_MS = 86_400_000;
const ms = (iso: string) => Date.parse(iso);

/** Cash or credit by the referrer's status on the day the friend paid in full; `held` when it was neither Active nor Completed. */
export type RewardKind = "cash" | "credit" | "held";
export const rewardKind = (status: string | null): RewardKind => (status === "active" ? "cash" : status === "completed" ? "credit" : "held");
export type Payee = "player" | "parent";

/**
 * When money counts as paid: the time it was recorded, or, when staff dated it to an earlier day (`receivedOn`, UTC), the start of that day. So a transfer that arrived in time counts
 * even when it was recorded late.
 */
export const paidMoment = (recordedAt: string, receivedOn: string | null): string =>
  new Date(receivedOn && receivedOn < new Date(recordedAt).toISOString().slice(0, 10) ? `${receivedOn}T00:00:00.000Z` : recordedAt).toISOString();

/** 12 months after it was earned: from that moment, credit or a free window no longer counts. (From 29 February: 1 March.) */
export function creditExpiry(earnedAt: string): string {
  const date = new Date(earnedAt);
  date.setUTCFullYear(date.getUTCFullYear() + 1);
  return date.toISOString();
}

export type ApplicationFact = { id: string; appliedAt: string };
/**
 * `paidAt`: the frozen day, for the money. `fullSince`: the day the friend's plan is paid in full now, which decides whether they count towards the 5; null while it is not, or when an admin
 * removed the reward. The two differ only when a settled reward's payment was voided and paid again. `confirmed`: false while an admin still has to say that it is this friend's plan.
 */
export type RewardFact = { applicationId: string; paidAt: string; amountMinor: number; upgradedAt: string | null; kind: RewardKind; payee: Payee; confirmed: boolean; fullSince: string | null };
export type RewardPart = "base" | "upgrade" | "bonus";
/** A settlement that is not undone. `payee`: who the cash was paid to. */
export type SettlementFact = { applicationId: string; part: RewardPart; kind: "cash" | "credit" | "window"; amountMinor: number; payee?: Payee | null };
export type ReferralFacts = { applications: readonly ApplicationFact[]; rewards: readonly RewardFact[]; settlements: readonly SettlementFact[] };

export type ReferralPeriod = { startsAt: string; endsAt: string; applicationIds: string[] };
/**
 * The 90-day periods. One starts at the first application and lasts exactly 90 × 24 hours; the next starts at the first application after it. The end itself is outside: an application
 * at that moment starts the next period, and a payment at that moment is too late to count towards the 5.
 */
export function referralPeriods(applications: readonly ApplicationFact[]): ReferralPeriod[] {
  const periods: ReferralPeriod[] = [];
  for (const { id, appliedAt } of [...applications].sort((a, b) => ms(a.appliedAt) - ms(b.appliedAt) || a.id.localeCompare(b.id))) {
    const last = periods.at(-1);
    if (last && ms(appliedAt) < ms(last.endsAt)) last.applicationIds.push(id);
    else periods.push({ startsAt: appliedAt, endsAt: new Date(ms(appliedAt) + REFERRAL_PERIOD_DAYS * DAY_MS).toISOString(), applicationIds: [id] });
  }
  return periods;
}

/**
 * `open`: owed (cash), usable (credit) or waiting for the referrer's status (held). `replaced`: the free window took its place. `withdrawn`: the friend's plan is no longer paid in
 * full, or an admin removed it; what was already settled stays with the referrer. `to_confirm`: paid in full, but not earned until an admin confirms it.
 */
export type RewardState = "open" | "settled" | "expired" | "replaced" | "withdrawn" | "to_confirm";
export type RewardLine = { applicationId: string; part: RewardPart; kind: RewardKind; payee: Payee; amountMinor: number; settledMinor: number; openMinor: number; earnedAt: string; expiresAt: string | null; state: RewardState };
/**
 * `applicationId`: the first application of its period, the window's key. `replaces`: the friends whose credit it takes the place of. `creditUsedMinor`: what the player already used of that
 * credit. They pay it for this window, so the whole benefit is one free window.
 */
export type FreeWindow = { applicationId: string; earnedAt: string; expiresAt: string; state: "open" | "used" | "expired"; replaces: string[]; creditUsedMinor: number };
export type ReferralStanding = {
  lines: RewardLine[]; windows: FreeWindow[];
  /** The period at `now`, with the friends that count towards the 5. Null between periods. */ period: (ReferralPeriod & { paid: number }) | null;
  /** Everything earned that was not lost: settled, owed, held and still usable. Credit that a free window took the place of is part of that window, not of this. */ earnedMinor: number;
  cashOwedMinor: number; creditMinor: number; heldMinor: number;
};

const sum = (lines: readonly RewardLine[], value: (line: RewardLine) => number) => lines.reduce((total, line) => total + value(line), 0);

export function referralStanding({ applications, rewards, settlements }: ReferralFacts, now: number): ReferralStanding {
  const rewardOf = new Map(rewards.map(reward => [reward.applicationId, reward]));
  const settledMinor = (applicationId: string, part: RewardPart) => settlements.filter(row => row.applicationId === applicationId && row.part === part).reduce((total, row) => total + row.amountMinor, 0);
  const line = (fact: Pick<RewardLine, "applicationId" | "part" | "kind" | "payee" | "amountMinor" | "earnedAt">, blocked?: RewardState): RewardLine => {
    const settled = settledMinor(fact.applicationId, fact.part), expiresAt = fact.kind === "credit" ? creditExpiry(fact.earnedAt) : null;
    const state = blocked ?? (settled >= fact.amountMinor ? "settled" : expiresAt && now >= ms(expiresAt) ? "expired" : "open");
    return { ...fact, settledMinor: settled, openMinor: state === "open" ? fact.amountMinor - settled : 0, expiresAt, state };
  };

  const lines: RewardLine[] = [], windows: FreeWindow[] = [], periods = referralPeriods(applications);
  // A used window keeps the parts it closed, whatever happens to its friends later, and closes no part that came after it.
  const partOf = (applicationId: string, part: RewardPart) => `${part}:${applicationId}`;
  const replaced = new Set(settlements.filter(row => row.kind === "window" && row.part !== "bonus").map(row => partOf(row.applicationId, row.part)));
  const creditUsed = (friends: readonly string[]) => settlements.filter(row => row.kind === "credit" && friends.includes(row.applicationId) && replaced.has(partOf(row.applicationId, row.part))).reduce((total, row) => total + row.amountMinor, 0);
  const counted = (period: ReferralPeriod) => period.applicationIds.flatMap(id => rewardOf.get(id) ?? [])
    .flatMap(reward => (reward.confirmed && reward.fullSince && ms(reward.fullSince) < ms(period.endsAt) ? [{ ...reward, fullSince: reward.fullSince }] : []))
    .sort((a, b) => ms(a.fullSince) - ms(b.fullSince) || a.applicationId.localeCompare(b.applicationId));
  for (const period of periods) {
    const key = period.applicationIds[0], five = counted(period).slice(0, REFERRALS_FOR_BONUS), fifth = five[REFERRALS_FOR_BONUS - 1];
    // Once per period: a bonus that was paid or used is the period's, also when its fifth friend changes. It can sit under any application of the period, because one that arrives late can start it earlier.
    const taken = settlements.find(row => row.part === "bonus" && period.applicationIds.includes(row.applicationId));
    if (taken?.kind === "window") {
      const earnedAt = fifth?.fullSince ?? period.startsAt, replaces = period.applicationIds.filter(id => replaced.has(partOf(id, "base")));
      windows.push({ applicationId: taken.applicationId, earnedAt, expiresAt: creditExpiry(earnedAt), state: "used", replaces, creditUsedMinor: creditUsed(replaces) });
    } else if (taken) lines.push(line({ applicationId: taken.applicationId, part: "bonus", kind: "cash", payee: taken.payee ?? fifth?.payee ?? "player", amountMinor: taken.amountMinor, earnedAt: fifth?.fullSince ?? period.startsAt }));
    // The bonus is earned when the fifth friend pays in full, so it follows the kind of that friend's reward.
    else if (fifth?.kind === "credit") {
      const credit = five.filter(reward => reward.kind === "credit").map(reward => reward.applicationId), expiresAt = creditExpiry(fifth.fullSince);
      credit.forEach(id => replaced.add(partOf(id, "base")).add(partOf(id, "upgrade")));
      windows.push({ applicationId: key, earnedAt: fifth.fullSince, expiresAt, state: now >= ms(expiresAt) ? "expired" : "open", replaces: credit, creditUsedMinor: creditUsed(credit) });
    } else if (fifth) lines.push(line({ applicationId: key, part: "bonus", kind: fifth.kind, payee: fifth.payee, amountMinor: REFERRAL_BONUS_MINOR, earnedAt: fifth.fullSince }));
  }
  for (const reward of rewards) {
    const { applicationId, kind, payee } = reward;
    const blocked = (part: RewardPart) => (!reward.confirmed ? (reward.fullSince ? "to_confirm" : "withdrawn") : replaced.has(partOf(applicationId, part)) ? "replaced" : !reward.fullSince ? "withdrawn" : undefined);
    const upgradeSettled = settledMinor(applicationId, "upgrade");
    lines.push(line({ applicationId, part: "base", kind, payee, amountMinor: reward.amountMinor, earnedAt: reward.paidAt }, blocked("base")));
    // The upgrade is the same friend's reward, so it is cash or credit as the first part is.
    if (reward.upgradedAt) lines.push(line({ applicationId, part: "upgrade", kind, payee, amountMinor: REWARD_UPGRADE_MINOR, earnedAt: ms(reward.upgradedAt) > ms(reward.paidAt) ? reward.upgradedAt : reward.paidAt }, blocked("upgrade")));
    // The upgrade's record was undone after its part was paid out or used: that stays, on its own or as part of the free window that charges it back.
    else if (upgradeSettled) lines.push(line({ applicationId, part: "upgrade", kind, payee, amountMinor: upgradeSettled, earnedAt: reward.paidAt }, blocked("upgrade") ?? "withdrawn"));
  }

  const current = periods.find(period => ms(period.startsAt) <= now && now < ms(period.endsAt));
  const inWindow = new Set(windows.filter(item => item.state !== "expired").flatMap(item => item.replaces));
  const open = (kind: RewardKind) => sum(lines, item => (item.kind === kind ? item.openMinor : 0));
  return {
    lines, windows, period: current ? { ...current, paid: counted(current).length } : null,
    earnedMinor: sum(lines, item => (item.state === "replaced" && inWindow.has(item.applicationId) ? 0 : item.settledMinor + item.openMinor)), cashOwedMinor: open("cash"), creditMinor: open("credit"), heldMinor: open("held"),
  };
}

/** The free window to use first, or null. */
export const openWindow = (standing: ReferralStanding): FreeWindow | null => standing.windows.filter(item => item.state === "open").sort((a, b) => ms(a.expiresAt) - ms(b.expiresAt))[0] ?? null;
/** The player's price for the next window with their credit, never below 0, and null when they have no price. With a free window: what they already used of the credit it replaces, else 0. */
export function priceAfterCredit(priceMinor: number | null, standing: ReferralStanding): number | null {
  const free = openWindow(standing);
  return priceMinor === null ? null : free ? Math.min(priceMinor, free.creditUsedMinor) : Math.max(priceMinor - standing.creditMinor, 0);
}

/** Usable credit in the order it is used: what expires first goes first. */
export const usableCredit = (standing: ReferralStanding): RewardLine[] =>
  standing.lines.filter(item => item.kind === "credit" && item.openMinor > 0).sort((a, b) => ms(a.expiresAt!) - ms(b.expiresAt!) || a.applicationId.localeCompare(b.applicationId));

/** The card's data. It goes to the browser, so it holds amounts and dates only: nothing about a friend. */
export type ReferralProgress = { paid: number; daysLeft: number; started: boolean; earned: string; /** By who the ledger says is paid. */ cash?: { payee: Payee; total: string; owed?: string }[]; credit?: { total: string; until: string; first?: string };
  freeUntil?: string; /** The credit already used that they still pay for the free window. */ freeExcept?: string; price?: CreditPrice };

/** `priceMinor`: the player's own next-window price (`ownNextWindow`), null when there is none to show. */
export function referralProgress(standing: ReferralStanding, priceMinor: number | null, now: number, zone?: string): ReferralProgress {
  const credit = usableCredit(standing), free = openWindow(standing), except = free && Math.min(priceMinor ?? free.creditUsedMinor, free.creditUsedMinor);
  const cash = (["player", "parent"] as const).flatMap(payee => {
    const mine = standing.lines.filter(item => item.kind === "cash" && item.payee === payee), total = sum(mine, item => item.settledMinor + item.openMinor), owed = sum(mine, item => item.openMinor);
    return total ? [{ payee, total: euroText(total), ...(owed ? { owed: euroText(owed) } : {}) }] : [];
  });
  const price = priceAfterCredit(priceMinor, standing), day = (iso: string) => playerDate(iso, zone);
  const firstDay = credit.length ? day(credit[0].expiresAt!) : "", first = credit.filter(item => day(item.expiresAt!) === firstDay);
  return {
    paid: Math.min(standing.period?.paid ?? 0, REFERRALS_FOR_BONUS), started: !!standing.period,
    daysLeft: standing.period ? Math.ceil((ms(standing.period.endsAt) - now) / DAY_MS) : REFERRAL_PERIOD_DAYS,
    earned: !standing.earnedMinor && standing.windows.some(item => item.state !== "expired") ? "Free window" : euroText(standing.earnedMinor),
    ...(cash.length ? { cash } : {}),
    ...(credit.length ? { credit: { total: euroText(standing.creditMinor), until: firstDay, ...(first.length < credit.length ? { first: euroText(sum(first, item => item.openMinor)) } : {}) } } : {}),
    ...(free ? { freeUntil: day(free.expiresAt) } : {}), ...(except ? { freeExcept: euroText(except) } : {}),
    ...(price === null ? {} : { price: { now: price ? euroText(price) : "Free", ...(price < priceMinor! ? { before: euroText(priceMinor!) } : {}) } }),
  };
}
