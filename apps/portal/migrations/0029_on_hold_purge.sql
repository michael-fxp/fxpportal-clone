-- Issue #85: an on-hold registration (stored status 'rejected', shown as On hold) is anonymised 180 days after the decision.
-- purged_at marks a row the daily job has anonymised; such a row is left out of the Approvals queue and the closer lists.
ALTER TABLE onboarding_submissions ADD COLUMN purged_at TEXT;
