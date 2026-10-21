PRAGMA foreign_keys = ON;

ALTER TABLE files ADD COLUMN resource_type TEXT NOT NULL DEFAULT 'file';
ALTER TABLE files ADD COLUMN external_url TEXT;

ALTER TABLE sixth_week_links ADD COLUMN availability_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE sixth_week_links ADD COLUMN timezone TEXT NOT NULL DEFAULT 'Asia/Manila';

CREATE INDEX IF NOT EXISTS idx_sixth_week_links_player_active ON sixth_week_links(player_id, active, expires_at);
