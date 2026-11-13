-- Explicit assignment boundaries preserve legacy activity and the original editing clock.
ALTER TABLE player_video_events ADD COLUMN event_kind TEXT CHECK (event_kind IN ('assigned', 'reassigned', 'capcut'));
ALTER TABLE player_video_events ADD COLUMN previous_editor_id TEXT;
ALTER TABLE player_video_events ADD COLUMN new_editor_id TEXT;
CREATE INDEX player_video_assignment_events ON player_video_events(video_id, event_kind, created_at);
