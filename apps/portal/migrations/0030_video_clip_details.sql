-- Issue #88: a clip's title and timestamps, the length the browser read from an uploaded clip, and the private R2 key of an uploaded photo or clip (`videos/<contact id>/<id>`). NULL for links and older rows.
ALTER TABLE player_video_files ADD COLUMN title TEXT;
ALTER TABLE player_video_files ADD COLUMN timestamps TEXT;
ALTER TABLE player_video_files ADD COLUMN duration_seconds INTEGER;
ALTER TABLE player_video_files ADD COLUMN file_key TEXT;
