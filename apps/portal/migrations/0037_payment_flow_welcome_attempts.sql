-- Plan 0108 review fixes, round 4 (PR #150). payment_plans.welcome_attempts and welcome_failed_at: the welcome retry job counts its attempts (fewest first) and stops after 5,
-- with a welcome_failed evidence event and a notice to the funds reviewers, as the activation retries do (0036). A funds reviewer can clear both with "Retry welcome".
ALTER TABLE payment_plans ADD COLUMN welcome_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE payment_plans ADD COLUMN welcome_failed_at TEXT;
