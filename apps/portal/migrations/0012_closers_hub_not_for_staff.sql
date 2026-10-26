-- Closer Dashboard (plan 0031).
-- 1. The dashboard is for the admin and Closer roles only, so the Closers hub is no longer given to staff. Data only: admins have every hub
--    without stored rows, and closers have none.
DELETE FROM user_hub_access WHERE hub = 'closers';

-- 2. A closer corrects a submission the approver sent back by sending a new one. This points the new submission at the one it replaces, so the
--    dashboard shows only the newer one. Additive: existing rows keep NULL.
ALTER TABLE onboarding_submissions ADD COLUMN resubmitted_from TEXT;
CREATE INDEX IF NOT EXISTS idx_onboarding_submissions_resubmitted_from ON onboarding_submissions(resubmitted_from);
-- The dashboard lists a closer's own submissions, newest first.
CREATE INDEX IF NOT EXISTS idx_onboarding_submissions_submitter ON onboarding_submissions(submitted_by_user_id, submitted_at DESC);
