-- Issue #796 (epic #787): referral rewards. Additive only: three new tables, no existing table or row changes. No foreign keys, as in 0134. Amounts are EUR cents.
-- Nothing here pays, invoices or refunds: every row records what a person did, or a fact the amounts are worked out from (src/lib/referral-rewards.ts).

-- One reward per friend (the attributed application), written once the friend has paid in full. Frozen: when that was, the amount, cash or credit, and who is paid.
-- It changes only while nothing of it is settled: a held reward becomes cash or credit, and a friend whose payment was voided and who then paid again is paid from the new day.
-- Whether the plan is still paid in full is not stored: it is read from the payments.
-- paid_at: when the last money arrived, or when a short payment was accepted. kind: the referrer's status then ('held': neither Active nor Completed).
-- payee: 'parent' when the referrer was not proven to be 18 then. email_matched 0: found by a shared contact alone, so it counts only once an admin confirms it (confirmed_at).
-- removed_at: an admin removed it, for example after a refund.
CREATE TABLE referral_rewards (
  application_id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL UNIQUE,
  referrer_account_id TEXT NOT NULL,
  paid_at TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  kind TEXT NOT NULL CHECK (kind IN ('cash', 'credit', 'held')),
  payee TEXT NOT NULL CHECK (payee IN ('player', 'parent')),
  email_matched INTEGER NOT NULL CHECK (email_matched IN (0, 1)),
  created_at TEXT NOT NULL,
  confirmed_at TEXT,
  confirmed_by TEXT,
  removed_at TEXT,
  removed_by TEXT,
  removed_reason TEXT,
  CHECK ((confirmed_at IS NULL) = (confirmed_by IS NULL)),
  CHECK ((removed_at IS NULL) = (removed_by IS NULL) AND (removed_at IS NULL) = (removed_reason IS NULL))
);
CREATE INDEX idx_referral_rewards_referrer ON referral_rewards(referrer_account_id);

-- What a person recorded as paid out or used. Rows of one action share use_id and are undone together; an undone row stays as history.
-- part: 'base' and 'upgrade' are the two parts of a friend's reward; 'bonus' is the bonus of a 90-day period, under the period's first application.
-- kind 'window': the free window was used; its rows carry 0, one for the bonus and one for each part that it closed. payee: who the cash was paid to.
CREATE TABLE referral_settlements (
  id TEXT PRIMARY KEY,
  use_id TEXT NOT NULL,
  referrer_account_id TEXT NOT NULL,
  application_id TEXT NOT NULL,
  part TEXT NOT NULL CHECK (part IN ('base', 'upgrade', 'bonus')),
  kind TEXT NOT NULL CHECK (kind IN ('cash', 'credit', 'window')),
  amount_minor INTEGER NOT NULL CHECK ((kind = 'window' AND amount_minor = 0) OR (kind <> 'window' AND amount_minor > 0)),
  payee TEXT CHECK (payee IN ('player', 'parent')),
  settled_at TEXT NOT NULL,
  settled_by TEXT NOT NULL,
  undone_at TEXT,
  undone_by TEXT,
  CHECK ((undone_at IS NULL) = (undone_by IS NULL)),
  CHECK ((kind = 'cash') = (payee IS NOT NULL))
);
-- Held by the database: cash is paid once and a window is used once. Credit can be used in steps.
CREATE UNIQUE INDEX idx_referral_settled_once ON referral_settlements(application_id, part) WHERE undone_at IS NULL AND kind <> 'credit';
CREATE INDEX idx_referral_settlements_referrer ON referral_settlements(referrer_account_id);
CREATE INDEX idx_referral_settlements_use ON referral_settlements(use_id);

-- A One Window plan's paid upgrade to Two Windows, recorded by an admin, once per plan. membership_upgrade_requests (0066) is only the player's question. The plan itself does not change.
-- An undone row (recorded by mistake) stays as history and no longer counts.
CREATE TABLE membership_upgrade_payments (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  paid_on TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  recorded_by TEXT NOT NULL,
  undone_at TEXT,
  undone_by TEXT,
  CHECK ((undone_at IS NULL) = (undone_by IS NULL))
);
CREATE UNIQUE INDEX idx_membership_upgrade_paid_once ON membership_upgrade_payments(submission_id) WHERE undone_at IS NULL;
