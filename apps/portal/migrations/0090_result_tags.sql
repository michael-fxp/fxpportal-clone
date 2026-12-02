-- Issue #362: "Players like you" on the unpaid Home. Each result gets an optional short video link (https), a route (the region the player came from and the region of the move,
-- both from the 8 target regions) and a level tag (the player's level when they joined FXP). Add-only: every column is nullable, so existing results are unchanged.
ALTER TABLE results ADD COLUMN video_url TEXT CHECK (video_url IS NULL OR (video_url LIKE 'https://%' AND length(video_url) <= 500));
ALTER TABLE results ADD COLUMN route_from TEXT CHECK (route_from IS NULL OR route_from IN ('scandinavia', 'central_europe', 'eastern_europe', 'western_europe', 'uk_ireland', 'north_america', 'asia', 'oceania'));
ALTER TABLE results ADD COLUMN route_to TEXT CHECK (route_to IS NULL OR route_to IN ('scandinavia', 'central_europe', 'eastern_europe', 'western_europe', 'uk_ireland', 'north_america', 'asia', 'oceania'));
ALTER TABLE results ADD COLUMN level_tag TEXT CHECK (level_tag IS NULL OR level_tag IN ('Amateur', 'Low semi pro', 'Semi pro', 'Low pro', 'Mid pro', 'College or academy'));
