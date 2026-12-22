-- Issue #702: the Shortlist form in the portal (behind portal_settings key shortlist_v1). Additive: two new tables, no existing table changes.
-- The answers live in D1 only; nothing is written to GHL. The read-only profile fields (name, email, date of birth, WhatsApp, residence) and the CV link are read live, never stored here.

-- One form per GHL contact. answers_json holds the form's answers (see src/lib/shortlist-form.ts). submitted_at: the first complete save (NULL until then).
-- grandfathered_at: the player was shortlisted (live and paid) when the form arrived, so they stay shortlisted without a submit; their answers start from their GHL Shortlist answers.
CREATE TABLE shortlist_forms (
  contact_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  answers_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(answers_json)),
  submitted_at TEXT,
  grandfathered_at TEXT,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
CREATE INDEX idx_shortlist_forms_account ON shortlist_forms(account_id);

-- Every save, one row: who, when, and the names of the fields that changed (never their values).
CREATE TABLE shortlist_form_events (
  id TEXT PRIMARY KEY,
  contact_id TEXT NOT NULL,
  at TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('submitted', 'edited', 'admin_edited', 'grandfathered')),
  detail_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(detail_json))
);
CREATE INDEX idx_shortlist_form_events_contact ON shortlist_form_events(contact_id, at);
