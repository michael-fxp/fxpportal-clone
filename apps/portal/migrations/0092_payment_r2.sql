-- Issue #363 (R2 §5.1 to §5.3, epic #358): balance due, the Revolut convert task, the plan change rules and the Two Window upgrade. Additive only: one new table and nullable
-- columns. `payment_plans` is at D1's 100-column limit, so nothing is added to it.
--
-- 1. `plan_payments.received_in`: the account a bank transfer landed in (`airwallex` or `revolut`), chosen by staff on Record payment. NULL on payments recorded before this and
--    on Airwallex deposits (their `source` says so). `method` keeps its CHECK (a rebuild would be needed to change it).
ALTER TABLE plan_payments ADD COLUMN received_in TEXT CHECK (received_in IS NULL OR received_in IN ('airwallex', 'revolut'));
-- 2. `plan_versions.voided_at`: when a newer version replaced this one. The newest version is the current letter; every earlier one is voided.
ALTER TABLE plan_versions ADD COLUMN voided_at TEXT;
-- 3. `plan_change_approvals`: a change from paying in full to a split, asked for by a closer or an admin who is not the funds approver. Nothing changes on the plan until the funds
--    approver approves it (a new plan version, its letter and email 27). `change_json` holds the checked change; `from_version` is the plan version it was asked on (a newer one
--    makes it stale). `status`: `open`, `approved`, `declined` (with `decline_reason`, the closer is told) or `replaced` (the plan changed or was paid first).
CREATE TABLE plan_change_approvals (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES payment_plans(submission_id),
  from_version INTEGER NOT NULL,
  change_json TEXT NOT NULL,
  from_total_minor INTEGER NOT NULL,
  to_total_minor INTEGER NOT NULL,
  requested_by TEXT NOT NULL,
  requested_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'approved', 'declined', 'replaced')),
  decided_by TEXT,
  decided_at TEXT,
  decline_reason TEXT CHECK (decline_reason IS NULL OR length(decline_reason) <= 1000)
);
-- One open approval per plan: a second ask while one waits is refused, and a double click writes one row.
CREATE UNIQUE INDEX uq_plan_change_approvals_open ON plan_change_approvals(submission_id) WHERE status = 'open';
-- 4. `upgrade_offers.popup_seen_at`: when the player first saw the upgrade pop-up (it shows once). Existing offer rows stay as they are.
ALTER TABLE upgrade_offers ADD COLUMN popup_seen_at TEXT;
