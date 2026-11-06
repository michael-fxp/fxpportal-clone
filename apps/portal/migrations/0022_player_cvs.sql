-- CV workflow (plan 0075). One row per GHL contact that has made a first choice; no row means not_started, so there is no backfill. Statuses live in D1 (decided 26 Oct 2026, plan 0030).
-- The CHECK lists the seven stored statuses. not_started has no row, but an event can start from it. Changing a CHECK later means rebuilding the table, as 0019 did.
-- player_name is a copy taken when the row is made, so the queue needs no GHL read per row. Nothing here points at account: a history row outlives a removed account.
CREATE TABLE player_cvs (
  contact_id TEXT PRIMARY KEY,
  player_account_id TEXT NOT NULL,
  player_name TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('own', 'generated')),
  status TEXT NOT NULL CHECK (status IN ('own_check', 'own_failed', 'form_sent', 'for_review', 'ready_for_player', 'revision_requested', 'approved')),
  file_key TEXT,
  file_name TEXT,
  review_url TEXT,
  approved_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_player_cvs_status ON player_cvs(status, updated_at);
CREATE TABLE player_cv_events (
  contact_id TEXT NOT NULL,
  actor_account_id TEXT NOT NULL,
  from_status TEXT NOT NULL CHECK (from_status IN ('not_started', 'own_check', 'own_failed', 'form_sent', 'for_review', 'ready_for_player', 'revision_requested', 'approved')),
  to_status TEXT NOT NULL CHECK (to_status IN ('own_check', 'own_failed', 'form_sent', 'for_review', 'ready_for_player', 'revision_requested', 'approved')),
  note TEXT CHECK (note IS NULL OR length(note) <= 2000),
  created_at TEXT NOT NULL
);
CREATE INDEX idx_player_cv_events_contact ON player_cv_events(contact_id, created_at);
