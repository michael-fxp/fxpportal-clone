PRAGMA foreign_keys = ON;

ALTER TABLE files ADD COLUMN visibility_roles TEXT NOT NULL DEFAULT 'admin,client,staff,trainee';

ALTER TABLE players ADD COLUMN activity_type TEXT NOT NULL DEFAULT 'trial';
ALTER TABLE players ADD COLUMN notes TEXT;
ALTER TABLE players ADD COLUMN cv_url TEXT;
ALTER TABLE players ADD COLUMN video_url TEXT;
ALTER TABLE players ADD COLUMN transfermarkt_url TEXT;

ALTER TABLE users ADD COLUMN availability_status TEXT NOT NULL DEFAULT 'available';

UPDATE players SET activity_type='signed' WHERE signed_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_players_workspace_activity ON players(workspace_id, activity_type, updated_at DESC);
