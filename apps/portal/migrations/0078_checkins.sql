-- Issue #265: the bi-weekly player check-in and the missed check-in rules. Additive: five new tables, no existing table changes and no column is added to payment_plans.
-- checkins: one row per player and cycle (the 15-minute cron writes it). outcome: open (sent, waiting), answered, missed (3 days with no answer; still answerable until the
-- next cycle), skipped_engaged (a message or an opportunity request in the last 14 days: counts as answered) and skipped_hold (inside an agreed hold: not a miss).
-- sent_at is the claim: the cron sets it with a conditional update before it sends, so two runs at once send once. reminded_at is the same claim for the one reminder.
CREATE TABLE checkins (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  cycle_on TEXT NOT NULL,
  sent_at TEXT,
  due_at TEXT NOT NULL,
  reminded_at TEXT,
  answered_at TEXT,
  outcome TEXT NOT NULL DEFAULT 'open' CHECK (outcome IN ('open', 'answered', 'missed', 'skipped_engaged', 'skipped_hold')),
  UNIQUE (account_id, cycle_on)
);
CREATE INDEX idx_checkins_account ON checkins(account_id, cycle_on DESC);
CREATE INDEX idx_checkins_outcome ON checkins(outcome, due_at);

-- The player's answers to one check-in (the questions are in lib/checkins.ts), as JSON.
CREATE TABLE checkin_answers (
  checkin_id TEXT PRIMARY KEY REFERENCES checkins(id) ON DELETE CASCADE,
  answers_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- An agreed hold (staff): cycles from starts_on to ends_on (business dates, both included) are skipped and are not misses. Ended early: ended_at and ended_by.
CREATE TABLE checkin_holds (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  starts_on TEXT NOT NULL,
  ends_on TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  ended_at TEXT,
  ended_by TEXT
);
CREATE INDEX idx_checkin_holds_account ON checkin_holds(account_id, starts_on);

-- A final notice staff sent from the Check-ins list (one click; no automatic program end). email_status: sent, skipped (mail guard or no mailer) or failed.
CREATE TABLE checkin_final_notices (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  sent_at TEXT NOT NULL,
  sent_by TEXT NOT NULL,
  email_status TEXT NOT NULL
);
CREATE INDEX idx_checkin_final_notices_account ON checkin_final_notices(account_id, sent_at DESC);

-- The activity log of check-ins (issue #275 source "checkin"): sent, answered, missed, reminded, skipped_engaged, skipped_hold, hold_added, hold_ended, final_notice_sent and
-- completed (Mark complete from the list). actor_id is null for the cron. Never the answers' text.
CREATE TABLE checkin_events (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  checkin_id TEXT,
  kind TEXT NOT NULL,
  actor_id TEXT,
  at TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX idx_checkin_events_account ON checkin_events(account_id, at DESC);
