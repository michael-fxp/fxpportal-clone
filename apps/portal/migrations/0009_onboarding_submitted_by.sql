-- Onboarding is admin-only (plan 0022): record which admin entered each submission. Older rows came from the public form and keep NULL.
-- The email is a snapshot so the submission still says who entered it if the account is later renamed or removed.
ALTER TABLE onboarding_submissions ADD COLUMN submitted_by_user_id TEXT;
ALTER TABLE onboarding_submissions ADD COLUMN submitted_by_email TEXT;
