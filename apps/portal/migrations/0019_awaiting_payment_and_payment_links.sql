-- Awaiting payment and the one-time payment link (plan 0067, rebuilt from the design of plan 0063). Numbered 0019: 0015 to 0017 belong to branches that were not merged. Migrations 0001-0018 are not edited.
-- 1. A new status, `awaiting_payment`: the form is saved, no receipt yet. SQLite cannot alter a CHECK constraint, so onboarding_submissions is rebuilt as 0008 did: every row is copied unchanged
--    (status included, so no existing row becomes awaiting_payment), the indexes are recreated, and the three tables that point at it (onboarding_decisions, payments, payment_installments) are stashed,
--    emptied while the parent is swapped and restored, as 0018 did for account. The column order is the one the table has today (0008, then 0009, 0012 and 0018 added columns at the end).
-- 2. `payment_links`: the player's one-time upload link. Only the SHA-256 of the token is stored. At most one link per submission is open (not used, not revoked): a new link revokes the old one in the same batch,
--    and the partial unique index makes a race lose cleanly. expires_at is 24 hours after sending. payment_url is the optional provider payment link the sender pasted (https only), shown to the player as Pay now.
PRAGMA defer_foreign_keys=on;
CREATE TABLE _stash_onboarding_decisions AS SELECT * FROM onboarding_decisions;
CREATE TABLE _stash_payments AS SELECT * FROM payments;
CREATE TABLE _stash_payment_installments AS SELECT * FROM payment_installments;
DELETE FROM onboarding_decisions;
DELETE FROM payments;
DELETE FROM payment_installments;
CREATE TABLE onboarding_submissions_new (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  player_email TEXT NOT NULL,
  guardian_email TEXT,
  ghl_contact_id TEXT,
  answers_json TEXT NOT NULL,
  files_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN ('awaiting_payment', 'pending_review', 'approved', 'changes_requested', 'rejected')),
  submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  version INTEGER NOT NULL DEFAULT 1,
  reviewed_by_user_id TEXT,
  decided_at TEXT,
  decision_reason TEXT CHECK (decision_reason IS NULL OR length(decision_reason) <= 1000),
  submitted_by_user_id TEXT,
  submitted_by_email TEXT,
  resubmitted_from TEXT,
  player_account_id TEXT,
  CHECK (status <> 'approved' OR ghl_contact_id IS NOT NULL)
);
INSERT INTO onboarding_submissions_new (id, created_at, player_email, guardian_email, ghl_contact_id, answers_json, files_json, status, submitted_at, updated_at, version, reviewed_by_user_id, decided_at, decision_reason, submitted_by_user_id, submitted_by_email, resubmitted_from, player_account_id)
  SELECT id, created_at, player_email, guardian_email, ghl_contact_id, answers_json, files_json, status, submitted_at, updated_at, version, reviewed_by_user_id, decided_at, decision_reason, submitted_by_user_id, submitted_by_email, resubmitted_from, player_account_id
  FROM onboarding_submissions;
DROP TABLE onboarding_submissions;
ALTER TABLE onboarding_submissions_new RENAME TO onboarding_submissions;
CREATE INDEX IF NOT EXISTS idx_onboarding_submissions_email ON onboarding_submissions(player_email, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_onboarding_submissions_created ON onboarding_submissions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_onboarding_submissions_status ON onboarding_submissions(status, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_onboarding_submissions_email_lower ON onboarding_submissions(lower(player_email), status);
CREATE INDEX IF NOT EXISTS idx_onboarding_submissions_resubmitted_from ON onboarding_submissions(resubmitted_from);
CREATE INDEX IF NOT EXISTS idx_onboarding_submissions_submitter ON onboarding_submissions(submitted_by_user_id, submitted_at DESC);
INSERT INTO onboarding_decisions SELECT * FROM _stash_onboarding_decisions;
INSERT INTO payments SELECT * FROM _stash_payments;
INSERT INTO payment_installments SELECT * FROM _stash_payment_installments;
DROP TABLE _stash_onboarding_decisions;
DROP TABLE _stash_payments;
DROP TABLE _stash_payment_installments;
CREATE TABLE payment_links (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES onboarding_submissions(id),
  token_hash TEXT NOT NULL UNIQUE,
  payment_url TEXT CHECK (payment_url IS NULL OR (payment_url LIKE 'https://%' AND length(payment_url) <= 2000)),
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  sent_at TEXT,
  send_error TEXT,
  used_at TEXT,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_payment_links_submission ON payment_links(submission_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_links_open ON payment_links(submission_id) WHERE used_at IS NULL AND revoked_at IS NULL;
