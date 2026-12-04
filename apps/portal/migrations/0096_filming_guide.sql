-- Issue #228 (epic #222): the filming guide gate. Additive only: one new table, no change to an existing table or row.
-- One row per player account, written once when the player plays the guide video to the end and ticks "I've watched this and understand what to send".
-- The first time wins (a second tick changes nothing). `video_url` is the guide's link at that time, so staff can tell which guide was watched.
-- No foreign key to `account`, as `player_tasks` (migration 0034): a later rebuild of `account` does not have to carry this table.
-- Only read while the `filming_guide_video_url` setting has a value; with it empty, the gate is off and nothing reads or writes here.
CREATE TABLE player_filming_guide (
  account_id TEXT PRIMARY KEY,
  watched_at TEXT NOT NULL,
  video_url TEXT NOT NULL
);
