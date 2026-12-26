/**
 * The ten target regions of issue #790, the countries of each and what the older region names read as. This is the one place that names them: every picker, label, ranking,
 * countdown and prefill reads from here.
 *
 * The keys start with `target_`, so a new tick never looks like an older stored one: the old `western_europe` and `asia` covered more than the new regions of the same name.
 * Stored values are never rewritten. `readRegions` and `readOverride` turn an old one into today's regions each time it is read.
 */
export const REGIONS = [
  { value: "target_western_europe", label: "Western Europe" },
  { value: "target_southern_europe", label: "Southern Europe" },
  { value: "target_central_eastern_europe", label: "Central and Eastern Europe" },
  { value: "target_nordics", label: "Nordics" },
  { value: "target_baltics", label: "Baltics" },
  { value: "target_north_america", label: "North America" },
  { value: "target_central_america", label: "Central America" },
  { value: "target_middle_east", label: "Middle East" },
  { value: "target_asia", label: "Asia" },
  { value: "target_australia_new_zealand", label: "Australia and New Zealand" },
] as const;
export type Region = typeof REGIONS[number]["value"];
export const isRegion = (value: unknown): value is Region => REGIONS.some(region => region.value === value);

/** Each country (ISO alpha-2) is in one region only. A country in none of them has no region. */
const MEMBERS: Record<Region, readonly string[]> = {
  target_western_europe: ["GB", "IE", "FR", "BE", "NL", "LU", "IM", "JE", "GG", "MC"],
  target_southern_europe: ["ES", "PT", "IT", "GR", "MT", "CY", "AD", "SM", "VA", "GI"],
  target_central_eastern_europe: ["DE", "AT", "CH", "LI", "PL", "CZ", "SK", "HU", "SI", "HR", "BA", "RS", "ME", "MK", "AL", "XK", "BG", "RO", "MD", "UA", "BY", "RU", "TR", "GE", "AM", "AZ"],
  target_nordics: ["DK", "FI", "IS", "NO", "SE", "FO", "AX"],
  target_baltics: ["EE", "LV", "LT"],
  target_north_america: ["US", "CA", "MX", "PR"],
  target_central_america: ["BZ", "CR", "SV", "GT", "HN", "NI", "PA", "AG", "BS", "BB", "CU", "DM", "DO", "GD", "HT", "JM", "KN", "LC", "VC", "TT",
    "AI", "AW", "BQ", "BL", "CW", "GP", "KY", "MF", "MQ", "MS", "SX", "TC", "VG", "VI"],
  target_middle_east: ["SA", "AE", "QA", "KW", "BH", "OM", "IL", "JO", "LB", "IQ", "IR", "SY", "PS", "YE"],
  target_asia: ["JP", "KR", "KP", "CN", "HK", "MO", "TW", "MN", "TH", "VN", "MY", "SG", "ID", "PH", "KH", "LA", "MM", "BN", "TL", "IN", "PK", "BD", "LK", "NP", "BT", "MV", "AF",
    "KZ", "UZ", "TM", "KG", "TJ"],
  target_australia_new_zealand: ["AU", "NZ"],
};
const BY_COUNTRY = new Map<string, Region>(Object.entries(MEMBERS).flatMap(([region, codes]) => codes.map(code => [code, region as Region] as const)));
/** The region a country is in by the table above, or null (a country in no region, or no country). The admin mapping (issue #201) starts from it. */
export const regionOf = (country: string | null | undefined): Region | null => BY_COUNTRY.get((country ?? "").trim().toUpperCase()) ?? null;

/* ---------- Older names ---------- */

/** The Portal Pack's eight (issue #243), the only keys `player_goals`, `country_regions` and `results` hold from before issue #790, and the regions each reads as. */
export const OLD_REGIONS = [
  { value: "scandinavia", label: "Scandinavia", now: ["target_nordics", "target_baltics"] },
  { value: "central_europe", label: "Central Europe", now: ["target_central_eastern_europe"] },
  { value: "eastern_europe", label: "Eastern Europe", now: ["target_central_eastern_europe"] },
  { value: "western_europe", label: "Western Europe", now: ["target_western_europe", "target_southern_europe"] },
  { value: "uk_ireland", label: "UK and Ireland", now: ["target_western_europe"] },
  { value: "north_america", label: "North America", now: ["target_north_america"] },
  { value: "asia", label: "Asia", now: ["target_asia", "target_middle_east"] },
  { value: "oceania", label: "Oceania", now: ["target_australia_new_zealand"] },
] as const satisfies readonly { value: string; label: string; now: readonly Region[] }[];
export type OldRegion = typeof OLD_REGIONS[number]["value"];
/** A region key as a row or an open form may hold it. */
export type StoredRegion = Region | OldRegion;
export const isOldRegion = (value: unknown): value is OldRegion => OLD_REGIONS.some(region => region.value === value);

/** The Addendum A names (issue #198) that are not also a key of the eight. Migration 0059 rewrote the stored ones; GHL can still hold them. */
const ADDENDUM_REGIONS: readonly { value: string; label: string; now: readonly Region[] }[] = [
  { value: "europe", label: "Europe", now: ["target_western_europe", "target_southern_europe", "target_central_eastern_europe"] },
  { value: "nordic_baltic", label: "Scandinavia and the Baltics", now: ["target_nordics", "target_baltics"] },
  { value: "anywhere", label: "Open to anywhere", now: REGIONS.map(region => region.value) },
];

/** Stored or sent region keys as today's regions: an older key becomes its regions, a repeat or an unknown key is dropped, the order is kept. */
export const readRegions = (keys: readonly string[]): Region[] =>
  [...new Set(keys.flatMap(key => (isRegion(key) ? [key] : [...OLD_REGIONS, ...ADDENDUM_REGIONS].find(old => old.value === key)?.now ?? [])))];

/**
 * The region names a GHL value may hold, as options whose keys `readRegions` reads. GHL's own list is older than issue #790, so a name in both lists ("Western Europe", "Asia",
 * "North America") means the old, wider region.
 */
export const GHL_REGION_NAMES: readonly { value: string; label: string }[] = [
  ...OLD_REGIONS, ...ADDENDUM_REGIONS, { value: "oceania", label: "Australia and NZ" }, ...REGIONS.filter(region => !OLD_REGIONS.some(old => old.label === region.label)),
];

/* ---------- The country mapping with the admin's changes ---------- */

/** A country to region mapping: one region or none per country. */
export type RegionMapping = (country: string) => Region | null;
/**
 * Issue #201: the one mapping the countdown, the results pick and the opportunities (#202) use. An admin override (edited on Window Dates) wins, including an override to no
 * region (null); else the table above (`regionOf`).
 */
export function regionMapping(overrides: ReadonlyMap<string, Region | null>): RegionMapping {
  return country => { const code = country.trim().toUpperCase(); return overrides.has(code) ? overrides.get(code)! : regionOf(code); };
}
/** Issue #790 moves these out of the old Eastern Europe, so an old override that only repeated that default is no reason to keep them there. */
const LEFT_EASTERN_EUROPE = ["GR", "CY", "IL"];
/** A stored region key next to its country, as today's regions: the country's own region alone when the old region covers the country, else every region the key reads as. */
export function readCountryRegions(country: string, stored: string): Region[] {
  const now = readRegions([stored]), own = regionOf(country);
  return own && isOldRegion(stored) && (now.includes(own) || (stored === "eastern_europe" && LEFT_EASTERN_EUROPE.includes(country))) ? [own] : now;
}
/** An override of `country_regions` (the old keys) as one of today's regions: the country's own when the old region covers it, else the first the old region reads as. */
export const readOverride = (country: string, stored: string | null): Region | null => (stored === null ? null : readCountryRegions(country, stored)[0] ?? null);

/* ---------- Text ---------- */

/** "A", "A and B", "A, B and C". */
export const naturalList = (items: readonly string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);
const labelOf = (key: Region) => REGIONS.find(region => region.value === key)!.label;
/** The name of a region key; an old key gives the names of the regions it reads as ("Nordics and Baltics"). "" for no region or an unknown key. */
export const regionLabel = (key: string | null | undefined): string => (key ? naturalList(readRegions([key]).map(labelOf)) : "");
/** Issue #790: every ticked region by name, in list order, for the letter: "Western Europe, Nordics and Asia". Never shortened. "" with none. */
export const allRegionsText = (regions: readonly string[]): string => { const ticked = readRegions(regions); return naturalList(REGIONS.filter(region => ticked.includes(region.value)).map(region => region.label)); };
/**
 * Issue #234: the unpaid Home's market line. The region labels in the given order (unknown keys and repeats dropped), at most `max` named, then "and N more":
 * "Nordics", "Nordics and Asia", "Nordics, Asia and Baltics", "Nordics, Asia, Baltics and 2 more". No known region: null.
 */
export function regionListText(regions: readonly string[], max = 3): string | null {
  const labels = readRegions(regions).map(labelOf), rest = labels.length - max;
  if (!labels.length) return null;
  return rest > 0 ? `${labels.slice(0, max).join(", ")} and ${rest} more` : naturalList(labels);
}
