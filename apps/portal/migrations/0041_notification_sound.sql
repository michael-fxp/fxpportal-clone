-- Issue #139: the account's "Play a sound" setting for new notifications. On by default; additive only.
ALTER TABLE account ADD COLUMN notification_sound INTEGER NOT NULL DEFAULT 1;
