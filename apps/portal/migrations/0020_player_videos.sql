-- Video Highlights workflow (plan 0076). Statuses live in D1, never in GHL tags (plan 0030). Numbered 0020: 0015 to 0017 stay unused (see 0018).
-- The name snapshot means a board makes no GHL call per card. assigned_editor_id and actor_id hold an account id with no foreign key, like onboarding_submissions.player_account_id,
-- so a later rebuild of `account` (0011, 0018) does not have to stash these tables. last_reminder_at is for the 3-day job of PR C and stays empty until then.
CREATE TABLE player_videos (
  id TEXT PRIMARY KEY,
  ghl_contact_id TEXT NOT NULL,
  player_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'uploaded' CHECK (status IN ('uploaded','admin_review','files_missing','ready_for_editing','editing','final_review','player_review','revision','done')),
  assigned_editor_id TEXT,
  assigned_at TEXT,
  on_screen_label TEXT NOT NULL DEFAULT '',
  clip_note TEXT NOT NULL DEFAULT '',
  missing_files_note TEXT,
  revision_count INTEGER NOT NULL DEFAULT 0 CHECK (revision_count BETWEEN 0 AND 3),
  review_sent_at TEXT,
  last_reminder_at TEXT,
  approved_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
-- One open video per player.
CREATE UNIQUE INDEX idx_player_videos_one_open ON player_videos(ghl_contact_id) WHERE status <> 'done';
CREATE INDEX idx_player_videos_contact ON player_videos(ghl_contact_id, created_at DESC);
CREATE INDEX idx_player_videos_editor ON player_videos(assigned_editor_id, status);

-- Everything is a link in phase 1 (decision 4). Phase 2 adds an R2 key in its own migration. A new final or CapCut link is a new row; the newest one counts.
CREATE TABLE player_video_files (
  id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL REFERENCES player_videos(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('photo','clip','final','capcut')),
  url TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_player_video_files_video ON player_video_files(video_id, kind);

-- Who moved a video, when, from which status to which, and the note they gave. A CapCut link saved without a move has the same from and to status.
CREATE TABLE player_video_events (
  id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL REFERENCES player_videos(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_player_video_events_video ON player_video_events(video_id, created_at DESC);

-- Highlight Editors becomes opt-in (decision 3). The hub had no page, so nobody loses anything.
DELETE FROM user_hub_access WHERE hub = 'highlight_editors';
