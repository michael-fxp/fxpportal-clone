-- Issue #489 (epic #474 W1, owner decision 3 of 8 Dec 2026): an optional salary text on an Opportunities log row, shown only on a live player's card. Staff cannot
-- change it once the row has a request (`opportunityRoute` refuses with 409). The unpaid Home, the alert emails and the partner views never read it. Additive.
ALTER TABLE opportunities ADD COLUMN salary TEXT CHECK (salary IS NULL OR length(salary) <= 40);
