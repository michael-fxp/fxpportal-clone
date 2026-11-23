-- Issue #180, "A clear bank-transfer payment screen with copy buttons and help".
-- 1. payment_plans.fx_rates_json: the rates locked on the offer when it is created (or reopened), taken from the admin's fx: settings:
--    { "rates": { "USD": "0.9222539887", ... }, "perEur": { "USD": "1.0843", ... }, "takenAt": "<ISO time>", "source": "settings" }.
--    `rates` is 1 unit of the currency in EUR (the same column and meaning as PR #196); `perEur` keeps the admin's own figure (units per 1 EUR) so the quotes stay exact.
--    NULL: an offer from before this change; its rate is fixed the first time the payment screen shows, as before (fx_currency, fx_rate, fx_fixed_at).
--    PR #196 adds the same column and plan_payments.paid_rate below: whichever of the two merges second drops its duplicate ALTERs.
-- 2. The transfer as staff recorded it reuses migration 0046's plan_payments.currency and received_minor (the currency and the amount received in it; amount_minor stays the
--    EUR value, so every balance and check keeps working in EUR). plan_payments.paid_rate adds the locked rate used to work out that EUR value (EUR per unit); NULL when staff
--    entered both amounts themselves (issue #176) or the payment is in EUR.
-- 3. plan_payments.declared_currency and declared_amount_minor: what the player ticked they sent with the proof (the amount at the locked rate, computed by the server).
--    Not the same as currency / received_minor: the declared amount is the player's, before staff check the bank.
-- 4. payment_plans.card_price_minor: the card price of a card link a funds reviewer issued (full price + 5%, in cents). NULL: the standard price applies (an older card request).
-- 5. card_links: a card payment link a funds reviewer issued without a player request (no card on request any more). Full payment only; who issued it and why.
ALTER TABLE payment_plans ADD COLUMN fx_rates_json TEXT;
ALTER TABLE payment_plans ADD COLUMN card_price_minor INTEGER CHECK (card_price_minor IS NULL OR card_price_minor > 0);
ALTER TABLE plan_payments ADD COLUMN paid_rate TEXT;
ALTER TABLE plan_payments ADD COLUMN declared_currency TEXT;
ALTER TABLE plan_payments ADD COLUMN declared_amount_minor INTEGER;
CREATE TABLE card_links (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES onboarding_submissions(id),
  invoice_url TEXT NOT NULL CHECK (invoice_url LIKE 'https://%' AND length(invoice_url) <= 2000),
  price_minor INTEGER NOT NULL CHECK (price_minor > 0),
  reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 1000),
  issued_by TEXT NOT NULL,
  issued_at TEXT NOT NULL,
  cancelled_at TEXT,
  closed_at TEXT
);
CREATE INDEX idx_card_links_submission ON card_links(submission_id, issued_at);
CREATE UNIQUE INDEX uq_card_links_open ON card_links(submission_id) WHERE closed_at IS NULL;
