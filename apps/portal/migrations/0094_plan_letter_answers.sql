-- Issue #334 (PRD section 3.3 and 3.4): the two pre-call letter fields of a plan, "Countries you've already tried" and the closer's answer to the player's call question.
-- Additive only: one new side table, one row per plan, like `plan_pathway` (0060) and `plan_change_approvals` (0092). `payment_plans` is at D1's 100-column limit, so nothing is
-- added to it. No existing table or row changes. A plan with no row has both fields blank, so older letters and their resends print neither line. The player's call question
-- itself is never stored.
CREATE TABLE plan_letter_answers (
  submission_id TEXT PRIMARY KEY REFERENCES payment_plans(submission_id),
  countries_tried TEXT CHECK (countries_tried IS NULL OR length(countries_tried) <= 200),
  call_answer TEXT CHECK (call_answer IS NULL OR length(call_answer) <= 300),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
