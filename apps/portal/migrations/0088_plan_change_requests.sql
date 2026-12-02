-- Issue #359 (R2 fix first): the player's "Request a change to my plan". Additive only: one nullable column and one partial index on `payment_tasks`.
--
-- 1. `payment_tasks.request_text`: what the player wrote ("I'd like to change my plan: ..."), on a `plan_change_request` task. The kind is checked in code (0085), not here.
ALTER TABLE payment_tasks ADD COLUMN request_text TEXT CHECK (request_text IS NULL OR length(request_text) <= 1100);
-- 2. One open plan change request per plan: a second request while one is open is refused (409), and a double click writes one row.
CREATE UNIQUE INDEX uq_payment_tasks_plan_change ON payment_tasks(submission_id) WHERE kind = 'plan_change_request' AND status = 'open';
