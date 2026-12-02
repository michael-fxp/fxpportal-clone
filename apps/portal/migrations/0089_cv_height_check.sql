-- Issue #360: the height flag tick on a CV approval. Add-only: one nullable column on `player_cv_events`. No row is rewritten and nothing is dropped, so every existing
-- event keeps `height_check = NULL` (no flag ticked). An admin's approval of a CV whose height is flagged writes the flag it ticked (for example "ST at 168 cm, under 170 cm"),
-- with the actor and time the event already holds. Staff only: the player's reads never select it, and it is not the event's `note`, which a player may see.
-- Numbered 0089 because open PR #377 adds 0088.
ALTER TABLE player_cv_events ADD COLUMN height_check TEXT;
