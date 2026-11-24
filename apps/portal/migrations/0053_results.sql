-- Issue #184: the Results list. Real FXP results an unpaid player sees, entered by an admin. Rows are archived (archived_at), never deleted.
-- No surname, club name, salary or contact data is stored, so none of it can reach a player. A row is shown only with the player's permission confirmed.
CREATE TABLE results (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 20),
  country TEXT NOT NULL CHECK (length(country) = 2),
  level_tier TEXT NOT NULL CHECK (level_tier IN ('Amateur', 'Low semi pro', 'Semi pro', 'Low pro', 'Mid pro', 'College or academy')),
  outcome TEXT NOT NULL CHECK (outcome IN ('signed_paid', 'signed', 'trial')),
  result_month TEXT NOT NULL CHECK (length(result_month) = 7),
  permission_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (permission_confirmed IN (0, 1)),
  permission_confirmed_at TEXT,
  permission_confirmed_by TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);
CREATE INDEX results_shown ON results(result_month) WHERE archived_at IS NULL AND permission_confirmed = 1;
