-- Issue #201 (Addendum A2): the admin mapping of a Window Dates country to one of the five target regions. Overrides only: a country with no row uses the code map
-- (regionOf in lib/regions.ts, Nordic and Baltic countries only in "Scandinavia and the Baltics"). region NULL means the admin set the country to no region.
-- One resolver (regionMapping) serves the countdown, the results pick and the opportunities (#202). Edited on /window-dates (admins only); a change applies on the next page load.
CREATE TABLE country_regions (
  country TEXT PRIMARY KEY CHECK (length(country) = 2 AND country = upper(country)),
  region TEXT CHECK (region IS NULL OR region IN ('europe', 'nordic_baltic', 'north_america', 'oceania', 'asia')),
  updated_at TEXT NOT NULL,
  updated_by TEXT
);
