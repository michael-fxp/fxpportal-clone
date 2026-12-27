-- Issue #819: an admin recorded that the player approved a CV the player never approved in the portal (attached, imported or approved by staff). Add-only.
-- One row per PDF: file_key is the CV's storage key when it was recorded ('' for a CV with no file), so a new PDF has no row and needs the player's approval again.
-- No foreign keys, so a later rebuild of `account` cannot drop a record.
CREATE TABLE cv_player_approvals (
  contact_id TEXT NOT NULL,
  file_key TEXT NOT NULL,
  recorded_by TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  PRIMARY KEY (contact_id, file_key)
);
