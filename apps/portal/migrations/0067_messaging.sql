-- Issue #266: messaging inside the portal. Direct messages between a player and the FXP team (admins and staff), and one-way staff announcements to a group of
-- players (owner decision, 25 Nov 2026). No player-to-player chat. Nothing is sent to GHL. Additive only: new tables, no change to existing ones.

-- 1. message_threads: one thread per player account, made on the first message (from either side). Read state per side: the player's own time, and one time for the
--    whole team (any staff member who opens the thread reads it for the team). player_emailed_at: the last "unread message" email to the player (at most one an hour).
CREATE TABLE message_threads (
  player_account_id TEXT PRIMARY KEY REFERENCES account(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  last_message_at TEXT NOT NULL,
  last_player_message_at TEXT,
  last_staff_message_at TEXT,
  player_read_at TEXT,
  staff_read_at TEXT,
  player_emailed_at TEXT
);
CREATE INDEX idx_message_threads_last ON message_threads(last_message_at);

-- 2. messages: text only, 1 to 2,000 characters. sender_side 'staff' shows as "FXP team" to the player; the staff member's account and name are kept for the team.
CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  player_account_id TEXT NOT NULL REFERENCES message_threads(player_account_id) ON DELETE CASCADE,
  sender_side TEXT NOT NULL CHECK (sender_side IN ('player', 'staff')),
  sender_account_id TEXT,
  sender_name TEXT,
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  created_at TEXT NOT NULL
);
CREATE INDEX idx_messages_thread ON messages(player_account_id, created_at);

-- 3. announcements: one-way, from an admin to a group: every live player, the players of one window (plan_pathway.window1, YYYY-01 or YYYY-07) or the players at one
--    stage (1 to 5). The group is resolved when posted: the recipients are stored, so a player who joins later does not see older announcements.
CREATE TABLE announcements (
  id TEXT PRIMARY KEY,
  audience TEXT NOT NULL CHECK (audience IN ('live', 'window', 'stage')),
  audience_value TEXT,
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  author_account_id TEXT,
  author_name TEXT,
  recipient_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_announcements_created ON announcements(created_at);

-- 4. announcement_recipients: one row per player the announcement reached, with the player's read time.
CREATE TABLE announcement_recipients (
  announcement_id TEXT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  read_at TEXT,
  PRIMARY KEY (announcement_id, account_id)
);
CREATE INDEX idx_announcement_recipients_account ON announcement_recipients(account_id, read_at);
