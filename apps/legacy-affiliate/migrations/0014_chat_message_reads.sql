CREATE TABLE IF NOT EXISTS chat_message_reads (
  user_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  read_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, message_id)
);

CREATE INDEX IF NOT EXISTS idx_chat_message_reads_message
ON chat_message_reads(message_id);
