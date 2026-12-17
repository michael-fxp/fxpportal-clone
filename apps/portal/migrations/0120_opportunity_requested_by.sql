-- Issue #605 (epic #606): a linked guardian can request an opportunity for their child. `opportunity_requests.account_id` stays the player the request is for; `requested_by` is the
-- account that sent it (the guardian's own `parent` account, else the player: every new request writes it, a player's own too), so the activity log can show "<Parent Name> (Guardian)".
-- NULL only on rows from before this release: read as the player (`COALESCE(requested_by, account_id)`). `status_by` keeps changing with each status, so it cannot hold this.
ALTER TABLE opportunity_requests ADD COLUMN requested_by TEXT;
