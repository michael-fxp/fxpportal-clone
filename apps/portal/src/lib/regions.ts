/**
 * The player's target regions and the country (ISO alpha-2) to region map. Issue #184 started it with five regions; issue #243 switched it to the Portal Pack's eight
 * (chapter 5 §3), in pack order. Each country is in one region only. The Baltic countries stay in Scandinavia (Senior Developer, #243); an admin can override a country on
 * Window Dates (#201). "Open to anywhere" is gone: a saved "anywhere" became all eight regions (migration 0059).
 */
export const REGIONS = [
  { value: "scandinavia", label: "Scandinavia" },
  { value: "central_europe", label: "Central Europe" },
  { value: "eastern_europe", label: "Eastern Europe" },
  { value: "western_europe", label: "Western Europe" },
  { value: "uk_ireland", label: "UK and Ireland" },
  { value: "north_america", label: "North America" },
  { value: "asia", label: "Asia" },
  { value: "oceania", label: "Oceania" },
] as const;
export type Region = typeof REGIONS[number]["value"];
/** The four European regions. */
export const EUROPEAN_REGIONS: readonly Region[] = ["central_europe", "eastern_europe", "western_europe", "uk_ireland"];

const MEMBERS: Record<Region, readonly string[]> = {
  scandinavia: ["SE", "NO", "DK", "FI", "IS", "FO", "AX", "EE", "LV", "LT"],
  uk_ireland: ["GB", "IE", "IM", "JE", "GG"],
  western_europe: ["FR", "BE", "NL", "LU", "MC", "ES", "PT", "AD", "IT", "SM", "VA", "MT", "GI"],
  central_europe: ["DE", "AT", "CH", "LI", "PL", "CZ", "SK", "HU", "SI"],
  eastern_europe: ["HR", "BA", "RS", "ME", "MK", "AL", "XK", "GR", "CY", "BG", "RO", "MD", "UA", "BY", "RU", "TR", "GE", "AM", "AZ", "IL"],
  north_america: ["US", "CA", "MX", "PR"],
  oceania: ["AU", "NZ"],
  asia: ["JP", "KR", "CN", "HK", "MO", "TW", "MN", "TH", "VN", "MY", "SG", "ID", "PH", "KH", "LA", "MM", "BN", "TL", "IN", "PK", "BD", "LK", "NP", "BT", "MV", "AF",
    "IR", "IQ", "SA", "AE", "QA", "KW", "BH", "OM", "YE", "JO", "LB", "SY", "PS", "KZ", "UZ", "TM", "KG", "TJ"],
};
const BY_COUNTRY = new Map<string, Region>(Object.entries(MEMBERS).flatMap(([region, codes]) => codes.map(code => [code, region as Region] as const)));

/** The region a country is in by the code map, or null (a country outside the eight regions, or no country). The admin mapping (#201) starts from this map. */
export const regionOf = (country: string | null | undefined): Region | null => BY_COUNTRY.get((country ?? "").trim().toUpperCase()) ?? null;

/**
 * Issue #234: the unpaid Home's market line. The region labels in the given order (unknown keys and repeats dropped), at most `max` named, then "and N more":
 * "Scandinavia", "Scandinavia and Asia", "Scandinavia, Asia and Oceania", "Scandinavia, Asia, Oceania and 2 more". No known region: null.
 */
export function regionListText(regions: readonly string[], max = 3): string | null {
  const labels = [...new Set(regions)].flatMap(key => REGIONS.find(region => region.value === key)?.label ?? []);
  if (!labels.length) return null;
  const named = labels.slice(0, max), rest = labels.length - named.length;
  if (rest > 0) return `${named.join(", ")} and ${rest} more`;
  return named.length === 1 ? named[0] : `${named.slice(0, -1).join(", ")} and ${named[named.length - 1]}`;
}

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

/** The player's target regions (Addendum A1, now the pack's eight). Kept as its own name for the closer form and the stored records. */
export type TargetRegion = Region;
export const TARGET_REGIONS: readonly { value: TargetRegion; label: string }[] = REGIONS;

/* ---------- Issue #243: the Addendum A values, mapped once by migration 0059 (kept pure and tested) ---------- */

/** The saved ticks of each Addendum A target region: Europe becomes the four European regions (no player loses coverage), "Open to anywhere" all eight. */
export const LEGACY_REGION_TICKS: Record<string, readonly Region[]> = {
  nordic_baltic: ["scandinavia"],
  europe: EUROPEAN_REGIONS,
  north_america: ["north_america"],
  oceania: ["oceania"],
  asia: ["asia"],
  anywhere: REGIONS.map(region => region.value),
};
/** A saved list of target regions in the new keys: each key mapped (a new key stays), in tick order, repeats removed, unknown keys dropped. */
export function mapLegacyRegions(keys: readonly string[]): Region[] {
  return [...new Set(keys.flatMap(key => (isRegion(key) ? [key] : LEGACY_REGION_TICKS[key] ?? [])))];
}
/**
 * An admin override of the old `country_regions` (#201) in the new keys: Scandinavia and the Baltics → Scandinavia; Europe → the country's European region by the code map,
 * else Central Europe; North America, Asia and Australia and NZ (oceania) keep their key; no region (null) stays null.
 */
export function mapLegacyOverride(country: string, region: string | null): Region | null {
  if (region === null) return null;
  if (region === "europe") { const own = regionOf(country); return own && EUROPEAN_REGIONS.includes(own) ? own : "central_europe"; }
  if (region === "nordic_baltic") return "scandinavia";
  return isRegion(region) ? region : null;
}
