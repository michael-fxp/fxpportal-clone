-- Plan 0108 review fixes, round 13 (PR #150). payment_plans.invite_link and invite_id: the player's current live set-password link and its invitation, so the WhatsApp
-- set_password message re-uses the emailed link instead of issuing a new one (owner decision 19 Nov 2026, criterion 3). The link is a secret: it is never logged, never in
-- the evidence log or export, and never selected into an admin API or page payload. Written only while its invitation is the open one (a newer invitation revokes it).
ALTER TABLE payment_plans ADD COLUMN invite_link TEXT;
ALTER TABLE payment_plans ADD COLUMN invite_id TEXT;
