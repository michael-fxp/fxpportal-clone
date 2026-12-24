-- Issue #758: the second payment of a plain Split is asked for once the player approves the highlight video. Additive only: four columns, no existing row changes.
-- second_due_after_video: 1 on registrations made from this release (the second payment falls due 7 days after the approval; no date picker). 0: the older rules.
ALTER TABLE payment_plan_extras ADD COLUMN second_due_after_video INTEGER NOT NULL DEFAULT 0;
-- When the player approved their video. Only the approval code writes it, so a video approved before this release never has it (those players get no 3-day reminder).
ALTER TABLE payment_plan_extras ADD COLUMN video_approved_at TEXT;
-- When a funds reviewer set the second payment date: that date shows the payment card at once.
ALTER TABLE payment_plan_extras ADD COLUMN second_date_set_at TEXT;
-- When staff turned the second payment reminders off for this player (NULL: on).
ALTER TABLE payment_plan_extras ADD COLUMN second_reminders_off_at TEXT;
