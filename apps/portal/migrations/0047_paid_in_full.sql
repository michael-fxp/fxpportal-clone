-- Issue #178: "I paid in full" on a split offer. Set when the player sends the first proof against the full-price quote (the split is kept in split_saved_json); cleared when that
-- proof is rejected or voided back to Awaiting payment. While set there is no second payment, no second-payment reminder and no overdue flag; Funds received closes the plan as Full.
-- Additive only.
ALTER TABLE payment_plans ADD COLUMN paid_in_full_at TEXT;
