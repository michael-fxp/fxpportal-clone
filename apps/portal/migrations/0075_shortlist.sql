-- Issue #297: the Shortlist. Side tables only, additive: no existing table changes and no column is added to payment_plans.
-- Every new route and the new lock reason stay off until portal_settings key shortlist_v1 is 'on' (not inserted here).

-- The date an old-flow player with a balance says they will settle it, when no agreed due date exists. One row per registration, the newest answer wins.
CREATE TABLE balance_settle_dates (
  submission_id TEXT PRIMARY KEY REFERENCES onboarding_submissions(id),
  settle_on TEXT NOT NULL CHECK (date(settle_on) = settle_on),
  set_at TEXT NOT NULL,
  set_by TEXT NOT NULL
);

-- The permanent player number (owner decision 26 Nov 2026): one per GHL contact, given in activation order and never renumbered.
-- sheet_row is the optional Onboarding Sheet reference an admin records. program_start is when the player was first activated (ISO time).
CREATE TABLE player_numbers (
  contact_id TEXT PRIMARY KEY,
  player_number INTEGER NOT NULL UNIQUE CHECK (player_number >= 1),
  sheet_row INTEGER UNIQUE CHECK (sheet_row IS NULL OR sheet_row BETWEEN 1 AND 9999),
  program_start TEXT NOT NULL,
  assigned_at TEXT NOT NULL,
  assigned_by TEXT NOT NULL
);

-- The YouTube link of a finished highlights video, which the player uploads to their own channel. Optional.
CREATE TABLE player_video_youtube (
  video_id TEXT PRIMARY KEY REFERENCES player_videos(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  set_at TEXT NOT NULL,
  set_by TEXT NOT NULL
);

-- An admin checked the payment of a player whose ledger has no price. Counts only while submission_id is still the newest registration of the account.
CREATE TABLE shortlist_payment_checks (
  account_id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL,
  checked_at TEXT NOT NULL,
  checked_by TEXT NOT NULL
);

-- The backfill (runs once, with this migration): every player already in Active, Paused or Completed gets a number in activation order.
-- Activation: the first player.activate audit event of the contact, else the time the row was added (an import or sync added it already active).
-- Ties: the player account's creation time (else the row's), then the contact ID. Times are compared with julianday, so ISO and CURRENT_TIMESTAMP forms sort together.
-- The same statement, with the numbering starting after the highest number, runs in every batch that activates a player (ASSIGN_NUMBERS_SQL in src/server/player-numbers.ts).
INSERT INTO player_numbers (contact_id, player_number, program_start, assigned_at, assigned_by)
SELECT contact_id, (SELECT COALESCE(MAX(player_number), 0) FROM player_numbers) + ROW_NUMBER() OVER (ORDER BY julianday(activated_at), julianday(created_key), contact_id),
  COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', activated_at), activated_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration-0075'
FROM (
  SELECT c.contact_id,
    COALESCE((SELECT e.created_at FROM audit_events e WHERE e.action = 'player.activate' AND json_valid(e.metadata_json) AND json_extract(e.metadata_json, '$.contactId') = c.contact_id
      ORDER BY julianday(e.created_at) LIMIT 1), c.created_at) AS activated_at,
    COALESCE((SELECT a.createdAt FROM player_account_contacts l JOIN account a ON a.id = l.account_id WHERE l.contact_id = c.contact_id),
      (SELECT a.createdAt FROM onboarding_submissions s JOIN account a ON a.id = s.player_account_id WHERE s.ghl_contact_id = c.contact_id ORDER BY s.submitted_at LIMIT 1), c.created_at) AS created_key
  FROM player_contacts c
  WHERE c.status IN ('active', 'paused', 'completed') AND NOT EXISTS (SELECT 1 FROM player_numbers n WHERE n.contact_id = c.contact_id)
) WHERE true
ON CONFLICT DO NOTHING;
