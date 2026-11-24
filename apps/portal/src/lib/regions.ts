/**
 * Issue #184: the five target regions of Addendum A and the country (ISO alpha-2) to region map. A first version: #198 (the player's target regions) and #201
 * (the country to region mapping) take this over and extend it, so keep the API small: `REGIONS`, `Region` and `regionOf`.
 * Each country is in one region only. The Nordic and Baltic countries are in "Scandinavia and the Baltics", not in "Europe" (JAY to confirm).
 */
export const REGIONS = [
  { value: "europe", label: "Europe" },
  { value: "nordic_baltic", label: "Scandinavia and the Baltics" },
  { value: "north_america", label: "North America" },
  { value: "oceania", label: "Australia and NZ" },
  { value: "asia", label: "Asia" },
] as const;
export type Region = typeof REGIONS[number]["value"];

const MEMBERS: Record<Region, readonly string[]> = {
  nordic_baltic: ["SE", "NO", "DK", "FI", "IS", "FO", "AX", "EE", "LV", "LT"],
  europe: ["GB", "IE", "FR", "DE", "NL", "BE", "LU", "CH", "AT", "LI", "IT", "SM", "VA", "MT", "ES", "PT", "AD", "MC", "GI", "PL", "CZ", "SK", "HU", "SI", "HR", "BA", "RS", "ME", "MK", "AL", "XK",
    "GR", "CY", "BG", "RO", "MD", "UA", "BY", "RU", "TR", "GE", "AM", "AZ", "IL", "IM", "JE", "GG"],
  north_america: ["US", "CA", "MX", "PR"],
  oceania: ["AU", "NZ"],
  asia: ["JP", "KR", "CN", "HK", "MO", "TW", "MN", "TH", "VN", "MY", "SG", "ID", "PH", "KH", "LA", "MM", "BN", "TL", "IN", "PK", "BD", "LK", "NP", "BT", "MV", "AF",
    "IR", "IQ", "SA", "AE", "QA", "KW", "BH", "OM", "YE", "JO", "LB", "SY", "PS", "KZ", "UZ", "TM", "KG", "TJ"],
};
const BY_COUNTRY = new Map<string, Region>(Object.entries(MEMBERS).flatMap(([region, codes]) => codes.map(code => [code, region as Region] as const)));

/** The region a country is in by the code map, or null (a country outside the five regions, or no country). The admin mapping (#201) starts from this map. */
export const regionOf = (country: string | null | undefined): Region | null => BY_COUNTRY.get((country ?? "").trim().toUpperCase()) ?? null;

/** A country to region mapping: one region or none per country. */
export type RegionMapping = (country: string) => Region | null;
export const isRegion = (value: unknown): value is Region => REGIONS.some(region => region.value === value);
/**
 * Issue #201: the one mapping the countdown, the results pick and the opportunities (#202) use. An admin override (table `country_regions`, edited on Window Dates) wins,
 * including an override to no region (null); else the code map (`regionOf`).
 */
export function regionMapping(overrides: ReadonlyMap<string, Region | null>): RegionMapping {
  return country => { const code = country.trim().toUpperCase(); return overrides.has(code) ? overrides.get(code)! : regionOf(code); };
}

/**
 * Issue #198 (Addendum A1): the player's target regions are the five regions or "Open to anywhere". "Open to anywhere" is a key, not a region: it maps no country, and it is
 * only ever picked alone (ticking it clears the others).
 */
export const OPEN_TO_ANYWHERE = { value: "anywhere", label: "Open to anywhere" } as const;
export type TargetRegion = Region | typeof OPEN_TO_ANYWHERE.value;
export const TARGET_REGIONS: readonly { value: TargetRegion; label: string }[] = [...REGIONS, OPEN_TO_ANYWHERE];
