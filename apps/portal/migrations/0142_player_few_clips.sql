-- Issue #822: a player said they don't have enough clips yet, so the team contacts them by hand. Add-only.
-- One row per contact and account. The mark stands while cleared_at is NULL; sending footage sets it. The row stays then, because it is the only link from the account to the admin
-- notices that name the player: anonymising the player deletes both. marked_by is the account that confirmed it (the player, or their guardian).
-- No foreign keys, so a later rebuild of `account` cannot drop a mark.
CREATE TABLE player_few_clips (
  contact_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  marked_at TEXT NOT NULL,
  marked_by TEXT NOT NULL,
  cleared_at TEXT,
  PRIMARY KEY (contact_id, account_id)
);
CREATE INDEX idx_player_few_clips_account ON player_few_clips(account_id);
