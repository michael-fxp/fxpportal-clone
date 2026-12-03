import { OTHER } from "./struggles";
import { bySortOrder, letterLines } from "./line-library";
import type { StruggleLine } from "./line-library";
import type { PlayerGoals } from "./player-goals";

/**
 * Issue #200 (Addendum A3, A5): the letter opening, the goal sentence and the struggle paragraph. Pure and shared by the closer form's live preview, the server on save and the
 * tests; it never reads the database. The text the closer saves (`player_goals.letter_opening`) is what the letter prints, so a later Line library edit never changes it.
 *
 * - Goal: "You want to [move], so you can [purpose 1] and [purpose 2]." (one purpose: "…so you can [purpose 1].")
 * - Three struggles (issue #243): "[Problem 1], [problem 2], and [problem 3]. All are fixable, and they're where we start."
 * - Two struggles: "[Problem 1], and [problem 2]. Both are fixable, and they're where we start."
 * - One struggle: "[Problem]. It's fixable, and it's where we start." No struggles: the goal sentence only.
 * Issue #243: the paragraph uses the same struggles as the letter's rows (at most 3, the first in library sort order, `letterLines`), plus an old plan's "Other".
 * Problems print in the order the struggles were ticked (A5). Struggle labels never print.
 * Issue #361 (R2 §3): the fixes print only in the section 2 table, never in this opening (they used to repeat it word for word). An opening saved before this keeps its text.
 */

/** The letter phrase of each move: "You want to [phrase]". Second person, lower case. */
export const MOVE_PHRASES: Record<string, string> = {
  first_senior: "play senior men's football for the first time",
  first_abroad: "move abroad for the first time",
  step_up: "step up a level",
  back_up: "get back to a higher level",
  first_paid: "sign your first paid contract",
};
/** The letter phrase of each purpose: "so you can [phrase]". The option label alone does not fit the sentence ("so you can a stable setup … so I can …"). */
export const PURPOSE_PHRASES: Record<string, string> = {
  regular_minutes: "get regular men's minutes",
  stats_cv: "build the stats and CV for your next move",
  earn_living: "earn a living from football",
  get_seen: "get seen by clubs at a higher level",
  stable_setup: "have a stable setup (salary, housing) that lets you focus on football",
  rebuild_form: "rebuild your form and confidence",
};
/** The longest opening the letter takes (the Worker's `opening` limit). */
export const OPENING_MAX = 1200;
export const FIX_GROUP_DEFAULT = 2;

/** The closer's lines for "Other, in their words" (struggle): a problem line, a fix line and the fix group. */
export type OtherLines = { problemLine: string; fixLine: string; fixGroup: number };

const tidy = (text: string | null | undefined) => (text ?? "").trim().replace(/\s+/g, " ");
/** A phrase that goes mid-sentence: spaces joined, no final full stop, the first letter lower case (kept for "I" and a word in capitals such as "MLS"). */
export function midSentence(text: string | null | undefined): string {
  const clean = tidy(text).replace(/[.!\s]+$/, "");
  const first = clean.split(" ")[0] ?? "";
  if (!clean || first === "I" || first.startsWith("I'") || (first.length > 1 && first === first.toUpperCase() && /[A-Z]/.test(first))) return clean;
  return clean.charAt(0).toLowerCase() + clean.slice(1);
}
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The goal sentence, or "" while the move or the purposes are missing. */
export function goalSentence(goals: Pick<PlayerGoals, "move" | "moveOther" | "purposes" | "purposeOther">): string {
  const move = goals.move === OTHER ? midSentence(goals.moveOther) : MOVE_PHRASES[goals.move] ?? "";
  const purposes = goals.purposes.map(key => (key === OTHER ? midSentence(goals.purposeOther) : PURPOSE_PHRASES[key] ?? "")).filter(Boolean);
  if (!move || !purposes.length) return "";
  return `You want to ${move}, so you can ${purposes.join(" and ")}.`;
}

type Entry = { problem: string };
/** The struggle paragraph, or "" with no struggles (a struggle with no line, such as "Other" before its lines are written, is left out; "Other" needs both of its lines, as the table row does). */
export function struggleParagraph(struggles: readonly string[], lines: readonly StruggleLine[], other?: OtherLines | null): string {
  const sorted = bySortOrder(lines), rows = new Set(letterLines(lines, struggles).map(line => line.key));
  const entries = struggles.filter(key => key === OTHER || rows.has(key)).flatMap((key): Entry[] => {
    if (key === OTHER) {
      const problem = midSentence(other?.problemLine), fix = midSentence(other?.fixLine);
      return problem && fix ? [{ problem }] : [];
    }
    const line = sorted.find(item => item.key === key);
    return line ? [{ problem: midSentence(line.problemLine) }] : [];
  }).slice(0, 3);
  if (!entries.length) return "";
  if (entries.length === 1) return `${capital(entries[0].problem)}. It's fixable, and it's where we start.`;
  if (entries.length === 2) return `${capital(entries[0].problem)}, and ${entries[1].problem}. Both are fixable, and they're where we start.`;
  return `${capital(entries[0].problem)}, ${entries[1].problem}, and ${entries[2].problem}. All are fixable, and they're where we start.`;
}

/** The whole opening: the goal sentence, then the struggle paragraph when there is one. */
export function letterOpening(goals: Pick<PlayerGoals, "move" | "moveOther" | "purposes" | "purposeOther" | "struggles">, lines: readonly StruggleLine[], other?: OtherLines | null): string {
  return [goalSentence(goals), struggleParagraph(goals.struggles, lines, other)].filter(Boolean).join(" ");
}
/** The closer's text as saved: one paragraph (spaces and line breaks joined). */
export const openingText = (text: string | null | undefined) => tidy(text);
