/**
 * A new-flow registration (plan 0108) keeps its money in `payment_plans` and `plan_payments`, not in the old ledger. Used by the player page, the Closer Dashboard and the
 * Approvals queue (which repeats the rule in SQL). Price is the bank transfer price, or the standard price once a card payment is recorded; verified is the sum of the recorded
 * payments that were not rejected. Null for an old-flow registration (no plan row).
 */
export async function newFlowSummary(database: D1Database, submissionId: string) {
  const row = await database.prepare(`SELECT p.bt_price_minor, p.standard_price_minor,
      COALESCE((SELECT SUM(amount_minor) FROM plan_payments WHERE submission_id = p.submission_id AND recorded_at IS NOT NULL AND rejected_at IS NULL), 0) AS verified,
      EXISTS (SELECT 1 FROM plan_payments WHERE submission_id = p.submission_id AND recorded_at IS NOT NULL AND rejected_at IS NULL AND method = 'card') AS card
    FROM payment_plans p WHERE p.submission_id = ?`).bind(submissionId).first<{ bt_price_minor: number; standard_price_minor: number; verified: number; card: number }>();
  if (!row) return null;
  const priceMinor = row.card ? row.standard_price_minor : row.bt_price_minor;
  return { priceMinor, verifiedMinor: row.verified, remainingMinor: Math.max(0, priceMinor - row.verified), currency: "EUR" };
}
