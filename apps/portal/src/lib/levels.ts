/**
 * The playing level tiers (5.7) and how free text maps to one. No imports, so `lib/players.ts` (the GHL snapshot) and `lib/registration.ts` (the closer form) can both use it.
 * Issue #153 (plan 0115 PR B): the Players table's Level column, filter and sort use these tiers, never free text.
 */
export const LEVEL_TIERS = ["Amateur", "Low semi pro", "Semi pro", "Low pro", "Mid pro", "College or academy"] as const;
export type LevelTier = typeof LEVEL_TIERS[number];
export const tierOk = (value: string): value is LevelTier => (LEVEL_TIERS as readonly string[]).includes(value);
/** The tier a free-text level names (case and spaces ignored), or null: an older plan's free text that is not a tier matches no opportunity (issue #179). */
export function levelTier(value: string | null | undefined): LevelTier | null {
  const text = (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  return LEVEL_TIERS.find(tier => tier.toLowerCase() === text) ?? null;
}

/**
 * Issue #334: the live Application options of "What level are you currently playing?" (GHL `QLlLDsofbMdl5ZRlrfq0`), matched whole before the word rules. "Amateur or youth" is
 * Amateur (the word rule for "youth" read it as College or academy). "Professional" stays Mid pro (decision 8), through the word rules.
 */
const EXACT_TIERS: Readonly<Record<string, LevelTier>> = {
  "amateur or youth": "Amateur", "college or university": "College or academy", "international academy programme": "College or academy", "international academy program": "College or academy",
  "semi pro": "Semi pro",
};
/** The tier a free-text level from GHL or the pre-call form names, when it names one ("Semi-pro" is Semi pro). Empty when it names none. */
export function tierOf(text: string): LevelTier | "" {
  const plain = text.toLowerCase().replace(/[^a-z]+/g, " ").trim();
  if (!plain) return "";
  if (EXACT_TIERS[plain]) return EXACT_TIERS[plain];
  const rules: [RegExp, LevelTier][] = [
    [/\b(college|academy|university|ncaa|youth)\b/, "College or academy"], [/\blow(er)? semi\b/, "Low semi pro"], [/\bsemi\b/, "Semi pro"],
    [/\blow(er)? pro/, "Low pro"], [/\b(mid|middle) pro/, "Mid pro"], [/\bamateur\b/, "Amateur"], [/\bpro(fessional)?\b/, "Mid pro"],
  ];
  return rules.find(([pattern]) => pattern.test(plain))?.[1] ?? "";
}

/** A stored level (a tier from the closer dropdown, or older free text) as a tier, "" when it names none. */
export const asTier = (value: string | null | undefined): LevelTier | "" => levelTier(value) ?? tierOf(value ?? "");

/**
 * Sort rank of a tier (issue #153 decision 2): Amateur 1 up to Mid pro 5 in `LEVEL_TIERS` order; College or academy is 0, outside the pro scale, and sorts after it in
 * both directions; null for no level (blank, last of all).
 */
export function levelRank(tier: string | null | undefined): number | null {
  if (!tier || !tierOk(tier)) return null;
  return tier === "College or academy" ? 0 : LEVEL_TIERS.indexOf(tier) + 1;
}

/**
 * Issue #635 decision 2: THE precedence of a player's tier, wherever the portal reads one (matching, the Players list, Player Detail, both Homes and the level lock). The GHL
 * tier (the Application Playing Level an admin sets, as `mapPlayer` stores it in the contact copy's `level`) comes first; the newest plan's `playing_level` only when GHL has
 * no tier; else null. Free text that is not a tier counts as none on both sides (issue #179). The club card and the acceptance letter keep the plan's level.
 */
export const playerTier = (ghlLevel: string | null | undefined, planLevel: string | null | undefined): LevelTier | null => levelTier(ghlLevel) ?? levelTier(planLevel);
