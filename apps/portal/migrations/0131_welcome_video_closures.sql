-- Issue #761: who closed the welcome video on Home (a player or a guardian, each for themselves). One row per account, written once; no row: still open. Add-only.
CREATE TABLE welcome_video_closures (
  account_id TEXT PRIMARY KEY REFERENCES account(id) ON DELETE CASCADE,
  closed_at TEXT NOT NULL
);
