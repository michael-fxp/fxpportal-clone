-- Issue #273: the status moves with real events. Additive only. `cause` says why the portal set a stage by itself; NULL is a stage staff set by hand (set_by is then the admin).
--   sent_to_club: an opportunity request was sent to the club (stage 2, only if the player is below it).
--   club_responded: staff marked a club response (stage 3, only if the player is below it).
--   discussion_lapsed: an automatic stage 3 with no club discussion for 30 days returns to stage 2 (the floor). Stages 4 and 5 change only by staff.
-- player_stages.cause is the cause of the current stage, so the revert job touches only an automatic stage 3; player_stage_history.cause is what the activity log shows.
ALTER TABLE player_stages ADD COLUMN cause TEXT CHECK (cause IS NULL OR cause IN ('sent_to_club', 'club_responded', 'discussion_lapsed'));
ALTER TABLE player_stage_history ADD COLUMN cause TEXT CHECK (cause IS NULL OR cause IN ('sent_to_club', 'club_responded', 'discussion_lapsed'));
