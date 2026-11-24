-- Issue #200 (Addendum A3, A5): the letter opening, the goal sentence and the struggle paragraph, as the closer saved it. The letter prints this text (it is never rebuilt from
-- the Line library once saved, so a library edit does not change a plan's letter; a sent letter's snapshot is frozen anyway). NULL on a plan saved before #200: its letter keeps
-- the quoted goal line. For the "Other, in their words" struggle the closer writes a problem line and a fix line (lower case first, no final full stop) and picks the fix group;
-- needs_review = 1 marks the plan for Jaden's review on /approvals/[id] until an admin clears it.
ALTER TABLE player_goals ADD COLUMN letter_opening TEXT;
ALTER TABLE player_goals ADD COLUMN other_problem_line TEXT;
ALTER TABLE player_goals ADD COLUMN other_fix_line TEXT;
ALTER TABLE player_goals ADD COLUMN other_fix_group INTEGER NOT NULL DEFAULT 2 CHECK (other_fix_group IN (1, 2, 3));
ALTER TABLE player_goals ADD COLUMN needs_review INTEGER NOT NULL DEFAULT 0 CHECK (needs_review IN (0, 1));
