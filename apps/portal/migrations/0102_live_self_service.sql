-- Issue #490 (epic #474 W3): a live player asks for a CV update or sends new footage, and stays live. Additive; no row is rewritten.
-- player_cv_update_requests: one row per request. Staff replace the approved CV (done) or decline it with a note (declined). One open request per contact.
-- The CV's own status never changes: it stays `approved` while the request is open and after it closes.
CREATE TABLE player_cv_update_requests (
  id TEXT PRIMARY KEY,
  contact_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  note TEXT NOT NULL CHECK (length(note) BETWEEN 1 AND 1000),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'declined')),
  staff_note TEXT CHECK (staff_note IS NULL OR length(staff_note) <= 1000),
  created_at TEXT NOT NULL,
  closed_at TEXT,
  closed_by TEXT
);
CREATE UNIQUE INDEX idx_cv_update_requests_one_open ON player_cv_update_requests(contact_id) WHERE status = 'open';
CREATE INDEX idx_cv_update_requests_contact ON player_cv_update_requests(contact_id, created_at DESC);
-- New footage from a live player: a new player_videos row (idx_player_videos_one_open still allows one open video) marked as an update, for the board's "Update" badge
-- and for the live rule (a player with an update row had a finished video, or a GHL highlight link, before it).
ALTER TABLE player_videos ADD COLUMN is_update INTEGER NOT NULL DEFAULT 0 CHECK (is_update IN (0, 1));
