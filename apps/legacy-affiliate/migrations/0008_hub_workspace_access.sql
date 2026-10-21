CREATE TABLE IF NOT EXISTS hub_workspace_access (
  user_id TEXT NOT NULL,
  workspace TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, workspace)
);

CREATE INDEX IF NOT EXISTS idx_hub_workspace_access_user
ON hub_workspace_access(user_id);

INSERT OR IGNORE INTO hub_workspace_access (
  user_id,
  workspace,
  active
)
SELECT
  id,
  'affiliate',
  1
FROM users
WHERE active = 1;
