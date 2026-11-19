-- Plan 0108 review fixes (PR #150).
-- 1. plan_payments: a payment can be recorded in parts (a short transfer, then the rest). Recorded rows add up; only one proof waits to be recorded per payment (seq).
--    The old index allowed one open row per seq, so a short payment could only be overwritten.
-- 2. card_requests.claim_id: each card action writes its own random id with the status claim; every other write of that action checks it, so a losing concurrent action changes nothing.
-- 3. player_tasks: the new-flow Steps 1 to 5 tasks that have no other table (welcome video watched, details confirmed, rules ticked), one row per registration and task, with the time.
DROP INDEX IF EXISTS uq_plan_payments_open;
CREATE UNIQUE INDEX uq_plan_payments_pending ON plan_payments(submission_id, seq) WHERE rejected_at IS NULL AND recorded_at IS NULL;
ALTER TABLE card_requests ADD COLUMN claim_id TEXT;
CREATE TABLE player_tasks (
  submission_id TEXT NOT NULL REFERENCES onboarding_submissions(id),
  account_id TEXT NOT NULL,
  task TEXT NOT NULL CHECK (task IN ('welcome_video', 'confirm_details', 'rules')),
  completed_at TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY (submission_id, task)
);
CREATE INDEX idx_player_tasks_account ON player_tasks(account_id);
