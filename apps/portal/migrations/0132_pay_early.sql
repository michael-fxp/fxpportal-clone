-- Issue #762: "Pay the rest now" on Home. The mark that the player chose to pay the instalment now payable early. Additive only: four columns, no existing row changes.
-- The mark counts only while its instalment is the one payable now and its amount due is unchanged. Only POST /api/player/payment/pay-early writes it.
ALTER TABLE payment_plan_extras ADD COLUMN pay_early_seq INTEGER;
-- The instalment's amount due in euro cents when the player chose.
ALTER TABLE payment_plan_extras ADD COLUMN pay_early_due_minor INTEGER;
ALTER TABLE payment_plan_extras ADD COLUMN pay_early_at TEXT;
-- The account that pressed: the player, or a parent acting for the player.
ALTER TABLE payment_plan_extras ADD COLUMN pay_early_by TEXT;
