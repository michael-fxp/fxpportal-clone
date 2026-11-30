import { priceMaths } from "./pathway";

/**
 * Issue #226 (Portal Pack ch.3 and ch.5 §5.3): the "Add window 2 before you pay" upgrade on the payment screen. Pure: the rule for when the card shows, the copy, and the new
 * amounts. The server (server/package-upgrade.ts) checks the same rule again in one guarded write, so a stale page, a double click or a proof sent at the same moment changes nothing.
 * The price is the Two Window price frozen on the plan (`plan_pathway.two_window_minor`, the one the letter shows), never the live Price Book.
 */

/** Pack ch.3 screenshot, word for word. Always "window", never "move". */
export const UPGRADE_COPY = {
  eyebrow: "Before you pay",
  title: "One Window covers window 1 only",
  cardTitle: "Add window 2 before you pay",
  line: "Same team, a window 1 debrief, and a guaranteed opportunity in your next window.",
  button: "Upgrade to Two Window",
  note: "Only available before you pay. Once One Window is paid, window 2 is full price.",
  notCovered: "Not covered yet",
} as const;

/** What the rule reads from the plan. `openPayments` counts the plan_payments rows that are not rejected (a proof waiting or a part recorded). */
export type UpgradeFacts = {
  status: string; package: string; paymentOption: string; splitCustom: number; priceOverride: number; scheduleJson: string | null; paidInFullCard: number; paidInFullAt: string | null;
  letterVersion: string | null; oneWindowMinor: number | null; twoWindowMinor: number | null;
  expired: boolean; reopenRequestedAt: string | null; reopenedAt: string | null; openPayments: number;
  /** A plain split needs the Two Window row of the plan's own list whose full price is the frozen Two Window price (null: none, so no card). */
  splitRow: { id: string; firstMinor: number; secondMinor: number } | null;
};

/** Why the upgrade is not offered, or null when it is. The reasons are for logs and tests; the player only sees the card or not. */
export function upgradeBlock(facts: UpgradeFacts): string | null {
  if (facts.letterVersion !== "full") return "not_full_letter";
  if (facts.package !== "one_window") return "not_one_window";
  if (!facts.oneWindowMinor || !facts.twoWindowMinor || facts.twoWindowMinor <= facts.oneWindowMinor) return "no_prices";
  if (facts.status !== "awaiting_payment") return "status";
  if (facts.expired) return "expired";
  if (facts.reopenRequestedAt && !facts.reopenedAt) return "reopen_pending";
  if (facts.openPayments > 0) return "payment";
  if (facts.priceOverride !== 0 || facts.scheduleJson !== null || facts.splitCustom !== 0) return "custom";
  if (facts.paidInFullCard !== 0 || facts.paidInFullAt) return "paid_in_full";
  if (facts.paymentOption === "split" && !facts.splitRow) return "no_split_row";
  if (facts.paymentOption !== "split" && facts.paymentOption !== "full") return "option";
  return null;
}

/** The plan's amounts after the upgrade. In full: the Two Window price. Plain split: the Two Window row's two payments (their sum is the total) on the same list. */
export type UpgradeAmounts = { btMinor: number; standardMinor: number; firstMinor: number | null; secondMinor: number | null; priceRowId: string | null };
export function upgradeAmounts(facts: Pick<UpgradeFacts, "paymentOption" | "twoWindowMinor" | "splitRow">, currentRowId: string | null): UpgradeAmounts {
  const two = facts.twoWindowMinor!;
  if (facts.paymentOption === "split" && facts.splitRow) {
    const { firstMinor, secondMinor, id } = facts.splitRow;
    return { btMinor: firstMinor + secondMinor, standardMinor: two, firstMinor, secondMinor, priceRowId: id };
  }
  return { btMinor: two, standardMinor: two, firstMinor: null, secondMinor: null, priceRowId: facts.splitRow?.id ?? currentRowId };
}

/**
 * The card's numbers: the upgrade (Two Window − One Window, pack ch.5 §5.3) and the "after you pay" price. Jaden has not set the comeback price yet (#222 open decisions), so the
 * pack's assumption stands: window 2 after paying costs the One Window price.
 */
export const comebackMinor = (oneWindowMinor: number) => oneWindowMinor;
export const upgradeMinor = (oneWindowMinor: number, twoWindowMinor: number) => priceMaths(oneWindowMinor, twoWindowMinor).upgradeMinor;
