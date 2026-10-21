CREATE TABLE IF NOT EXISTS sixth_week_outcomes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id INTEGER NOT NULL,
  player_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reason TEXT,
  completed_at TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

  UNIQUE(workspace_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_sixth_week_outcomes_player
ON sixth_week_outcomes(workspace_id, player_id);

CREATE INDEX IF NOT EXISTS idx_sixth_week_outcomes_status
ON sixth_week_outcomes(workspace_id, status);