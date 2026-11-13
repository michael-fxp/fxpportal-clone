-- In-app notifications (issue #89): one row per recipient account. Written next to a Video Highlights move; read only by its own account.
CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  href TEXT,
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE INDEX idx_notifications_account ON notifications(account_id, read_at, created_at);
