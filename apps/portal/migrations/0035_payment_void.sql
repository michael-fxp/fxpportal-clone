-- Plan 0108 review fixes, round 2 (PR #150), item 2: Void recorded part. A funds reviewer corrects a mistyped recorded amount by voiding that part; it stops counting
-- (rejected_at is set too, so every recorded total leaves it out) and keeps who, when and why. Recorded money is never rejected as a proof.
ALTER TABLE plan_payments ADD COLUMN voided_at TEXT;
ALTER TABLE plan_payments ADD COLUMN void_reason TEXT;
