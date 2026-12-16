-- Issue #592 (R3.1 spec 7.3 and 7.4): the R3 settings and one admin flags list. Additive: one new table, plus one settings row copied.
-- The settings need no table (portal_settings, migration 0033). The tolerance cap is the existing flat tolerance: the row `fx_tolerance_minor` (when the funds approver changed it)
-- is copied to `short_payment_tolerance_cap_minor`, and a save of either writes both. A database with no `fx_tolerance_minor` row gets the default (15.00) from the code.
INSERT OR IGNORE INTO portal_settings (key, value, updated_at, updated_by)
  SELECT 'short_payment_tolerance_cap_minor', value, updated_at, updated_by FROM portal_settings WHERE key = 'fx_tolerance_minor';

-- admin_flags: what the team has to look at (spec 7.3), one row per thing that happened. kind: the six flags of the spec (lib/admin-flags.ts has the titles).
-- once_key: the same event raises one flag only (UNIQUE, so raising it again changes nothing). details_json: what happened, such as due, received and balance.
-- A flag belongs to a player account, a registration or both (at least one). resolved_at and resolved_by are set when staff resolve it; an open flag has neither.
CREATE TABLE admin_flags (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('short_payment_over_tolerance', 'checkins_missed_two', 'decline_reason_review', 'matched_opportunity_declined', 'second_payment_overdue', 'payment_28_days_overdue')),
  account_id TEXT REFERENCES account(id) ON DELETE CASCADE,
  submission_id TEXT REFERENCES onboarding_submissions(id) ON DELETE CASCADE,
  details_json TEXT NOT NULL DEFAULT '{}',
  once_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  resolved_by TEXT,
  CHECK (account_id IS NOT NULL OR submission_id IS NOT NULL),
  CHECK ((resolved_at IS NULL) = (resolved_by IS NULL))
);
-- The list reads open flags oldest first; the dashboard counts them.
CREATE INDEX idx_admin_flags_open ON admin_flags(resolved_at, created_at);
CREATE INDEX idx_admin_flags_account ON admin_flags(account_id);
CREATE INDEX idx_admin_flags_submission ON admin_flags(submission_id);
