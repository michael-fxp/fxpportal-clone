-- Issue #502 (PR B, QA check 1): who sent a proof. The account id of the player or of the linked parent who uploaded it (`planProofUpload`). Staff see "Parent" on a parent's
-- proof, and a rejected proof is mailed to the parent who sent it. NULL on rows from before this release and on parts staff recorded without an upload (read as the player).
ALTER TABLE plan_payments ADD COLUMN uploaded_by TEXT;
-- Owner decision (11 Dec 2026): a linked parent may also accept the Terms of Service (the proof's "I sent it" tick) and pick the second payment date (with the first proof).
-- Who did each is kept with the record: the account id of the player or the parent. NULL on rows from before this release. In payment_plan_extras: payment_plans is at
-- D1's column limit.
ALTER TABLE payment_plan_extras ADD COLUMN terms_accepted_by TEXT;
ALTER TABLE payment_plan_extras ADD COLUMN second_due_picked_by TEXT;
