/**
 * The playing level tiers (5.7) and how free text maps to one. No imports, so `lib/players.ts` (the GHL snapshot) and `lib/registration.ts` (the closer form) can both use it.
 * Issue #153 (plan 0115 PR B): the Players table's Level column, filter and sort use these tiers, never free text.
 * Issue #815: the seven tiers every level choice offers, lowest first.
 */
export const LEVEL_TIERS = ["Amateur", "High Amateur", "Entry Semi Pro", "Semi Pro", "High Semi Pro", "Entry Pro", "Mid-Level Pro"] as const;
/** Issue #815 decision 3: no longer offered, but a stored value stays, still shows and counts as Entry Semi Pro for a minimum level. GHL answers can still read as it. */
export const RETIRED_TIER = "College or academy";
/** Every tier a stored level can hold: the offered seven and the retired one. */
export const STORED_TIERS = [...LEVEL_TIERS, RETIRED_TIER] as const;
export type LevelTier = typeof STORED_TIERS[number];
export const tierOk = (value: string): value is LevelTier => (STORED_TIERS as readonly string[]).includes(value);
/** May this level be saved? One of the seven, or the value the record already holds, so a stored College or academy survives an edit of another field. */
export const tierChoiceOk = (value: string, stored?: string | null) => (LEVEL_TIERS as readonly string[]).includes(value) || (value === RETIRED_TIER && stored === RETIRED_TIER);
export type LevelOption = { value: LevelTier; label: string; disabled?: boolean };
/** The options of a level choice: the seven. A record that holds College or academy also shows it, disabled, so its value is not blank and cannot be chosen again. */
export const levelOptions = (stored?: string | null): LevelOption[] =>
  [...LEVEL_TIERS.map(tier => ({ value: tier, label: tier })), ...(stored === RETIRED_TIER ? [{ value: RETIRED_TIER, label: RETIRED_TIER, disabled: true } as const] : [])];
/** Issue #764: the Level filter's "No level" choice (no admin level and no plan level). */
export const NO_LEVEL = "none";
export type LevelFilter = LevelTier | typeof NO_LEVEL | "";
/** Issue #815: the names before the rename, which GHL, an old link, a form left open or a row the old Worker wrote during the deploy can still hold. A Map, so a text such as "constructor" finds nothing. */
const RENAMED_TIERS: ReadonlyMap<string, LevelTier> = new Map([["Low semi pro", "Entry Semi Pro"], ["Semi pro", "Semi Pro"], ["Low pro", "Entry Pro"], ["Mid pro", "Mid-Level Pro"]]);
const TIER_BY_TEXT: ReadonlyMap<string, LevelTier> = new Map([...RENAMED_TIERS, ...STORED_TIERS.map(tier => [tier, tier] as const)].map(([name, tier]) => [name.toLowerCase(), tier]));
/** The tier a free-text level names (case and spaces ignored, an old name read as its new one), or null: an older plan's free text that is not a tier matches no opportunity (issue #179). */
export function levelTier(value: string | null | undefined): LevelTier | null {
  return TIER_BY_TEXT.get((value ?? "").trim().replace(/\s+/g, " ").toLowerCase()) ?? null;
}
/** Issue #815: a stored or sent level by its name today. A text that is no tier stays as it is. */
export const currentLevel = (value: string): string => levelTier(value) ?? value;
/** Issue #815: every name a row with this level can hold, for a check in SQL: the name today and the one before the rename. */
export const storedNames = (level: string): string[] => [level, ...[...RENAMED_TIERS].filter(([, tier]) => tier === level).map(([old]) => old)];

/**
 * Issue #334: the live Application options of "What level are you currently playing?" (GHL `QLlLDsofbMdl5ZRlrfq0`), matched whole before the word rules. "Amateur or youth" is
 * Amateur (the word rule for "youth" read it as College or academy). "Professional" stays the top tier (decision 8), through the word rules.
 */
const EXACT_TIERS: Readonly<Record<string, LevelTier>> = {
  "amateur or youth": "Amateur", "college or university": RETIRED_TIER, "international academy programme": RETIRED_TIER, "international academy program": RETIRED_TIER,
  "semi pro": "Semi Pro",
};
/** The word rules, first match wins. "low" is the old word for "entry" (issue #815), and "level" may follow the first word ("entry level pro", "mid-level pro"). */
const TIER_RULES: readonly [RegExp, LevelTier][] = [
  [/\b(college|academy|university|ncaa|youth)\b/, RETIRED_TIER], [/\b(low|lower|entry)( level)? semi\b/, "Entry Semi Pro"],
  [/\bhigh(er)?( level)? semi\b/, "High Semi Pro"], [/\bsemi\b/, "Semi Pro"],
  [/\b(low|lower|entry)( level)? pro(s|fessionals?)?\b/, "Entry Pro"], [/\b(mid|middle)( level)? pro(s|fessionals?)?\b/, "Mid-Level Pro"],
  [/\bhigh(er)?( level)? amateur\b/, "High Amateur"], [/\bamateur\b/, "Amateur"], [/\bpro(fessional)?\b/, "Mid-Level Pro"],
];
/** The tier a free-text level from GHL or the pre-call form names, when it names one ("Semi-pro" is Semi Pro). Empty when it names none. */
export function tierOf(text: string): LevelTier | "" {
  const plain = text.toLowerCase().replace(/[^a-z]+/g, " ").trim();
  if (!plain) return "";
  return EXACT_TIERS[plain] ?? TIER_RULES.find(([pattern]) => pattern.test(plain))?.[1] ?? "";
}

/** A stored level (a tier from the closer dropdown, or older free text) as a tier, "" when it names none. */
export const asTier = (value: string | null | undefined): LevelTier | "" => levelTier(value) ?? tierOf(value ?? "");

/**
 * Sort rank of a tier (issue #153 decision 2): Amateur 1 up to Mid-Level Pro 7 in `LEVEL_TIERS` order; College or academy is 0, outside the pro scale, and sorts after it in
 * both directions; null for no level (blank, last of all).
 */
export function levelRank(tier: string | null | undefined): number | null {
  if (!tier || !tierOk(tier)) return null;
  return tier === RETIRED_TIER ? 0 : LEVEL_TIERS.indexOf(tier) + 1;
}

/**
 * Issue #635 decision 2: THE precedence of a player's tier, wherever the portal reads one (matching, the Players list, Player Detail, both Homes and the level lock). The GHL
 * tier (the Application Playing Level an admin sets, as `mapPlayer` stores it in the contact copy's `level`) comes first; the newest plan's `playing_level` only when GHL has
 * no tier; else null. Free text that is not a tier counts as none on both sides (issue #179). The club card and the acceptance letter keep the plan's level.
 */
export const playerTier = (ghlLevel: string | null | undefined, planLevel: string | null | undefined): LevelTier | null => levelTier(ghlLevel) ?? levelTier(planLevel);

/**
 * Issue #764: THE "at or above" rule of an opportunity's minimum level, read by the player's list, both Homes, the request, the role alert and staff matching. College or
 * academy counts the same as Entry Semi Pro. Not `levelRank`, which is the Players list's sort order.
 */
const REQUIREMENT_STEP: Readonly<Record<LevelTier, number>> = { Amateur: 1, "High Amateur": 2, "Entry Semi Pro": 3, "College or academy": 3, "Semi Pro": 4, "High Semi Pro": 5, "Entry Pro": 6, "Mid-Level Pro": 7 };
export type LevelBlock = "level_missing" | "below_level";
/** Why a player's level keeps them from a role with this minimum, or null when it does not. A minimum that names no tier lets nobody through. */
export function levelBlock(tier: LevelTier | null, minimum: string): LevelBlock | null {
  if (!tier) return "level_missing";
  const required = levelTier(minimum);
  return required && REQUIREMENT_STEP[tier] >= REQUIREMENT_STEP[required] ? null : "below_level";
}
/** What the player reads, on the card and from the API. Neither line names the player's own level: it is internal. */
export const LEVEL_BLOCK_MESSAGE: Readonly<Record<LevelBlock, string>> = {
  level_missing: "The team is still checking your level. Keep an eye on the opportunities page.",
  below_level: "You are not qualified for this opportunity. Keep an eye on the opportunities page.",
};

/**
 * Issue #844: a player's level as a range, from one tier up to another. Only `levelRange` and `parseLevelRange` make one, so a range past them always goes up: "from" is at or
 * below "to" by `REQUIREMENT_STEP` (decision 3: College or academy is the same step as Entry Semi Pro). From equal to To is a single level and shows as one name (decision 2).
 * The upper end is the player's tier as stored today (decision 7), so the minimum-level rule, the Homes and the locks read it unchanged (decision 4).
 */
export type LevelRange = { readonly from: LevelTier; readonly to: LevelTier };
export function levelRange(from: string | null | undefined, to: string | null | undefined): LevelRange | null {
  const low = levelTier(from), high = levelTier(to);
  return low && high && REQUIREMENT_STEP[low] <= REQUIREMENT_STEP[high] ? { from: low, to: high } : null;
}
/** Why a pick of two ends is no range (decision 3), as the server and the forms say it. */
export const RANGE_ORDER_PROBLEM = "The From level must be at or below the To level.";
/** A level name with case, spaces and hyphens ignored: "Low Semi-Pro" and "low semipro" are one key. */
export const levelNameKey = (text: string): string => text.toLowerCase().replace(/[\s-]+/g, "");
/**
 * The whole names a side of a GHL text range may be: the seven tiers, College or academy, the names before #815, and the file names of decision 16. "Academy" reads as College
 * or academy, as GHL text does today (decision 17).
 */
const RANGE_END_NAMES: ReadonlyMap<string, LevelTier> = new Map([
  ...[...TIER_BY_TEXT].map(([name, tier]) => [levelNameKey(name), tier] as const),
  ["lowsemipro", "Entry Semi Pro"], ["midsemipro", "Semi Pro"], ["highsemipro", "High Semi Pro"], ["lowpro", "Entry Pro"], ["amateur", "Amateur"], ["academy", RETIRED_TIER],
]);
/**
 * Decision 9: a free text "X to Y" where X and Y are each a whole level name (`RANGE_END_NAMES`), X at or below Y, is that range. Any other text is null and reads as today, so a
 * sentence such as "Amateur looking to turn pro" stays one tier (AC 5).
 */
export function parseLevelRange(text: string | null | undefined): LevelRange | null {
  const sides = (text ?? "").split(/\s+to\s+/i).map(side => RANGE_END_NAMES.get(levelNameKey(side)));
  return sides.length === 2 ? levelRange(sides[0], sides[1]) : null;
}
/** "Entry Semi Pro to Semi Pro", or one name for a single level. */
export const rangeLabel = (range: LevelRange): string => (range.from === range.to ? range.to : `${range.from} to ${range.to}`);
/**
 * Decision 8: the range in use. `tier` (`playerTier`: GHL first, then the plan) is always the upper end. A range saved in the portal counts only while its upper end is still that
 * tier; then a range read from GHL text with that upper end; else the single tier. Null with no tier.
 */
export function effectiveRange(tier: LevelTier | null, saved: LevelRange | null, ghlText: LevelRange | null): LevelRange | null {
  if (!tier) return null;
  return [saved, ghlText].find(range => range?.to === tier) ?? { from: tier, to: tier };
}
/** Decision 6: does a Players filter for `tier` find this range? A single level only when it is that tier, as before; a range when the tier is an end or a step between them. */
export const rangeIncludes = (range: LevelRange, tier: LevelTier): boolean =>
  range.from === tier || range.to === tier || (REQUIREMENT_STEP[range.from] < REQUIREMENT_STEP[tier] && REQUIREMENT_STEP[tier] < REQUIREMENT_STEP[range.to]);
/** Decision 6: the sort key, the lower end's `levelRank` then the upper end's. College or academy as the lower end sorts as it does alone. Null for no level. */
export const rangeSortKey = (range: LevelRange | null): readonly [number, number] | null => (range ? [levelRank(range.from) ?? 0, levelRank(range.to) ?? 0] : null);
