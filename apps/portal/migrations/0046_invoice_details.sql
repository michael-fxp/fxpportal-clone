-- Issue #176: invoice details, the VAT decision and the Zoho Books invoices of the new payment flow.
-- invoice_details: what the player gives on "Generate your Confirmed Payment Invoice", once per registration, read only after the submit. zoho_contact_id is the Zoho Books contact.
CREATE TABLE invoice_details (
  submission_id TEXT PRIMARY KEY REFERENCES onboarding_submissions(id),
  account_id TEXT NOT NULL,
  legal_name TEXT NOT NULL CHECK (length(legal_name) BETWEEN 1 AND 200),
  street TEXT NOT NULL CHECK (length(street) BETWEEN 1 AND 300),
  city TEXT NOT NULL CHECK (length(city) BETWEEN 1 AND 120),
  postcode TEXT NOT NULL CHECK (length(postcode) BETWEEN 1 AND 30),
  country TEXT NOT NULL CHECK (length(country) = 2),
  email TEXT NOT NULL CHECK (length(email) BETWEEN 3 AND 254),
  confirm_text TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  zoho_contact_id TEXT
);
-- plan_invoices: one Zoho Books invoice per confirmed receipt (a plan_payments row), keyed by the payment ID so a retry never makes a second one.
-- The steps (contact, invoice, payment, PDF, email) store their result as they finish, so a retry resumes. void_pending: the payment was voided after the invoice was made.
CREATE TABLE plan_invoices (
  payment_id TEXT PRIMARY KEY REFERENCES plan_payments(id),
  submission_id TEXT NOT NULL REFERENCES onboarding_submissions(id),
  seq INTEGER NOT NULL CHECK (seq IN (1, 2)),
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
CREATE INDEX plan_invoices_submission ON plan_invoices(submission_id);
CREATE INDEX plan_invoices_status ON plan_invoices(status);
-- The currency and the amount actually received, for the invoice. amount_minor stays the euro amount that counts toward the price.
ALTER TABLE plan_payments ADD COLUMN currency TEXT CHECK (currency IS NULL OR length(currency) = 3);
ALTER TABLE plan_payments ADD COLUMN received_minor INTEGER CHECK (received_minor IS NULL OR received_minor > 0);
-- No backfill (decision Q13): receipts already confirmed before this migration get no invoice.
ALTER TABLE plan_payments ADD COLUMN no_invoice INTEGER NOT NULL DEFAULT 0 CHECK (no_invoice IN (0, 1));
UPDATE plan_payments SET no_invoice = 1 WHERE recorded_at IS NOT NULL AND (seq = 2 OR EXISTS (SELECT 1 FROM payment_plans p WHERE p.submission_id = plan_payments.submission_id AND p.funds_received_at IS NOT NULL));
-- The VAT state per offer (none, potential) and the VAT reviewer's decision, once per offer. The price never changes.
ALTER TABLE payment_plans ADD COLUMN vat_state TEXT CHECK (vat_state IS NULL OR vat_state IN ('none', 'potential'));
ALTER TABLE payment_plans ADD COLUMN vat_decision TEXT CHECK (vat_decision IS NULL OR vat_decision IN ('vat', 'no_vat'));
ALTER TABLE payment_plans ADD COLUMN vat_decided_at TEXT;
ALTER TABLE payment_plans ADD COLUMN vat_decided_by TEXT;
-- The closer's EU-home answer (migration 0044) decides first; plans without one fall back to the offer's country.
UPDATE payment_plans SET vat_state = CASE WHEN eu_home IN ('yes', 'not_sure') THEN 'potential' WHEN eu_home = 'no' THEN 'none' WHEN upper(country) IN ('AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE') THEN 'potential' ELSE 'none' END;
-- The VAT reviewer permission (Jaden): ticks VAT or No VAT on a Potential VAT offer.
ALTER TABLE account ADD COLUMN is_vat_reviewer INTEGER NOT NULL DEFAULT 0;
