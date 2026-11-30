-- Issue #344, PR B (PRD "Airwallex payment automation and the €15 tolerance", sections 8 and 9): the Airwallex webhook, its deposits and their conversions. Additive only: two new
-- tables, and the open-task index of `payment_tasks` narrowed so that deposit tasks (one per deposit, by `uq_payment_tasks_deposit`) never collide with each other.
--
-- 1. `airwallex_events`: every webhook event, once (`event_id` is Airwallex's event ID). `name` is the event name (`deposit.settled`, `conversion.settled`, others are stored as
--    `ignored`); `object_id` the deposit or conversion ID it is about.
CREATE TABLE airwallex_events (
  event_id TEXT PRIMARY KEY CHECK (length(event_id) BETWEEN 1 AND 128),
  name TEXT NOT NULL CHECK (length(name) <= 100),
  object_id TEXT CHECK (object_id IS NULL OR length(object_id) <= 128),
  state TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'ignored')),
  received_at TEXT NOT NULL
);
-- 2. `airwallex_deposits`: one row per Airwallex deposit (`deposit_id`, unique), handled once however many events name it.
--    `event_id`: the first event that named it. `amount_minor`, `currency`, `reference_text` (the deposit's reference as received), `payer_name`: read from GET /api/v1/deposits/{id}.
--    `reference`: the FXP reference found in it (upper case, no spaces), or NULL. `submission_id` and `seq`: the plan and instalment it matched.
--    `state`: `received` (waiting to be read), `converting` (a conversion was asked for), `recorded` (the payment is recorded), `task` (a payment task is open for a person),
--    `ignored` (no FXP reference, or not a settled deposit: logged only).
--    `conversion_id`, `rate` (EUR per unit, the conversion's client rate) and `eur_minor` (the EUR amount bought, or the EUR deposit): the money in euros once known.
--    `claimed_until`: a lease so only one worker handles the row at a time (the webhook's waitUntil or the 15-minute cron); `attempts` counts the tries.
--    `convert_requested_at`: when the conversion was first asked for (24 hours after it, a conversion not settled becomes a convert task). `note`: the evidence line.
CREATE TABLE airwallex_deposits (
  deposit_id TEXT PRIMARY KEY CHECK (length(deposit_id) BETWEEN 1 AND 128),
  event_id TEXT NOT NULL,
  amount_minor INTEGER,
  currency TEXT CHECK (currency IS NULL OR length(currency) = 3),
  reference_text TEXT CHECK (reference_text IS NULL OR length(reference_text) <= 500),
  reference TEXT,
  payer_name TEXT CHECK (payer_name IS NULL OR length(payer_name) <= 300),
  settled_at TEXT,
  submission_id TEXT REFERENCES payment_plans(submission_id),
  seq INTEGER,
  state TEXT NOT NULL DEFAULT 'received' CHECK (state IN ('received', 'converting', 'recorded', 'task', 'ignored')),
  conversion_id TEXT,
  rate TEXT,
  eur_minor INTEGER,
  payment_id TEXT,
  task_id TEXT,
  note TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  claimed_until TEXT,
  convert_requested_at TEXT,
  received_at TEXT NOT NULL,
  converted_at TEXT,
  done_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX uq_airwallex_deposits_conversion ON airwallex_deposits(conversion_id) WHERE conversion_id IS NOT NULL;
CREATE INDEX idx_airwallex_deposits_state ON airwallex_deposits(state, claimed_until);
CREATE INDEX idx_airwallex_deposits_submission ON airwallex_deposits(submission_id);
-- 3. One open task of a kind per instalment applies to the plan's own tasks (short and over payment); a deposit task is one per deposit (`uq_payment_tasks_deposit`), so two
--    deposits for the same instalment each get their own task.
DROP INDEX uq_payment_tasks_open;
CREATE UNIQUE INDEX uq_payment_tasks_open ON payment_tasks(kind, submission_id, seq) WHERE status = 'open' AND submission_id IS NOT NULL AND deposit_id IS NULL;
