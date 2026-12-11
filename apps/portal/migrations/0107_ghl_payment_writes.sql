-- Issue #506 (epic #500, owner decision 3 of 9 Dec 2026): a settled, matched Airwallex deposit updates the player's GHL contact. Add-only: one new table.
--
-- One row per recorded deposit, inserted in the same D1 batch that marks the deposit `recorded` (src/server/airwallex-deposits.ts `record`). The GHL write runs after
-- that batch has committed, from this row: at once, then from the 15-minute payment cron (`runAirwallexJobs`) with backoff, up to 5 tries; after the 5th failure
-- `failed_at` is set and the funds reviewers get an in-app notification. A GHL failure never changes the D1 payment record.
--
-- `payload_json` holds the portal's facts (amount, date, method, instalment, next due date).
-- `last_error` is a short code (for example `ghl_502`, `contact_missing`, `field_missing`), never a GHL message (it can hold personal data).
-- Production with GHL_READ_ONLY on: the row stays pending and no try is counted (sent once the setting is off).
-- Anywhere else with the gate closed (staging with its sync switch off, which reads the production location; a local run): the row is `skipped_at` with `skip_reason`,
-- final, and never sent later, even if the switch is turned on.
-- `payload_json` also keeps `base` (GHL's "Total Amount Paid" read before the first PUT) and `paidMinor` (the target, base + amount). Every later try (the cron's or a
-- funds reviewer's Retry from the plan page) reads GHL again: at the target, the row is done with no write; at the base, the amount is added once; at any other value
-- (a manual edit or another payment changed it) nothing is written and the row is `needs_manual_at`, final, until a funds reviewer marks it resolved by hand
-- (`resolved_at`, `resolved_by`). Retry is refused on such a row.
CREATE TABLE IF NOT EXISTS ghl_payment_writes (
  deposit_id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL,
  contact_id TEXT,
  payload_json TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  next_at TEXT NOT NULL,
  claimed_until TEXT,
  created_at TEXT NOT NULL,
  done_at TEXT,
  failed_at TEXT,
  skipped_at TEXT,
  skip_reason TEXT,
  needs_manual_at TEXT,
  resolved_at TEXT,
  resolved_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_ghl_payment_writes_pending ON ghl_payment_writes(next_at) WHERE done_at IS NULL AND failed_at IS NULL AND skipped_at IS NULL AND needs_manual_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ghl_payment_writes_submission ON ghl_payment_writes(submission_id, created_at);
