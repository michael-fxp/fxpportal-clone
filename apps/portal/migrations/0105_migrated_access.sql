-- Issue #502 PR A (epic #500): live tabs for every migrated player, and GHL status changes copied by the contact sync. Add-only: one nullable column on
-- `player_contacts`, one new table, and the backfill below (the only rows changed).
--
-- `ghl_status` is the last GHL status the portal saw for the contact (owner decision 2, 9 Dec 2026, on #500). It is set when an import, the single-email import
-- or the sync adds the contact, and by every sync run after that. The sync copies GHL's status into `status` only when GHL's value differs from `ghl_status`,
-- so a status set in the portal stands until GHL changes again. NULL (contacts added before this migration): the next sync records GHL's value and changes nothing.
ALTER TABLE player_contacts ADD COLUMN ghl_status TEXT CHECK (ghl_status IS NULL OR ghl_status IN ('onboarding', 'active', 'paused', 'completed'));

-- The audit row of a status the sync copied from GHL. `audit_events` needs an actor account (NOT NULL, foreign key) and a sync has none, so these rows live here with
-- `actor_user_id` NULL. Written in the same batch as the status change, and only when that change landed.
CREATE TABLE IF NOT EXISTS player_status_events (
  id TEXT PRIMARY KEY,
  contact_id TEXT NOT NULL,
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('ghl')),
  actor_user_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_player_status_events_contact ON player_status_events(contact_id, created_at DESC);

-- The backfill (issue #502 decision 1): contacts imported as Onboarding (no new-flow registration) are migrated live players too, dated by the row's last update.
-- The same rule as `migratedLiveSql` in src/lib/player-stage.ts with `MIGRATED_LIVE_STATUSES` (Onboarding now included). Idempotent (only rows still NULL).
UPDATE player_contacts SET migrated_live_at = updated_at
WHERE migrated_live_at IS NULL AND status IN ('active', 'completed', 'paused', 'onboarding')
  AND NOT EXISTS (SELECT 1 FROM onboarding_submissions s WHERE s.ghl_contact_id = player_contacts.contact_id AND s.flow_version = 2);
