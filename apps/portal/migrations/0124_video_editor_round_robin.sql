-- Issue #696 (epic #703): the Highlight Editor is picked by true round robin, and Assign then writes the tags, the contact type and the Owner to the player's GHL contact.
-- Add-only: two new tables, no data deleted.
--
-- video_editor_rotation: one row (id 1). `last_editor_id` is the editor the last round-robin Assign gave a video to. The next video goes to the active Highlight Editor with the
-- next account ID after it (the first one after the last in the list, wrapping to the start), so an editor who is disabled or loses the hub is skipped and a new one joins in
-- ID order. The pointer is written in the same D1 batch as the assignment (src/server/videos.ts `assignEditor`), and that batch writes nothing if the pointer moved since it
-- was read, so two Assigns at once never take the same "next". It starts at the editor of the last automatic assignment (none: the first editor by ID).
CREATE TABLE IF NOT EXISTS video_editor_rotation (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  last_editor_id TEXT,
  updated_at TEXT NOT NULL
);
INSERT OR IGNORE INTO video_editor_rotation (id, last_editor_id, updated_at)
  SELECT 1, (SELECT new_editor_id FROM player_video_events WHERE event_kind = 'assigned' AND new_editor_id IS NOT NULL ORDER BY created_at DESC, rowid DESC LIMIT 1), strftime('%Y-%m-%dT%H:%M:%fZ', 'now');

-- video_ghl_writes: the GHL job of one video (src/server/video-ghl-writes.ts), queued in the same batch as the assignment and run after it (at once, then from the 15-minute cron).
-- Three steps on the player's contact, each with its own done time so a retry repeats only what is missing and one failing step never blocks the others:
--   tags   add pro_pathway and cv_complete (only on the first assignment: `with_tags`)
--   type   set the contact type to customer (only on the first assignment)
--   owner  set Owner (assignedTo) to the GHL user whose email is the editor's portal email, on assign and on every reassign
-- `last_error` holds short codes only (for example `owner:no_ghl_user`, `type:ghl_422`), never a GHL message or an address.
-- A failed try waits 15, 30, 60 then 120 minutes; the 5th failure sets `failed_at` and is logged. The assignment itself is never rolled back.
-- Production with GHL_READ_ONLY on: the row waits and no try is counted. Anywhere else with the write gate closed (staging, local): `skipped_at` with `skip_reason`, final.
-- A portal-only contact (`skipped-` ID) is `skipped_at` too: it is never written.
CREATE TABLE IF NOT EXISTS video_ghl_writes (
  video_id TEXT PRIMARY KEY REFERENCES player_videos(id) ON DELETE CASCADE,
  editor_id TEXT NOT NULL,
  with_tags INTEGER NOT NULL DEFAULT 0,
  tags_done_at TEXT,
  type_done_at TEXT,
  owner_done_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  next_at TEXT NOT NULL,
  claimed_until TEXT,
  queued_at TEXT NOT NULL,
  done_at TEXT,
  failed_at TEXT,
  skipped_at TEXT,
  skip_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_video_ghl_writes_pending ON video_ghl_writes(next_at) WHERE done_at IS NULL AND failed_at IS NULL AND skipped_at IS NULL;
