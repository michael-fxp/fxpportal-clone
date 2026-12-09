-- Issue #482 (epic #474 W1): staff publish an Opportunity Bank row to players as a normal Opportunities log row. Additive.
-- perks and requirements: optional texts with the bank's caps, shown only on a live player's card. bank_id: the source bank row (staff only; never sent to players).
-- Pay is never copied: the opportunities table has no pay column.
ALTER TABLE opportunities ADD COLUMN perks TEXT CHECK (perks IS NULL OR length(perks) <= 120);
ALTER TABLE opportunities ADD COLUMN requirements TEXT CHECK (requirements IS NULL OR length(requirements) <= 200);
ALTER TABLE opportunities ADD COLUMN bank_id TEXT REFERENCES opportunity_bank(id);
CREATE INDEX opportunities_bank_id ON opportunities(bank_id) WHERE bank_id IS NOT NULL;
