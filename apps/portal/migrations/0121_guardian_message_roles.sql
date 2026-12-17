-- Issue #604 (epic #606): who wrote a 1:1 message, and what each linked guardian has read. Additive only.
-- 1. messages.sender_role: 'player', 'guardian' or 'staff'. NULL on every row from before this release: read as the row's sender_side ('player' is a Player, 'staff' is staff), so
--    old messages show the Player badge with no repair. A guardian's message keeps the guardian's own account id and name in sender_account_id and sender_name, so it still reads
--    "<Guardian name> + Guardian" after staff unlink the guardian from parent_links.
ALTER TABLE messages ADD COLUMN sender_role TEXT CHECK (sender_role IN ('player', 'guardian', 'staff'));

-- 2. guardian_reads: when a guardian last read the child's 1:1 thread. One row per (parent account, child). It never touches message_threads.player_read_at (the player's read
--    time, which the team's "Seen" receipt shows), and the player's read never touches it. No row: the guardian has read nothing since the link was made (parent_links.created_at).
CREATE TABLE guardian_reads (
  parent_account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  player_account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  messages_read_at TEXT NOT NULL,
  PRIMARY KEY (parent_account_id, player_account_id)
);

-- 3. guardian_notice_reads: the bell notices (rows of `notifications`, which belong to the child) a guardian has read. The child's own `notifications.read_at` is the player's and is
--    never written for a guardian. Notices made before the link was made are not unread for the guardian.
CREATE TABLE guardian_notice_reads (
  parent_account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  notification_id TEXT NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  read_at TEXT NOT NULL,
  PRIMARY KEY (parent_account_id, notification_id)
);

-- 4. A guardian linked before this release starts with nothing unread: parent_links.unread_from is the time before which the child's messages and bell notices are not unread for that
--    link. Set to the migration time for every existing link; NULL on a new link, which reads as parent_links.created_at (what was there before the link is not unread).
ALTER TABLE parent_links ADD COLUMN unread_from TEXT;
UPDATE parent_links SET unread_from = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');

-- 5. A guardian's message sent before this release was saved as a player message (sender_side 'player') under the guardian's own account id. Mark it a guardian message so it keeps the
--    Guardian badge. A player's own message has sender_account_id = player_account_id (or NULL) and stays NULL.
UPDATE messages SET sender_role = 'guardian' WHERE sender_side = 'player' AND sender_account_id IS NOT NULL AND sender_account_id <> player_account_id;
