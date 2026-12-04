-- Issue #375: group chats and live messages, on top of #266 (migration 0067). Additive only: four new tables, no change to an existing table or row.
-- Everything here is used only while the `messages_v2` switch is on (portal_settings key `messages_v2` = 'on', or env MESSAGES_V2=on). With it off, nothing reads or writes these tables.
-- Live delivery (apps/portal-chat, one Durable Object per conversation) stores nothing: D1 stays the only record of messages.

-- 1. message_groups: a named group an admin made. archived_at set: read only and hidden unless the "Archived" filter is on. Every staff member with messages.inbox sees every group.
--    staff_read_at: one read time for the whole team (as message_threads.staff_read_at); last_player_message_at: the team's unread check.
CREATE TABLE message_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  created_by TEXT,
  created_at TEXT NOT NULL,
  archived_at TEXT,
  last_message_at TEXT,
  last_player_message_at TEXT,
  staff_read_at TEXT
);
CREATE INDEX idx_message_groups_last ON message_groups(archived_at, last_message_at);

-- 2. message_group_members: the players in a group (at most 200, checked by the portal). Removing a player deletes the row (no access left, history included).
--    notified_at: the time of the member's open bell notice for this group; null again once the member reads the group, so a busy group gives one notice until read.
CREATE TABLE message_group_members (
  group_id TEXT NOT NULL REFERENCES message_groups(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  added_by TEXT,
  added_at TEXT NOT NULL,
  read_at TEXT,
  muted_at TEXT,
  notified_at TEXT,
  PRIMARY KEY (group_id, account_id)
);
CREATE INDEX idx_message_group_members_account ON message_group_members(account_id);

-- 3. group_messages: text only. A deleted message keeps its row with an empty body, deleted_at and deleted_by (it shows "Message deleted"), so the body may be empty.
--    sender_side 'staff' shows as "FXP team" to players; players see other players by first name. sender_name is kept for the team.
CREATE TABLE group_messages (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES message_groups(id) ON DELETE CASCADE,
  sender_account_id TEXT REFERENCES account(id) ON DELETE SET NULL,
  sender_side TEXT NOT NULL CHECK (sender_side IN ('player', 'staff')),
  sender_name TEXT,
  body TEXT NOT NULL CHECK (length(body) BETWEEN 0 AND 2000),
  created_at TEXT NOT NULL,
  deleted_at TEXT,
  deleted_by TEXT
);
CREATE INDEX idx_group_messages_group ON group_messages(group_id, created_at);
CREATE INDEX idx_group_messages_sender ON group_messages(sender_account_id);

-- 4. group_guardian_notices: one guardian email per player, ever (the first time a minor is added to any group).
CREATE TABLE group_guardian_notices (
  account_id TEXT PRIMARY KEY,
  sent_at TEXT NOT NULL
);
