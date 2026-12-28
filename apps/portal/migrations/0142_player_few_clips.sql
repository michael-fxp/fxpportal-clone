-- Issue #822: a player said they don't have enough clips yet, so the team contacts them by hand. Add-only.
-- One row per mark, of the account that owned the contact then. It stands while cleared_at is NULL; sending footage sets it. The row stays then, because its id is in the link of the
-- admin notices about it, which name the player: anonymising the account deletes both. marked_by is the account that confirmed it (the player, or their guardian).
-- No foreign keys, so a later rebuild of `account` cannot drop a mark.
CREATE TABLE player_few_clips (
  id TEXT PRIMARY KEY,
  contact_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  marked_at TEXT NOT NULL,
  marked_by TEXT NOT NULL,
  cleared_at TEXT
);
CREATE UNIQUE INDEX idx_player_few_clips_open ON player_few_clips(contact_id, account_id) WHERE cleared_at IS NULL;
CREATE INDEX idx_player_few_clips_account ON player_few_clips(account_id);
