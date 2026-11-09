-- Players in D1 (plan 0083): D1 decides which GHL contacts are players, their status (the Players tab) and the list columns. Additive: no existing table changes.
-- contact_id is a GHL contact ID, so there is no foreign key. list_json is the Players row as the import read it (the Player shape, date of birth instead of age).
-- last_write_id is set by the status actions (PR B), added_by by the import apply or sync run that added the row, so their pause and audit statements find their own rows.
CREATE TABLE player_contacts (
  contact_id TEXT PRIMARY KEY,
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('onboarding', 'active', 'paused', 'completed')),
  list_json TEXT NOT NULL DEFAULT '{}',
  last_write_id TEXT,
  added_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_player_contacts_status ON player_contacts(status);
CREATE INDEX idx_player_contacts_added_by ON player_contacts(added_by);
-- The seed marker (decision 2): one row, written inside the seed's batch with no ON CONFLICT, so a second seed hits the primary key and rolls back whole.
CREATE TABLE player_seed (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  apply_id TEXT NOT NULL,
  applied_by TEXT NOT NULL,
  applied_at TEXT NOT NULL
);
-- One row per finished sync run (PR C), written when the run ends. A run that crashes leaves no row.
CREATE TABLE ghl_sync_runs (
  id TEXT PRIMARY KEY,
  "trigger" TEXT NOT NULL CHECK ("trigger" IN ('cron', 'manual')),
  started_at TEXT NOT NULL,
  finished_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('done', 'failed', 'skipped')),
  seen INTEGER NOT NULL DEFAULT 0,
  added INTEGER NOT NULL DEFAULT 0,
  skipped INTEGER NOT NULL DEFAULT 0,
  error TEXT
);
CREATE INDEX idx_ghl_sync_runs_finished ON ghl_sync_runs(finished_at DESC);
