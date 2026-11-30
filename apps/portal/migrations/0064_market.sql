-- Issue #230: the live player's Market tab (Premium Directions screen 09). Every table is keyed by the player account, so it works for the old and the new flow.
-- 1. player_stage_history: one row per stage change (#229's player_stages keeps only the current stage), so the timeline shows the date each stage was reached.
--    Seeded from the current stage rows: no other history exists yet.
CREATE TABLE player_stage_history (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  stage INTEGER NOT NULL CHECK (stage BETWEEN 1 AND 5),
  set_at TEXT NOT NULL,
  set_by TEXT
);
CREATE INDEX idx_player_stage_history_account ON player_stage_history(account_id, stage, set_at);
INSERT INTO player_stage_history(id, account_id, stage, set_at, set_by) SELECT 'seed-' || account_id, account_id, stage, set_at, set_by FROM player_stages;

-- 2. player_markets: "MARKETS WE ARE WORKING". A country (ISO-2) and a level tier (LEVEL_TIERS); an admin adds, edits and removes rows (removed: active = 0, kept for the log).
CREATE TABLE player_markets (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  country TEXT NOT NULL CHECK (length(country) = 2),
  level_tier TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_player_markets_account ON player_markets(account_id, active, sort);

-- 3. club_feedback: curated cards, newest first. No club name, contact or salary is stored. `action` is one of a fixed list (now only upload_extra_clips).
--    action_done_at: the player did the action (extra clips sent); resolved_at: an admin closed the card. Either one takes it out of Home's "One thing today".
CREATE TABLE club_feedback (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 280),
  kind TEXT NOT NULL CHECK (kind IN ('video', 'cv', 'profile', 'general')),
  action TEXT CHECK (action IN ('upload_extra_clips')),
  created_by TEXT,
  created_at TEXT NOT NULL,
  action_done_at TEXT,
  resolved_at TEXT,
  resolved_by TEXT
);
CREATE INDEX idx_club_feedback_account ON club_feedback(account_id, created_at);

-- 4. player_extra_clips: clips the player sends for a feedback card ("Upload extra clips"), on the video step. Uploaded files live in R2 under the player's own
--    videos/<contact id>/ folder (file_key; NULL for a link). Each waits for an admin's review on the player record.
CREATE TABLE player_extra_clips (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  contact_id TEXT NOT NULL,
  feedback_id TEXT REFERENCES club_feedback(id) ON DELETE SET NULL,
  url TEXT NOT NULL,
  file_key TEXT,
  title TEXT NOT NULL DEFAULT '',
  timestamps TEXT NOT NULL DEFAULT '',
  duration_seconds INTEGER,
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review', 'reviewed')),
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  reviewed_by TEXT
);
CREATE INDEX idx_player_extra_clips_account ON player_extra_clips(account_id, status, created_at);
CREATE INDEX idx_player_extra_clips_file ON player_extra_clips(file_key);
