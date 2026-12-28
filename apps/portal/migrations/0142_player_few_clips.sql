-- Issue #822: a player said they don't have enough clips yet, so the team contacts them by hand. Add-only.
-- One row per contact while the mark stands. Sending footage or anonymising the player deletes the row. marked_by is the account that confirmed it (the player, or their guardian).
-- No foreign keys, so a later rebuild of `account` cannot drop a mark.
CREATE TABLE player_few_clips (
  contact_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  marked_at TEXT NOT NULL,
  marked_by TEXT NOT NULL
);
