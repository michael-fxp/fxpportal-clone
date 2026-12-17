-- Issue #438 (epic #606): signed-in players reach support through their Portal Messages team thread, behind the `support_messaging` setting (portal_settings, migration 0033; no table).
-- Additive: two nullable columns, no change to existing rows.
-- messages.context: the screen a player's message was sent from (a key such as `payment-trouble`, `released` or `contacts-card`; lib/support-target.ts has the list). The team sees it as
--   "Sent from: payment screen". NULL on every older row and on every message that did not come from a "Message the team" link.
-- message_threads.staff_nudged_at: the last "player message waiting" email to the team's support address (at most one an hour per thread, `runSupportNudges`). NULL: never sent.
ALTER TABLE messages ADD COLUMN context TEXT;
ALTER TABLE message_threads ADD COLUMN staff_nudged_at TEXT;
