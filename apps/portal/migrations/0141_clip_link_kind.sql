-- Issue #823: what the player said a clip link is: one action ('single') or a longer video ('full'). NULL for an uploaded file, a photo, an editor's item and every link sent before this.
ALTER TABLE player_video_files ADD COLUMN link_kind TEXT CHECK (link_kind IN ('single', 'full'));
ALTER TABLE player_extra_clips ADD COLUMN link_kind TEXT CHECK (link_kind IN ('single', 'full'));
