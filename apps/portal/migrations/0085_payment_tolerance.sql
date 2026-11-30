-- Issue #344, PR A (PRD "Airwallex payment automation and the €15 tolerance"): the funds approver, the payment tasks, and where a recorded payment came from. Additive only.
-- The settings `fx_tolerance_minor` (EUR minor units, 1500 when unset) and `airwallex_auto_convert` ("on" or "off", off when unset) live in `portal_settings`: no rows are added here.
--
-- 1. `account.is_funds_approver`: the funds approver (Jaden). Counts only on an active admin who is also a funds reviewer. Changes the tolerance and auto convert, overrides a short
--    payment, records refund or credit for an overpayment and adjusts the amount due.
ALTER TABLE account ADD COLUMN is_funds_approver INTEGER NOT NULL DEFAULT 0 CHECK (is_funds_approver IN (0, 1));
-- 2. `plan_payments.source`: who recorded the money (`staff` by hand, `airwallex` from a deposit, PR B); `deposit_id`: the Airwallex deposit it came from, once only.
ALTER TABLE plan_payments ADD COLUMN source TEXT NOT NULL DEFAULT 'staff' CHECK (source IN ('staff', 'airwallex'));
ALTER TABLE plan_payments ADD COLUMN deposit_id TEXT;
CREATE UNIQUE INDEX uq_plan_payments_deposit ON plan_payments(deposit_id) WHERE deposit_id IS NOT NULL;
-- 3. `payment_plans.next_due_allowance_minor`: how far below the instalment now payable (`next_seq`) its recorded total may be and still count as paid in full, set when that
--    instalment is accepted within the tolerance or overridden by the funds approver, and back to 0 when the next instalment opens or a recorded part is voided.
ALTER TABLE payment_plans ADD COLUMN next_due_allowance_minor INTEGER NOT NULL DEFAULT 0 CHECK (next_due_allowance_minor >= 0);
-- 4. `payment_tasks`: a payment the portal could not finish by itself, open until a person does it.
--    kind: `short_payment` (more than the tolerance short: Request balance or Override), `over_payment` (more than the tolerance over: Refund or Keep as credit, recorded only),
--    `convert` (foreign money not converted: staff enter the EUR amount, PR B creates these). PR B adds more kinds, so the kind is checked in code, not here.
--    `amount_minor` and `currency`: the money as received; `eur_minor`: the EUR total recorded on the instalment (or entered on a convert task); `due_minor`: the EUR amount due.
--    `outcome`: what was done (`balance_requested`, `overridden`, `refund`, `credit`, `converted`, `paid`); `reason`: the approver's reason, when one is needed.
CREATE TABLE payment_tasks (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  submission_id TEXT REFERENCES payment_plans(submission_id),
  seq INTEGER,
  deposit_id TEXT,
  payment_id TEXT,
  currency TEXT CHECK (currency IS NULL OR length(currency) = 3),
  amount_minor INTEGER,
  eur_minor INTEGER,
  due_minor INTEGER,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
  outcome TEXT,
  reason TEXT CHECK (reason IS NULL OR length(reason) <= 1000),
  created_at TEXT NOT NULL,
  done_by TEXT,
  done_at TEXT
);
CREATE INDEX idx_payment_tasks_status ON payment_tasks(status, created_at);
CREATE INDEX idx_payment_tasks_submission ON payment_tasks(submission_id, seq);
-- One open task of a kind per instalment; one task of a kind per deposit.
CREATE UNIQUE INDEX uq_payment_tasks_open ON payment_tasks(kind, submission_id, seq) WHERE status = 'open' AND submission_id IS NOT NULL;
CREATE UNIQUE INDEX uq_payment_tasks_deposit ON payment_tasks(kind, deposit_id) WHERE deposit_id IS NOT NULL;
