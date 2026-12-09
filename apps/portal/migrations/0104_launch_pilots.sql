-- Issue #503: /launch hardening. Additive, plus one settings key moved.
-- launch_pilots: the players an admin ticked for the Pilot launch mode, keyed by GHL contact (staff pick players before Create accounts has run for all of them).
-- No foreign key on purpose (player_contacts can be rebuilt by later migrations). picked_by is the admin's account id, picked_at is ISO time.
CREATE TABLE launch_pilots (
  contact_id TEXT PRIMARY KEY,
  picked_by TEXT NOT NULL,
  picked_at TEXT NOT NULL
);
-- The launch mode is the portal_settings key `launch_mode` ('off', 'pilot' or 'everyone', missing = off). It replaces the #478 switch `launch_enabled`: 'on' becomes 'everyone'.
INSERT INTO portal_settings(key, value, updated_at, updated_by)
  SELECT 'launch_mode', 'everyone', updated_at, updated_by FROM portal_settings WHERE key = 'launch_enabled' AND value = 'on'
  ON CONFLICT(key) DO NOTHING;
DELETE FROM portal_settings WHERE key = 'launch_enabled';
