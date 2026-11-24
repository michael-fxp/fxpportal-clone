/**
 * Issue #198: the struggle options of the closer form (Addendum A1: the nine A4 rows, then "Other, in their words"), with stable keys. Issue #199: the source of truth for the keys
 * and labels only (the stored records and the GHL prefill match them); the closer form offers the active rows of the Line library (`struggle_lines`, migration 0056) in its sort
 * order, and the lines, groups and active live there. Keep the keys. Staff only: a struggle label never reaches the player (pages, player APIs, emails, letter).
 */
export const OTHER = "other";
export const STRUGGLES = [
  { value: "no_cv_video", label: "No CV or video" },
  { value: "no_game_time", label: "No game time" },
  { value: "unsure_leagues", label: "Unsure which leagues" },
  { value: "passport_visa", label: "Passport or visa limits" },
  { value: "without_club", label: "Without a club" },
  { value: "injury_break", label: "Injury or a break" },
  { value: "age", label: "Age" },
  { value: "clubs_no_reply", label: "Clubs don't reply" },
  { value: "let_down", label: "Let down before" },
  { value: OTHER, label: "Other, in their words" },
] as const;
export type Struggle = typeof STRUGGLES[number]["value"];
/** At most this many struggles (Addendum A1: pick up to 2, optional). */
export const MAX_STRUGGLES = 2;
