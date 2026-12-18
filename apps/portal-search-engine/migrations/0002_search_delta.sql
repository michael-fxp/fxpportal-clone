-- Search engine 0.3.0: Leads are indexed with the player type, kept by an hourly delta and one full load a night.
-- is_lead ranks Customers before Leads in the suggestions. mode is 'full' (every contact, then rows of other runs are deleted) or 'delta' (contacts GHL
-- changed since `since`, epoch milliseconds; nothing is deleted).
ALTER TABLE search_contact ADD COLUMN is_lead INTEGER NOT NULL DEFAULT 0 CHECK (is_lead IN (0, 1));
ALTER TABLE search_index_runs ADD COLUMN mode TEXT NOT NULL DEFAULT 'full' CHECK (mode IN ('full', 'delta'));
ALTER TABLE search_index_runs ADD COLUMN since INTEGER;
