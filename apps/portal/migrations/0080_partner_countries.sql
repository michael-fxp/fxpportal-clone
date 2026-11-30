-- Issue #268 (plan 0116), slice A: the countries a placement partner covers. Admin sets them on /partners (partners.manage); slice C limits the partner's
-- opportunity form to them (any country when none are set). Additive only.
-- country is an ISO 3166-1 alpha-2 code in upper case, as player_markets and opportunities. created_by is the admin account id (no foreign key, as partners.created_by).
CREATE TABLE partner_countries (
  partner_id TEXT NOT NULL REFERENCES partners(id),
  country TEXT NOT NULL CHECK (length(country) = 2 AND country = upper(country)),
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  PRIMARY KEY (partner_id, country)
);
