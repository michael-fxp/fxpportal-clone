-- Issue #769: the automatic draft of the Shortlist form (behind portal_settings key shortlist_v1). Additive: one new table, no existing table changes.
-- A draft is not a form. It never counts as submitted or grandfathered, so it lives apart from shortlist_forms: there, a row means "there is a form" to the Shortlist rule, the
-- staff card, and the grandfathering job (which skips a contact with a row for good).
-- One per contact and account, so a contact that changes accounts never shows the old owner's draft. The submit deletes it.
-- video_id: the portal video the answers were typed for (NULL: none), so a link typed for an earlier video is not brought back.
-- writer and seq: the browser tab that wrote it and that tab's count, so a late request of the same tab changes nothing.
CREATE TABLE shortlist_drafts (
  contact_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  answers_json TEXT NOT NULL CHECK (json_valid(answers_json) AND length(answers_json) <= 8192),
  video_id TEXT,
  writer TEXT NOT NULL,
  seq INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  PRIMARY KEY (contact_id, account_id)
);
CREATE INDEX idx_shortlist_drafts_account ON shortlist_drafts(account_id);
