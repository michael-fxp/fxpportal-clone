-- Plan 0108 review fixes, round 3 (PR #150). scheduled_sends.completed_at: a claimed send key is done only when its send finished (a claimed key without it is still in
-- flight, or was left by a crash; after a 10-minute lease it may be claimed again). Existing keys were all finished sends. payment_plans.activation_attempts and
-- activation_failed_at: the activation retry job counts its attempts and stops after 5, or at once on a permanent failure, with evidence and a notice to the funds reviewers.
ALTER TABLE scheduled_sends ADD COLUMN completed_at TEXT;
UPDATE scheduled_sends SET completed_at = sent_at;
ALTER TABLE payment_plans ADD COLUMN activation_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE payment_plans ADD COLUMN activation_failed_at TEXT;
