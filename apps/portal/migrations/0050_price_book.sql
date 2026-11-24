-- Issue #174, "Price Book". Existing plans keep their rows and amounts; plan_payments is rebuilt (section 4) with every row kept.
-- 1. price_lists: a named price list (Main, Declan, Kaz). price_list_closers: each closer is assigned to at most one list (primary key on the account id; the API checks
--    the account is an active closer or admin, and accounts are disabled, not deleted).
-- 2. price_book_rows: one program on one list, with the full price and the two split payments, in EUR cents. archived = 1 hides the row from the closer form;
--    a row is never deleted, so a plan's price_row_id always names a row. The split total may be higher than the full price (every seeded row is).
-- 3. payment_plans gets the price snapshot: the row and list it came from (price_row_id, price_list_name), price_override (1 when the closer typed a custom amount,
--    edited the instalments or chose a Custom plan; such a plan waits for approval, as split_custom does), schedule_json (an approved Custom schedule:
--    [{ "amountMinor": n, "dueOn": "YYYY-MM-DD" }, ...], NULL otherwise), next_seq (the later instalment now payable, 2 for a plain split) and next_due_minor
--    (its amount; NULL means split_second_minor). The amounts are copied when the offer is created, so editing the Price Book never changes a live offer.
CREATE TABLE price_lists (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(name)) BETWEEN 1 AND 80),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE price_list_closers (
  account_id TEXT PRIMARY KEY,
  list_id TEXT NOT NULL REFERENCES price_lists(id),
  assigned_at TEXT NOT NULL,
  assigned_by TEXT
);
CREATE INDEX price_list_closers_list ON price_list_closers(list_id);
CREATE TABLE price_book_rows (
  id TEXT PRIMARY KEY,
  list_id TEXT NOT NULL REFERENCES price_lists(id),
  program TEXT NOT NULL CHECK (program IN ('one_window', 'two_window')),
  currency TEXT NOT NULL DEFAULT 'EUR' CHECK (currency = 'EUR'),
  full_minor INTEGER NOT NULL CHECK (full_minor > 0),
  first_minor INTEGER NOT NULL CHECK (first_minor > 0),
  second_minor INTEGER NOT NULL CHECK (second_minor > 0),
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);
CREATE INDEX price_book_rows_list ON price_book_rows(list_id, archived);

-- The brief's lists (5.3), in EUR: Main and Declan share the same prices; Kaz has its own.
INSERT INTO price_lists(id, name, created_at, updated_at) VALUES
  ('pl-main', 'Main', '2026-11-21T00:00:00.000Z', '2026-11-21T00:00:00.000Z'),
  ('pl-declan', 'Declan', '2026-11-21T00:00:00.000Z', '2026-11-21T00:00:00.000Z'),
  ('pl-kaz', 'Kaz', '2026-11-21T00:00:00.000Z', '2026-11-21T00:00:00.000Z');
INSERT INTO price_book_rows(id, list_id, program, full_minor, first_minor, second_minor, created_at, updated_at) VALUES
  ('pr-main-one', 'pl-main', 'one_window', 160000, 100000, 70000, '2026-11-21T00:00:00.000Z', '2026-11-21T00:00:00.000Z'),
  ('pr-main-two', 'pl-main', 'two_window', 250000, 160000, 100000, '2026-11-21T00:00:00.000Z', '2026-11-21T00:00:00.000Z'),
  ('pr-declan-one', 'pl-declan', 'one_window', 160000, 100000, 70000, '2026-11-21T00:00:00.000Z', '2026-11-21T00:00:00.000Z'),
  ('pr-declan-two', 'pl-declan', 'two_window', 250000, 160000, 100000, '2026-11-21T00:00:00.000Z', '2026-11-21T00:00:00.000Z'),
  ('pr-kaz-one', 'pl-kaz', 'one_window', 139900, 69900, 80000, '2026-11-21T00:00:00.000Z', '2026-11-21T00:00:00.000Z'),
  ('pr-kaz-two', 'pl-kaz', 'two_window', 219900, 139900, 90000, '2026-11-21T00:00:00.000Z', '2026-11-21T00:00:00.000Z');

ALTER TABLE payment_plans ADD COLUMN price_row_id TEXT;
ALTER TABLE payment_plans ADD COLUMN price_list_name TEXT;
ALTER TABLE payment_plans ADD COLUMN price_override INTEGER NOT NULL DEFAULT 0 CHECK (price_override IN (0, 1));
ALTER TABLE payment_plans ADD COLUMN schedule_json TEXT;
ALTER TABLE payment_plans ADD COLUMN next_seq INTEGER NOT NULL DEFAULT 2 CHECK (next_seq >= 2);
ALTER TABLE payment_plans ADD COLUMN next_due_minor INTEGER CHECK (next_due_minor IS NULL OR next_due_minor > 0);

PRAGMA defer_foreign_keys=on;
-- 4. plan_payments.seq allowed 1 and 2 only. A Custom plan has up to 12 instalments, each with its own proof and recording, so the table is rebuilt with seq 1 to 12
--    (the rows, the columns and the indexes are kept as they were,
--    including the columns of migrations 0046 and 0049). plan_invoices (migration 0046, references plan_payments) is rebuilt the same way: its seq allowed 1 and 2 only.
CREATE TABLE plan_payments_new (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES onboarding_submissions(id),
  seq INTEGER NOT NULL CHECK (seq BETWEEN 1 AND 12),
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
  created_at TEXT NOT NULL,
  voided_at TEXT,
  void_reason TEXT,
  currency TEXT CHECK (currency IS NULL OR length(currency) = 3),
  received_minor INTEGER CHECK (received_minor IS NULL OR received_minor > 0),
  no_invoice INTEGER NOT NULL DEFAULT 0 CHECK (no_invoice IN (0, 1)),
  paid_rate TEXT,
  declared_currency TEXT,
  declared_amount_minor INTEGER
);
INSERT INTO plan_payments_new(id, submission_id, seq, file_key, file_type, file_size, uploaded_at, checked_at, checked_by, rejected_at, rejected_by, reject_reason, method, amount_minor,
    received_on, shopify_order, recorded_at, recorded_by, check_flag_at, funds_flag_at, created_at, voided_at, void_reason, currency, received_minor, no_invoice, paid_rate,
    declared_currency, declared_amount_minor)
  SELECT id, submission_id, seq, file_key, file_type, file_size, uploaded_at, checked_at, checked_by, rejected_at, rejected_by, reject_reason, method, amount_minor,
    received_on, shopify_order, recorded_at, recorded_by, check_flag_at, funds_flag_at, created_at, voided_at, void_reason, currency, received_minor, no_invoice, paid_rate,
    declared_currency, declared_amount_minor FROM plan_payments;
DROP TABLE plan_payments;
ALTER TABLE plan_payments_new RENAME TO plan_payments;
CREATE INDEX idx_plan_payments_submission ON plan_payments(submission_id, seq, created_at);
CREATE UNIQUE INDEX uq_plan_payments_pending ON plan_payments(submission_id, seq) WHERE rejected_at IS NULL AND recorded_at IS NULL;

CREATE TABLE plan_invoices_new (
  payment_id TEXT PRIMARY KEY REFERENCES plan_payments(id),
  submission_id TEXT NOT NULL REFERENCES onboarding_submissions(id),
  seq INTEGER NOT NULL CHECK (seq BETWEEN 1 AND 12),
  status TEXT NOT NULL CHECK (status IN ('waiting_details', 'waiting_vat', 'ready', 'issuing', 'issued', 'failed', 'void_pending')),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  vat INTEGER CHECK (vat IS NULL OR vat IN (0, 1)),
  zoho_invoice_id TEXT,
  invoice_number TEXT,
  zoho_payment_id TEXT,
  pdf_key TEXT,
  emailed_at TEXT,
  issued_at TEXT,
  claim TEXT,
  claimed_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  failed_notified_at TEXT,
  void_requested_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
INSERT INTO plan_invoices_new SELECT payment_id, submission_id, seq, status, currency, amount_minor, vat, zoho_invoice_id, invoice_number, zoho_payment_id, pdf_key, emailed_at, issued_at,
  claim, claimed_at, attempts, last_error, failed_notified_at, void_requested_at, created_at, updated_at FROM plan_invoices;
DROP TABLE plan_invoices;
ALTER TABLE plan_invoices_new RENAME TO plan_invoices;
CREATE INDEX plan_invoices_submission ON plan_invoices(submission_id);
CREATE INDEX plan_invoices_status ON plan_invoices(status);
