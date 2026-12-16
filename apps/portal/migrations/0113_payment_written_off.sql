-- Issue #594 (R3.1 spec 4.3): a bank transfer short by no more than the tolerance counts as paid in full, and the shortfall is written off. It is logged on the payment that
-- completed the instalment, in euros (`written_off_currency` is "EUR"), so the team can book it in Zoho. NULL: nothing was written off. Additive, no backfill.
ALTER TABLE plan_payments ADD COLUMN written_off_minor INTEGER CHECK (written_off_minor IS NULL OR written_off_minor > 0);
ALTER TABLE plan_payments ADD COLUMN written_off_currency TEXT CHECK (written_off_currency IS NULL OR written_off_currency = 'EUR');
