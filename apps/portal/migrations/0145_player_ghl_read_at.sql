-- Issue #876: how new a player's level and positions are: the time (ISO) just before GHL was asked for the contact they came from, or the time of the portal save that set the level or a position.
-- A portal save of anything else leaves it as it is.
-- A GHL read is written only when it is newer than this. Add-only, no backfill: NULL means no such time is on record. `contact_copied_at` stays the time of the last full copy.
ALTER TABLE player_contacts ADD COLUMN ghl_read_at TEXT;
