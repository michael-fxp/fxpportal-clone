-- Pause history for Players (one open row per paused contact). Also the audit trail for pause and resume.
-- Additive: no existing table changes. contact_id is a GoHighLevel contact ID, so there is no foreign key;
-- actor columns keep the account ID without one so history outlives the account.
CREATE TABLE IF NOT EXISTS player_pause (
  id TEXT PRIMARY KEY,
  contact_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resumed_at TEXT,
  actor_user_id TEXT NOT NULL,
  resumed_by_user_id TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_player_pause_open ON player_pause(contact_id) WHERE resumed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_player_pause_contact ON player_pause(contact_id, started_at DESC);
