/**
 * The struggles of the closer form, with stable keys. Issue #243 switched them to the Portal Pack's seven tick boxes (chapter 5 §4), in pack order. This file is the source of
 * truth for the keys and labels only (the stored records and the GHL prefill match them); the closer form offers the active rows of the Line library (`struggle_lines`) in its
 * sort order, and the lines, groups and active live there. Keep the keys. Staff only: a struggle label never reaches the player (pages, player APIs, emails, letter).
 *
 * "Other, in their words" is no longer offered. It stays a known key so a plan saved with it keeps its text and lines, and its letter opening still renders.
 */
export const OTHER = "other";
export const STRUGGLES = [
  { value: "no_mens_minutes", label: "No men's minutes" },
  { value: "weak_video", label: "Weak or no video" },
  { value: "no_network", label: "No network" },
  { value: "passport_limits", label: "Passport limits" },
  { value: "unsure_level", label: "Unsure of level" },
  { value: "bad_experience", label: "Bad past experience" },
  { value: "free_agent", label: "Free agent or released" },
] as const;
export type Struggle = typeof STRUGGLES[number]["value"];
export const OTHER_STRUGGLE = { value: OTHER, label: "Other, in their words" } as const;
/** Every key a saved record may hold: the seven, then "Other" (old plans only). */
export const KNOWN_STRUGGLES: readonly { value: string; label: string }[] = [...STRUGGLES, OTHER_STRUGGLE];
/** The pack: "Show the 3 most relevant rows at most". The letter takes at most this many struggles; the closer may tick more. */
export const LETTER_STRUGGLES = 3;

/**
 * Issue #243: the Addendum A struggles (key and label) and the pack key each became. Injury or a break and Age have no pack row: dropped (null). Migration 0059 maps the saved
 * records with this table; the GHL prefill matches the old labels through it.
 */
export const LEGACY_STRUGGLES: readonly { value: string; label: string; to: Struggle | null }[] = [
  { value: "no_cv_video", label: "No CV or video", to: "weak_video" },
  { value: "no_game_time", label: "No game time", to: "no_mens_minutes" },
  { value: "unsure_leagues", label: "Unsure which leagues", to: "unsure_level" },
  { value: "passport_visa", label: "Passport or visa limits", to: "passport_limits" },
  { value: "without_club", label: "Without a club", to: "free_agent" },
  { value: "injury_break", label: "Injury or a break", to: null },
  { value: "age", label: "Age", to: null },
  { value: "clubs_no_reply", label: "Clubs don't reply", to: "no_network" },
  { value: "let_down", label: "Let down before", to: "bad_experience" },
];
const isKnown = (key: string) => KNOWN_STRUGGLES.some(item => item.value === key);
/** A saved struggle list in the new keys: each old key mapped, a new key and "Other" kept, dropped and unknown keys removed, tick order kept, repeats removed. */
export function mapLegacyStruggles(keys: readonly string[]): string[] {
  return [...new Set(keys.flatMap(key => {
    if (isKnown(key)) return [key];
    const to = LEGACY_STRUGGLES.find(item => item.value === key)?.to;
    return to ? [to] : [];
  }))];
}
