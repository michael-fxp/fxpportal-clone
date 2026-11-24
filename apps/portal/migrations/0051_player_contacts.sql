-- Issue #181: the player's contacts card, the "You're in" moment and the contact log.
-- The closer's WhatsApp number (E.164), set by an admin on the user's page. Empty: the closer button goes to FXP Support.
ALTER TABLE account ADD COLUMN whatsapp TEXT;
-- When the player first saw "You're in" on Home after the funds were received. Set once, conditionally (WHERE youre_in_seen_at IS NULL).
ALTER TABLE payment_plans ADD COLUMN youre_in_seen_at TEXT;
-- One log per registration: each WhatsApp tap from the contacts card (closer or support) and each staff note. Add only. Read by admins and the closer who onboarded the player.
CREATE TABLE contact_log (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES onboarding_submissions(id) ON DELETE CASCADE,
  player_account_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('whatsapp_tap','staff_note')),
  target TEXT CHECK (target IS NULL OR target IN ('closer','support')),
  body TEXT CHECK (body IS NULL OR length(body) <= 2000),
  actor_user_id TEXT,
  at TEXT NOT NULL,
  CHECK ((kind = 'whatsapp_tap' AND target IS NOT NULL AND body IS NULL) OR (kind = 'staff_note' AND target IS NULL AND body IS NOT NULL))
);
CREATE INDEX contact_log_submission ON contact_log(submission_id, at);
