-- The CV link as it was when the player submitted (plan 0076 PR B, decision 6). The admin board makes no GHL call per card, so it reads this copy, like the name snapshot. NULL shows as "No CV".
ALTER TABLE player_videos ADD COLUMN cv_url TEXT;
