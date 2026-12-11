-- Issue #532 (decision 8): the "VSL only" mark. The seed imports an Onboarding-tab row whose Status is "VSL only" as Onboarding with vsl_only = 1, so the player can
-- upgrade later without a re-import. Admins see it as a badge, filter Players by it, and clear it (audited `player.vsl_only_removed`) when the player upgrades.
ALTER TABLE player_contacts ADD COLUMN vsl_only INTEGER NOT NULL DEFAULT 0 CHECK (vsl_only IN (0, 1));
