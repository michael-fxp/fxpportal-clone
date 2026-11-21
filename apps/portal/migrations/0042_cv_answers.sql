-- Issue #164 / plan 0112: Create CV with us. The player's CV answers (draft and frozen submitted copy), the one-time CV Generator tokens,
-- and a CV submission id on notifications so each submission notifies each admin once (INSERT OR IGNORE against the unique index).
CREATE TABLE player_cv_answers (
  contact_id TEXT PRIMARY KEY,
  answers TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  submitted_answers TEXT,
  submitted_revision INTEGER,
  submission_id TEXT,
  portal_flow INTEGER NOT NULL DEFAULT 0,
  submitted_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE cv_generator_tokens (
  token_hash TEXT PRIMARY KEY,
  contact_id TEXT NOT NULL,
  admin_id TEXT NOT NULL,
  submission_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
ALTER TABLE notifications ADD COLUMN cv_submission_id TEXT;
CREATE UNIQUE INDEX idx_notifications_cv_submission ON notifications(account_id, cv_submission_id) WHERE cv_submission_id IS NOT NULL;
