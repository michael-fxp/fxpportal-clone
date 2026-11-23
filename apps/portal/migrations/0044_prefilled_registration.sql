-- Issue #173, "Registration prefilled and mostly dropdowns". Additive only: existing plans keep their rows; the new columns start NULL (a registration from before this change).
-- 1. lead_contact_id: the GHL contact the closer picked in the lead search. The player's contact is linked to it, whatever email the closer typed afterwards.
-- 2. payer_kind: player, parent or other ("Player is paying" ticked, or the payer chosen). eu_home: the VAT question (yes, no, not_sure), for the VAT state.
-- 3. expiry_preset: 48h, 72h, 7d or custom. The deadline itself stays in offer_expires_on, offer_expires_time (23:59) and offer_zone (from the player's country).
-- 4. goal_key and target_country: the goal dropdown and the target country (ISO alpha-2, it drives the window countdown). profile_json: date of birth, nationality,
--    passports and up to 3 positions from the lead.
ALTER TABLE payment_plans ADD COLUMN lead_contact_id TEXT;
ALTER TABLE payment_plans ADD COLUMN payer_kind TEXT CHECK (payer_kind IS NULL OR payer_kind IN ('player', 'parent', 'other'));
ALTER TABLE payment_plans ADD COLUMN eu_home TEXT CHECK (eu_home IS NULL OR eu_home IN ('yes', 'no', 'not_sure'));
ALTER TABLE payment_plans ADD COLUMN expiry_preset TEXT CHECK (expiry_preset IS NULL OR expiry_preset IN ('48h', '72h', '7d', 'custom'));
ALTER TABLE payment_plans ADD COLUMN goal_key TEXT;
ALTER TABLE payment_plans ADD COLUMN target_country TEXT CHECK (target_country IS NULL OR length(target_country) = 2);
ALTER TABLE payment_plans ADD COLUMN profile_json TEXT;
