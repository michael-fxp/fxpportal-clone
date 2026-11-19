-- Post-onboarding payment flow (issue #145, plan 0108). Back up D1 first. The full schema for plans 1 to 3 is made here, so plans 2 and 3 need no table change.
-- 1. onboarding_submissions is rebuilt as 0019 did (SQLite cannot alter a CHECK): the four tables that point at it are stashed, emptied while the parent is swapped and restored, every row is copied
--    unchanged and the indexes are recreated. New: the statuses proof_uploaded, card_requested, card_link_sent, funds_received, and flow_version (1 = old flow, 2 = new flow). Every existing row is 1.
-- 2. payment_plans: the closer setup, the reference, the terms acceptance, the fixed FX rate, Funds received and the flag and reminder timestamps (one row per new-flow submission).
-- 3. plan_payments: one row per proof upload or recorded payment. 4. card_requests. 5. plan_events: the evidence log. 6. scheduled_sends: the no-duplicate guard of the scheduled jobs.
-- 7. portal_settings: the new-flow switch, bank details per currency and FX rates. 8. account.is_funds_reviewer: the Funds received permission (Head of Ops, Lore).
PRAGMA defer_foreign_keys=on;
CREATE TABLE _stash_onboarding_decisions AS SELECT * FROM onboarding_decisions;
CREATE TABLE _stash_payments AS SELECT * FROM payments;
CREATE TABLE _stash_payment_installments AS SELECT * FROM payment_installments;
CREATE TABLE _stash_payment_links AS SELECT * FROM payment_links;
DELETE FROM onboarding_decisions;
DELETE FROM payments;
DELETE FROM payment_installments;
DELETE FROM payment_links;
CREATE TABLE onboarding_submissions_new (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  player_email TEXT NOT NULL,
  guardian_email TEXT,
  ghl_contact_id TEXT,
  answers_json TEXT NOT NULL,
  files_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN ('awaiting_payment', 'pending_review', 'approved', 'changes_requested', 'rejected', 'proof_uploaded', 'card_requested', 'card_link_sent', 'funds_received')),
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
  purged_at TEXT,
  flow_version INTEGER NOT NULL DEFAULT 1 CHECK (flow_version IN (1, 2)),
  CHECK (status <> 'approved' OR ghl_contact_id IS NOT NULL),
  CHECK (flow_version = 2 OR status IN ('awaiting_payment', 'pending_review', 'approved', 'changes_requested', 'rejected')),
  CHECK (flow_version = 1 OR status IN ('awaiting_payment', 'proof_uploaded', 'card_requested', 'card_link_sent', 'funds_received', 'approved', 'rejected'))
);
INSERT INTO onboarding_submissions_new (id, created_at, player_email, guardian_email, ghl_contact_id, answers_json, files_json, status, submitted_at, updated_at, version, reviewed_by_user_id, decided_at, decision_reason, submitted_by_user_id, submitted_by_email, resubmitted_from, player_account_id, purged_at, flow_version)
  SELECT id, created_at, player_email, guardian_email, ghl_contact_id, answers_json, files_json, status, submitted_at, updated_at, version, reviewed_by_user_id, decided_at, decision_reason, submitted_by_user_id, submitted_by_email, resubmitted_from, player_account_id, purged_at, 1
  FROM onboarding_submissions;
DROP TABLE onboarding_submissions;
ALTER TABLE onboarding_submissions_new RENAME TO onboarding_submissions;
CREATE INDEX IF NOT EXISTS idx_onboarding_submissions_email ON onboarding_submissions(player_email, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_onboarding_submissions_created ON onboarding_submissions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_onboarding_submissions_status ON onboarding_submissions(status, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_onboarding_submissions_email_lower ON onboarding_submissions(lower(player_email), status);
CREATE INDEX IF NOT EXISTS idx_onboarding_submissions_resubmitted_from ON onboarding_submissions(resubmitted_from);
CREATE INDEX IF NOT EXISTS idx_onboarding_submissions_submitter ON onboarding_submissions(submitted_by_user_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_onboarding_submissions_account ON onboarding_submissions(player_account_id, flow_version);
INSERT INTO onboarding_decisions SELECT * FROM _stash_onboarding_decisions;
INSERT INTO payments SELECT * FROM _stash_payments;
INSERT INTO payment_installments SELECT * FROM _stash_payment_installments;
INSERT INTO payment_links SELECT * FROM _stash_payment_links;
DROP TABLE _stash_onboarding_decisions;
DROP TABLE _stash_payments;
DROP TABLE _stash_payment_installments;
DROP TABLE _stash_payment_links;
CREATE TABLE payment_plans (
  submission_id TEXT PRIMARY KEY REFERENCES onboarding_submissions(id),
  public_code TEXT NOT NULL UNIQUE CHECK (length(public_code) = 6),
  reference TEXT NOT NULL UNIQUE,
  package TEXT NOT NULL CHECK (package IN ('one_window', 'two_window')),
  windows TEXT NOT NULL CHECK (length(windows) <= 200),
  payment_option TEXT NOT NULL CHECK (payment_option IN ('full', 'split')),
  bt_price_minor INTEGER NOT NULL CHECK (bt_price_minor > 0),
  standard_price_minor INTEGER NOT NULL,
  saving_minor INTEGER NOT NULL,
  split_first_minor INTEGER,
  split_second_minor INTEGER,
  split_due_date TEXT,
  split_custom INTEGER NOT NULL DEFAULT 0,
  offer_expires_on TEXT NOT NULL,
  country TEXT NOT NULL,
  settlement_currency TEXT NOT NULL,
  payer_name TEXT NOT NULL,
  payer_email TEXT NOT NULL,
  payer_whatsapp TEXT NOT NULL,
  split_approved_at TEXT,
  split_approved_by TEXT,
  split_declined_at TEXT,
  split_decline_reason TEXT,
  activated_at TEXT,
  letter_sent_at TEXT,
  invite_sent_at TEXT,
  terms_accepted_at TEXT,
  terms_version TEXT,
  fx_currency TEXT,
  fx_rate TEXT,
  fx_fixed_at TEXT,
  funds_received_at TEXT,
  funds_received_by TEXT,
  first_funds_on TEXT,
  paid_in_full_card INTEGER NOT NULL DEFAULT 0,
  split_saved_json TEXT,
  reminder_1d_at TEXT,
  reminder_3d_at TEXT,
  reminder_expiry_at TEXT,
  closer_flag_at TEXT,
  second_reminder_7d_at TEXT,
  second_reminder_2d_at TEXT,
  second_reminder_due_at TEXT,
  overdue_flag_at TEXT,
  overdue_cleared_at TEXT,
  welcome_sent_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (payment_option = 'full' OR (split_first_minor > 0 AND split_second_minor > 0 AND split_first_minor + split_second_minor = bt_price_minor))
);
CREATE TABLE plan_payments (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES onboarding_submissions(id),
  seq INTEGER NOT NULL CHECK (seq IN (1, 2)),
  file_key TEXT,
  file_type TEXT,
  file_size INTEGER,
  uploaded_at TEXT,
  checked_at TEXT,
  checked_by TEXT,
  rejected_at TEXT,
  rejected_by TEXT,
  reject_reason TEXT CHECK (reject_reason IS NULL OR length(reject_reason) <= 1000),
  method TEXT CHECK (method IS NULL OR method IN ('bank_transfer', 'card')),
  amount_minor INTEGER CHECK (amount_minor IS NULL OR amount_minor > 0),
  received_on TEXT,
  shopify_order TEXT,
  recorded_at TEXT,
  recorded_by TEXT,
  check_flag_at TEXT,
  funds_flag_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_plan_payments_submission ON plan_payments(submission_id, seq, created_at);
CREATE UNIQUE INDEX uq_plan_payments_open ON plan_payments(submission_id, seq) WHERE rejected_at IS NULL;
CREATE TABLE card_requests (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES onboarding_submissions(id),
  reason TEXT NOT NULL CHECK (reason IN ('no_international', 'fees', 'prefer_card', 'other')),
  other_text TEXT CHECK (other_text IS NULL OR length(other_text) <= 1000),
  tick_terms INTEGER NOT NULL CHECK (tick_terms = 1),
  tick_cardholder INTEGER NOT NULL CHECK (tick_cardholder = 1),
  requested_at TEXT NOT NULL,
  action TEXT CHECK (action IS NULL OR action IN ('approved', 'declined', 'contact_first', 'returned')),
  acted_at TEXT,
  acted_by TEXT,
  first_action_at TEXT,
  decline_reason TEXT CHECK (decline_reason IS NULL OR length(decline_reason) <= 1000),
  invoice_url TEXT CHECK (invoice_url IS NULL OR (invoice_url LIKE 'https://%' AND length(invoice_url) <= 2000)),
  invoice_sent_at TEXT,
  invoice_cancelled_at TEXT,
  flag_at TEXT,
  closed_at TEXT
);
CREATE INDEX idx_card_requests_submission ON card_requests(submission_id, requested_at);
CREATE UNIQUE INDEX uq_card_requests_open ON card_requests(submission_id) WHERE closed_at IS NULL;
CREATE TABLE plan_events (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES onboarding_submissions(id),
  at TEXT NOT NULL,
  kind TEXT NOT NULL,
  actor_user_id TEXT,
  detail_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX idx_plan_events_submission ON plan_events(submission_id, at);
CREATE TABLE scheduled_sends (
  key TEXT PRIMARY KEY,
  sent_at TEXT NOT NULL
);
CREATE TABLE portal_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);
ALTER TABLE account ADD COLUMN is_funds_reviewer INTEGER NOT NULL DEFAULT 0;
