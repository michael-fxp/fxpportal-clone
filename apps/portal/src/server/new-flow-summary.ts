import { fullPriceMinor } from "@/lib/payment-plan";

/**
 * A new-flow registration (plan 0108) keeps its money in `payment_plans` and `plan_payments`, not in the old ledger. Used by the player page, the Closer Dashboard and the
 * Approvals queue (which repeats the rule in SQL). Price is the bank transfer price, or the standard price once a card payment is recorded; verified is the sum of the recorded
 * payments that were not rejected. Null for an old-flow registration (no plan row). Issue #718: also the plan's package and payment option, which the answers do not hold.
 */
export async function newFlowSummary(database: D1Database, submissionId: string) {
  const row = await database.prepare(`SELECT p.package, p.payment_option, p.bt_price_minor, p.standard_price_minor, p.saving_minor, p.paid_in_full_at IS NOT NULL AS paid_in_full,
      COALESCE((SELECT SUM(amount_minor) FROM plan_payments WHERE submission_id = p.submission_id AND recorded_at IS NOT NULL AND rejected_at IS NULL), 0) AS verified,
      EXISTS (SELECT 1 FROM plan_payments WHERE submission_id = p.submission_id AND recorded_at IS NOT NULL AND rejected_at IS NULL AND method = 'card') AS card
    FROM payment_plans p WHERE p.submission_id = ?`).bind(submissionId).first<{ package: string; payment_option: string; bt_price_minor: number; standard_price_minor: number; saving_minor: number; paid_in_full: number; verified: number; card: number }>();
  if (!row) return null;
  // Issue #174 with #178: a Price Book split paid in full ("I paid in full") costs the full price, not the split total.
  const priceMinor = row.card ? row.standard_price_minor : row.paid_in_full ? fullPriceMinor(row) : row.bt_price_minor;
  return { priceMinor, verifiedMinor: row.verified, remainingMinor: Math.max(0, priceMinor - row.verified), currency: "EUR", package: row.package, paymentOption: row.payment_option };
}
