-- Issue #686: the closer's optional Billing details for a new-flow registration. Additive: one new table, no existing table changes.
-- The invoice details screen fills the payer's address from it first, then from the player's GHL address. Nothing here is written to GHL.
-- Each value is '' when the closer left it empty. The closer (or an admin) may change it on /approvals/[id] until the payer sends the invoice details.
CREATE TABLE plan_billing (
  submission_id TEXT PRIMARY KEY,
  street TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  postcode TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
