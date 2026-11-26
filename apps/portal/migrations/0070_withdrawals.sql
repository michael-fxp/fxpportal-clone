-- Issue #163: a player deletes their own uploaded CV (own_check or own_failed) or withdraws their own highlight submission (admin_review or files_missing, no editor),
-- before the team starts work on it. The source rows are deleted (player_videos' files and events cascade); this table is the audit record: who, when, from which
-- status, a JSON snapshot of the deleted rows and the R2 keys that were deleted. Additive only: new tables and an index, nothing existing changes.
CREATE TABLE player_asset_deletions (
  id TEXT PRIMARY KEY,
  contact_id TEXT NOT NULL,
  actor_account_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('cv', 'video')),
  from_status TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  file_keys TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_player_asset_deletions_contact ON player_asset_deletions(contact_id, created_at);
-- An R2 key of a deleted CV or withdrawn submission. It is never served or linked again, even when the R2 delete failed.
CREATE TABLE deleted_file_keys (
  file_key TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);
