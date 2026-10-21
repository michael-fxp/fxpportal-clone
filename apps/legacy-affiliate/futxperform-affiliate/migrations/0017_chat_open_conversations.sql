CREATE TABLE IF NOT EXISTS chat_open_conversations (
  user_id TEXT NOT NULL,
  other_user_id TEXT NOT NULL,
  opened_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, other_user_id)
);

CREATE INDEX IF NOT EXISTS idx_chat_open_conversations_user
ON chat_open_conversations(user_id, opened_at);
