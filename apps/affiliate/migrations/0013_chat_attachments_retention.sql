ALTER TABLE chat_messages ADD COLUMN attachment_key TEXT;
ALTER TABLE chat_messages ADD COLUMN attachment_name TEXT;
ALTER TABLE chat_messages ADD COLUMN attachment_type TEXT;
ALTER TABLE chat_messages ADD COLUMN attachment_size INTEGER;

CREATE INDEX IF NOT EXISTS idx_chat_messages_created
ON chat_messages(created_at);
