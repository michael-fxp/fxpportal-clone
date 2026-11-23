-- Issue #182: FXP-branded generated CV versions and highlight video link slot.
-- Every generated CV (on form submit, highlight video approval, admin regenerate, or admin upload) adds a version row.
-- player_cvs.file_key always points to the latest version; earlier versions remain here for admin access.
CREATE TABLE player_cv_versions (
  id TEXT PRIMARY KEY,
  contact_id TEXT NOT NULL,
  version_number INTEGER NOT NULL,
  file_key TEXT NOT NULL,
  file_name TEXT NOT NULL,
  highlight_video_url TEXT,
  trigger TEXT NOT NULL CHECK (trigger IN ('form_submit', 'video_approved', 'admin_regenerate', 'admin_upload')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(contact_id, version_number)
);
CREATE INDEX idx_player_cv_versions_contact ON player_cv_versions(contact_id, version_number DESC);
