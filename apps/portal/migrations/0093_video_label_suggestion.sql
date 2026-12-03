-- Issue #367 (R2 §7, epic #358): the on-screen label is built from the CV, and the player can only suggest another. Additive only: nullable columns, no existing row changes.
--
-- `label_from_cv`: 1 on a video sent from this release on, whose label follows the CV ("{name} · {primary position} · {year of birth}") until it is done; NULL on a video
--   sent before, whose free-text `on_screen_label` is kept unchanged. `on_screen_label` holds the CV label at the last send, for when the CV has nothing to build one from.
-- `label_suggestion`: the label the player suggested instead, up to 120 characters (checked by the route).
-- `label_state`: `suggested` (waiting for the staff member doing the footage check), `approved` (the label is the suggestion) or `declined` (the label stays the CV's).
-- `label_decided_by`, `label_decided_at`: the staff account and the time of the approval or decline, for the activity log.
ALTER TABLE player_videos ADD COLUMN label_from_cv INTEGER CHECK (label_from_cv IS NULL OR label_from_cv = 1);
ALTER TABLE player_videos ADD COLUMN label_suggestion TEXT;
ALTER TABLE player_videos ADD COLUMN label_state TEXT CHECK (label_state IS NULL OR label_state IN ('suggested', 'approved', 'declined'));
ALTER TABLE player_videos ADD COLUMN label_decided_by TEXT;
ALTER TABLE player_videos ADD COLUMN label_decided_at TEXT;
