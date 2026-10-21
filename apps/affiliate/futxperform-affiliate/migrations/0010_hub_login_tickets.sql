CREATE TABLE IF NOT EXISTS hub_login_tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_hub_login_tickets_token
  ON hub_login_tickets(token_hash);

CREATE INDEX IF NOT EXISTS idx_hub_login_tickets_expiry
  ON hub_login_tickets(expires_at);
