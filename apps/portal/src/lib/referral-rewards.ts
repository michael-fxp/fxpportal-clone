import { euroText } from "./ghl-balance";
import { playerDate } from "./dates";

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
/** `stands`: the friend's plan is paid in full now and no admin removed the reward. `confirmed`: false while an admin still has to say that it is this friend's plan. */
export type RewardFact = { applicationId: string; paidAt: string; amountMinor: number; upgradedAt: string | null; kind: RewardKind; payee: Payee; confirmed: boolean; stands: boolean };
export type RewardPart = "base" | "upgrade" | "bonus";
/** A settlement that is not undone. */
export type SettlementFact = { applicationId: string; part: RewardPart; kind: "cash" | "credit" | "window"; amountMinor: number };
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
 * full, or an admin removed it; what was already settled stays with the referrer. `to_confirm`: not earned until an admin confirms it.
 */
export type RewardState = "open" | "settled" | "expired" | "replaced" | "withdrawn" | "to_confirm";
export type RewardLine = { applicationId: string; part: RewardPart; kind: RewardKind; payee: Payee; amountMinor: number; settledMinor: number; openMinor: number; earnedAt: string; expiresAt: string | null; state: RewardState };
/** `applicationId`: the first application of its period, the window's key. `replaces`: the friends whose credit it takes the place of. */
export type FreeWindow = { applicationId: string; earnedAt: string; expiresAt: string; state: "open" | "used" | "expired"; replaces: string[] };
export type ReferralStanding = {
  lines: RewardLine[]; windows: FreeWindow[];
  /** The period at `now`, with the friends that count towards the 5. Null between periods. */ period: (ReferralPeriod & { paid: number }) | null;
  /** Everything earned that was not lost: settled, owed, held and still usable. */ earnedMinor: number;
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
  // A used window keeps what it replaced, whatever happens to its friends later.
  const replaced = new Set(settlements.filter(row => row.kind === "window" && row.part !== "bonus").map(row => row.applicationId));
  const counted = (period: ReferralPeriod) => period.applicationIds.flatMap(id => rewardOf.get(id) ?? [])
    .filter(reward => reward.confirmed && reward.stands && ms(reward.paidAt) < ms(period.endsAt)).sort((a, b) => ms(a.paidAt) - ms(b.paidAt) || a.applicationId.localeCompare(b.applicationId));
  for (const period of periods) {
    const key = period.applicationIds[0], five = counted(period).slice(0, REFERRALS_FOR_BONUS), fifth = five[REFERRALS_FOR_BONUS - 1];
    // Once per period: a bonus that was paid or used is the period's, also when its fifth friend changes. It can sit under any application of the period, because one that arrives late can start it earlier.
    const taken = settlements.find(row => row.part === "bonus" && period.applicationIds.includes(row.applicationId));
    if (taken?.kind === "window") {
      const earnedAt = fifth?.paidAt ?? period.startsAt;
      windows.push({ applicationId: taken.applicationId, earnedAt, expiresAt: creditExpiry(earnedAt), state: "used", replaces: period.applicationIds.filter(id => replaced.has(id)) });
    } else if (taken) lines.push(line({ applicationId: taken.applicationId, part: "bonus", kind: "cash", payee: fifth?.payee ?? "player", amountMinor: taken.amountMinor, earnedAt: fifth?.paidAt ?? period.startsAt }));
    // The bonus is earned when the fifth friend pays in full, so it follows the kind of that friend's reward.
    else if (fifth?.kind === "credit") {
      const credit = five.filter(reward => reward.kind === "credit").map(reward => reward.applicationId), expiresAt = creditExpiry(fifth.paidAt);
      credit.forEach(id => replaced.add(id));
      windows.push({ applicationId: key, earnedAt: fifth.paidAt, expiresAt, state: now >= ms(expiresAt) ? "expired" : "open", replaces: credit });
    } else if (fifth) lines.push(line({ applicationId: key, part: "bonus", kind: fifth.kind, payee: fifth.payee, amountMinor: REFERRAL_BONUS_MINOR, earnedAt: fifth.paidAt }));
  }
  for (const reward of rewards) {
    const { applicationId, kind, payee } = reward;
    const blocked = !reward.confirmed ? "to_confirm" : replaced.has(applicationId) ? "replaced" : !reward.stands ? "withdrawn" : undefined;
    lines.push(line({ applicationId, part: "base", kind, payee, amountMinor: reward.amountMinor, earnedAt: reward.paidAt }, blocked));
    // The upgrade is the same friend's reward, so it is cash or credit as the first part is.
    if (reward.upgradedAt) lines.push(line({ applicationId, part: "upgrade", kind, payee, amountMinor: REWARD_UPGRADE_MINOR, earnedAt: ms(reward.upgradedAt) > ms(reward.paidAt) ? reward.upgradedAt : reward.paidAt }, blocked));
  }

  const current = periods.find(period => ms(period.startsAt) <= now && now < ms(period.endsAt));
  const open = (kind: RewardKind) => sum(lines, item => (item.kind === kind ? item.openMinor : 0));
  return {
    lines, windows, period: current ? { ...current, paid: counted(current).length } : null,
    earnedMinor: sum(lines, item => item.settledMinor + item.openMinor), cashOwedMinor: open("cash"), creditMinor: open("credit"), heldMinor: open("held"),
  };
}

/** The free window to use first, or null. */
export const openWindow = (standing: ReferralStanding): FreeWindow | null => standing.windows.filter(item => item.state === "open").sort((a, b) => ms(a.expiresAt) - ms(b.expiresAt))[0] ?? null;
/** The player's price for the next window with their credit: 0 with a free window, never below 0, and null when they have no price. */
export const priceAfterCredit = (priceMinor: number | null, standing: ReferralStanding): number | null =>
  priceMinor === null ? null : openWindow(standing) ? 0 : Math.max(priceMinor - standing.creditMinor, 0);

/** Usable credit in the order it is used: what expires first goes first. */
export const usableCredit = (standing: ReferralStanding): RewardLine[] =>
  standing.lines.filter(item => item.kind === "credit" && item.openMinor > 0).sort((a, b) => ms(a.expiresAt!) - ms(b.expiresAt!) || a.applicationId.localeCompare(b.applicationId));

/** The card's data. It goes to the browser, so it holds amounts and dates only: nothing about a friend. */
export type ReferralProgress = { paid: number; daysLeft: number; started: boolean; earned: string; cash?: { total: string; owed?: string }; credit?: { total: string; until: string; first?: string }; freeUntil?: string; price?: { now: string; before?: string } };

/** `priceMinor`: the player's own next-window price (`ownNextWindow`), null when there is none to show. */
export function referralProgress(standing: ReferralStanding, priceMinor: number | null, now: number, zone?: string): ReferralProgress {
  const cash = sum(standing.lines, item => (item.kind === "cash" ? item.settledMinor + item.openMinor : 0)), credit = usableCredit(standing), free = openWindow(standing);
  const price = priceAfterCredit(priceMinor, standing), day = (iso: string) => playerDate(iso, zone);
  const firstDay = credit.length ? day(credit[0].expiresAt!) : "", first = credit.filter(item => day(item.expiresAt!) === firstDay);
  return {
    paid: Math.min(standing.period?.paid ?? 0, REFERRALS_FOR_BONUS), started: !!standing.period,
    daysLeft: standing.period ? Math.ceil((ms(standing.period.endsAt) - now) / DAY_MS) : REFERRAL_PERIOD_DAYS,
    earned: !standing.earnedMinor && standing.windows.some(item => item.state !== "expired") ? "Free window" : euroText(standing.earnedMinor),
    ...(cash ? { cash: { total: euroText(cash), ...(standing.cashOwedMinor ? { owed: euroText(standing.cashOwedMinor) } : {}) } } : {}),
    ...(credit.length ? { credit: { total: euroText(standing.creditMinor), until: firstDay, ...(first.length < credit.length ? { first: euroText(sum(first, item => item.openMinor)) } : {}) } } : {}),
    ...(free ? { freeUntil: day(free.expiresAt) } : {}),
    ...(price === null ? {} : { price: { now: price ? euroText(price) : "Free", ...(price < priceMinor! ? { before: euroText(priceMinor!) } : {}) } }),
  };
}
