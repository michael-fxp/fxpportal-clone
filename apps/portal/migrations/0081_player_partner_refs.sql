-- Issue #268, slice B: a random reference per assignment (player_partners row). It is the only player identifier a partner ever sees (/partner/players/<ref> and
-- /api/partner/players/<ref>/…), never the GHL contact id. Additive only: every existing assignment gets its own ref here; every new one is given a ref when it is
-- inserted (server/partners.ts setPlayerPartners and importPartners). Removing and re-adding an assignment makes a new ref, so an old link stops working.
ALTER TABLE player_partners ADD COLUMN ref TEXT;
UPDATE player_partners SET ref = lower(hex(randomblob(16))) WHERE ref IS NULL;
CREATE UNIQUE INDEX idx_player_partners_ref ON player_partners(ref);
