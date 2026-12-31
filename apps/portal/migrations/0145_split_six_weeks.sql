-- Issue #908: 1 on a plan whose Acceptance Letter is written under the 6-week rule (registered, or changed with Change plan, from this release). NULL: the letter's older rule stands.
ALTER TABLE payment_plan_extras ADD COLUMN second_due_six_weeks INTEGER;
