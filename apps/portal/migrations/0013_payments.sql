-- Payments ledger (plan 0037). Additive: no existing table changes. No triggers (tests/portal-db.ts splits migrations on the statement end).
-- `payments` is a double-entry ledger: one row per line, two lines per entry (a debit and a credit of the same amount) sharing entry_id.
-- Rows are never updated or deleted by the application: a mistake is undone by a reversal entry. Only src/server/payments-ledger.ts writes here,
-- both lines in one batch, which is what keeps debits equal to credits (SQLite cannot check that across rows). Check it by hand with:
--   SELECT entry_id FROM payments GROUP BY entry_id HAVING COUNT(*) <> 2 OR COUNT(DISTINCT side) <> 2 OR SUM(CASE side WHEN 'debit' THEN amount_minor ELSE -amount_minor END) <> 0;
-- Amounts are integer minor units (2 decimals for every currency). One currency per submission, fixed by its price entry.
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('debit', 'credit')),
  account TEXT NOT NULL CHECK (account IN ('sales', 'receivable', 'unverified_receipts', 'bank')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL CHECK (currency GLOB '[A-Z][A-Z][A-Z]'),
  submission_id TEXT NOT NULL REFERENCES onboarding_submissions(id),
  ghl_contact_id TEXT,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('price', 'payment_reported', 'payment_verified', 'reversal')),
  related_entry_id TEXT,
  paid_on TEXT CHECK (paid_on IS NULL OR paid_on GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  method TEXT,
  note TEXT CHECK (note IS NULL OR length(note) <= 1000),
  actor_user_id TEXT NOT NULL,
  entry_key TEXT,
  created_at TEXT NOT NULL,
  -- A verification and a reversal name the entry they act on; the other two do not.
  CHECK ((entry_type IN ('payment_verified', 'reversal')) = (related_entry_id IS NOT NULL)),
  -- A reversal needs a reason.
  CHECK (entry_type <> 'reversal' OR (note IS NOT NULL AND length(trim(note)) > 0)),
  -- Allowed (entry type, side, account) pairs of the three non-reversal types, so a verified line can never post to sales.
  CHECK (entry_type <> 'price' OR (side = 'debit' AND account = 'receivable') OR (side = 'credit' AND account = 'sales')),
  CHECK (entry_type <> 'payment_reported' OR (side = 'debit' AND account = 'unverified_receipts') OR (side = 'credit' AND account = 'receivable')),
  CHECK (entry_type <> 'payment_verified' OR (side = 'debit' AND account = 'bank') OR (side = 'credit' AND account = 'unverified_receipts'))
);
-- An entry has at most one debit and one credit line.
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_entry_side ON payments(entry_id, side);
-- A payment is verified once and an entry reversed once; a double click or a race fails here and is answered 409.
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_verified_once ON payments(related_entry_id, side) WHERE entry_type = 'payment_verified';
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_reversed_once ON payments(related_entry_id, side) WHERE entry_type = 'reversal';
-- Idempotent opening entries (for example open-price:<submissionId>): the same key cannot be posted twice.
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_entry_key ON payments(entry_key, side) WHERE entry_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_payments_submission ON payments(submission_id, created_at);
CREATE INDEX IF NOT EXISTS idx_payments_entry ON payments(entry_id);
CREATE INDEX IF NOT EXISTS idx_payments_related ON payments(related_entry_id);

-- The expected payments after the up-front one (amount and due date). An expectation, not a money movement, so it is not a ledger entry.
-- A new revision per change; rows are never edited. The only write after insert is stamping the approval once (approved_at IS NULL).
-- Split schedules need no approval (requires_approval = 0); Custom schedules do (1). The effective schedule is the highest revision that
-- needs no approval or has been approved; a newer revision still waiting changes nothing until an admin approves it.
CREATE TABLE IF NOT EXISTS payment_installments (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES onboarding_submissions(id),
  revision INTEGER NOT NULL CHECK (revision >= 1),
  seq INTEGER NOT NULL CHECK (seq >= 1 AND seq <= 12),
  due_date TEXT NOT NULL CHECK (due_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  requires_approval INTEGER NOT NULL CHECK (requires_approval IN (0, 1)),
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  approved_by_user_id TEXT,
  approved_at TEXT,
  CHECK ((approved_by_user_id IS NULL) = (approved_at IS NULL)),
  CHECK (requires_approval = 1 OR approved_at IS NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_installments_seq ON payment_installments(submission_id, revision, seq);
