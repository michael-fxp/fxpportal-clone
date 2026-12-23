-- Issue #699 (epic #703, built with #700 and #697): the editor sends 5 items before Final Check, not 2. `player_video_files.kind` gains 'ig_reel', 'ig_thumbnail' and 'yt_cover'
-- (SQLite cannot alter a CHECK, so the table is rebuilt as 0011, 0018 and 0039 did), and a new column `file_name` keeps the name a file is stored and downloaded as:
-- `<Player>_<Item>_Rev<n>.<ext>` for an editor's item, the player's own file name for a photo or clip sent from now on. NULL for a link and for every row before this release.
-- Additive: every column and row is copied unchanged, in rowid order (the queries order by created_at, then rowid). Nothing references player_video_files, so no other table is
-- touched; it references player_videos(id), as before. The index is recreated under its old name.
PRAGMA defer_foreign_keys=on;
CREATE TABLE player_video_files_new (
  id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL REFERENCES player_videos(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('photo','clip','final','capcut','ig_reel','ig_thumbnail','yt_cover')),
  url TEXT NOT NULL,
  created_at TEXT NOT NULL,
  title TEXT,
  timestamps TEXT,
  duration_seconds INTEGER,
  file_key TEXT,
  file_name TEXT
);
INSERT INTO player_video_files_new (id, video_id, kind, url, created_at, title, timestamps, duration_seconds, file_key)
  SELECT id, video_id, kind, url, created_at, title, timestamps, duration_seconds, file_key FROM player_video_files ORDER BY rowid;
DROP TABLE player_video_files;
ALTER TABLE player_video_files_new RENAME TO player_video_files;
CREATE INDEX idx_player_video_files_video ON player_video_files(video_id, kind);
