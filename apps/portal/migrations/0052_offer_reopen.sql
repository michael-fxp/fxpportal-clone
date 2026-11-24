-- Issue #185: the player's one request to reopen an expired offer, and the reopen it led to.
-- When the player asked (the scheduled job reopens the offer 25 minutes later). A staff change of the expiry before the reopen clears it (the request is no longer needed).
ALTER TABLE payment_plans ADD COLUMN reopen_requested_at TEXT;
-- When the job reopened the offer on that request. Set once: a later expiry offers no second request ("Speak with your closer"). Staff changes never set it.
ALTER TABLE payment_plans ADD COLUMN reopened_at TEXT;
