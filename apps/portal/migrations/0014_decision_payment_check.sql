-- Closer submission and admin approval (plan 0039). Additive: no existing column changes, no triggers (tests/portal-db.ts splits migrations on the statement end).
-- payment_check: the approver's tick "I verified the actual payment (not only the receipt)", stored with an approval (1). It is NULL for every older
-- decision and for a rejection or change request, which need no tick. The server refuses an approval without it.
ALTER TABLE onboarding_decisions ADD COLUMN payment_check INTEGER CHECK (payment_check IS NULL OR payment_check = 1);
-- The duplicate check on submit looks a player up by lower-cased email among pending and approved submissions (emails are stored lower-cased, but rows
-- from before that rule may not be, so the check compares lower(player_email)).
CREATE INDEX IF NOT EXISTS idx_onboarding_submissions_email_lower ON onboarding_submissions(lower(player_email), status);
