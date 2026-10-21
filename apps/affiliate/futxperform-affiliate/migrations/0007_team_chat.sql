CREATE TABLE IF NOT EXISTS chat_channels (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  name TEXT NOT NULL,
  channel_type TEXT NOT NULL DEFAULT 'channel',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS chat_channel_members (
  channel_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  joined_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (channel_id, user_id)
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  sender_user_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_channel_created
ON chat_messages(channel_id, created_at);

INSERT OR IGNORE INTO chat_channels
(id, workspace_id, name, channel_type)
VALUES
('chat_general', 'ws_futxperform', 'General', 'channel');

INSERT OR IGNORE INTO chat_channels
(id, workspace_id, name, channel_type)
VALUES
('chat_player_ops', 'ws_futxperform', 'Player Operations', 'channel');

INSERT OR IGNORE INTO chat_channels
(id, workspace_id, name, channel_type)
VALUES
('chat_payments', 'ws_futxperform', 'Payments', 'channel');