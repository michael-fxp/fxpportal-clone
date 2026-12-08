-- Issue #487: migrated existing players land on the live Home. Add-only: one nullable column on `player_contacts`; the only rows changed are the backfill below.
-- `migrated_live_at` is set when a contact is added (import apply, single-email import, nightly sync) with status Active, Completed or Paused (owner decision 8 Dec 2026)
-- and the contact has no new-flow (`flow_version = 2`) registration. A later status change never sets or clears it. `migratedLiveSql` in src/lib/player-stage.ts is the same rule.
ALTER TABLE player_contacts ADD COLUMN migrated_live_at TEXT;
-- The backfill: the existing players already imported by that rule, dated by the row's last update. Idempotent (only rows still NULL).
UPDATE player_contacts SET migrated_live_at = updated_at
WHERE migrated_live_at IS NULL AND status IN ('active', 'completed', 'paused')
  AND NOT EXISTS (SELECT 1 FROM onboarding_submissions s WHERE s.ghl_contact_id = player_contacts.contact_id AND s.flow_version = 2);
