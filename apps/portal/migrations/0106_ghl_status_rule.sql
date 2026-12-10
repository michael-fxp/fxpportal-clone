-- Issue #526 (epic #500): which GHL rule computed a row's `ghl_status` (migration 0105). 1 = the #526 rule (trimmed, tags and Program Status without case, "Pause" or
-- "Paused"). NULL = a row written before this release, under the exact-case rule. The sync's first run over a NULL row only records the #526 value and sets 1, never
-- changing `status` (decision 5, no backfill); after that every run copies real GHL changes (#502). The DEFAULT marks every row added from now on, whatever path adds
-- it, so a row seeded or synced on this release never takes that one-time path. On a marked row `ghl_status` NULL means "GHL put the contact in no list" (every
-- marked row is written from a GHL read), so a GHL move from no list to a status is a change the sync copies. ADD COLUMN fills existing rows with the DEFAULT, so they are set back to NULL here.
ALTER TABLE player_contacts ADD COLUMN ghl_status_rule INTEGER DEFAULT 1 CHECK (ghl_status_rule IS NULL OR ghl_status_rule = 1);
UPDATE player_contacts SET ghl_status_rule = NULL;
