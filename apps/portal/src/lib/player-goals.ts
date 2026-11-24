import { OPEN_TO_ANYWHERE, TARGET_REGIONS } from "./regions";
import { MAX_STRUGGLES, OTHER, STRUGGLES } from "./struggles";

/**
 * Issue #198 (Addendum A1): the player's goal in two parts (the move, then what it is for), the target regions and the struggles. Pure: the options, the checks the closer form
 * and the server share, the GHL prefill and the staff view. The values are saved in `player_goals` (migration 0055), never in the answers or the profile, and only staff read them,
 * except the target regions: the player's own unpaid Home reads `regions_json` alone (issue #201, `savedRegions`) to pick the countdown and results. It shows a country name and a
 * date, never a region label; struggles never reach player output.
 */

export { OTHER };
export const GOAL_MOVES = [
  { value: "first_senior", label: "Play senior men's football for the first time" },
  { value: "first_abroad", label: "Move abroad for the first time" },
  { value: "step_up", label: "Step up a level" },
  { value: "back_up", label: "Get back to a higher level" },
  { value: "first_paid", label: "Sign my first paid contract" },
  { value: OTHER, label: "Other, in their words" },
] as const;
export const GOAL_PURPOSES = [
  { value: "regular_minutes", label: "Get regular men's minutes" },
  { value: "stats_cv", label: "Build the stats and CV for my next move" },
  { value: "earn_living", label: "Earn a living from football" },
  { value: "get_seen", label: "Get seen by clubs at a higher level" },
  { value: "stable_setup", label: "A stable setup (salary, housing) so I can focus on football" },
  { value: "rebuild_form", label: "Rebuild my form and confidence" },
  { value: OTHER, label: "Other, in their words" },
] as const;
export { TARGET_REGIONS, STRUGGLES, MAX_STRUGGLES, OPEN_TO_ANYWHERE };
export const MAX_PURPOSES = 2;
/** The limit of each "Other, in their words" line. */
export const OTHER_MAX = 200;

type Option = { readonly value: string; readonly label: string };
const labelOf = (options: readonly Option[], value: string) => options.find(option => option.value === value)?.label ?? "";

/* ---------- The form values (strings, like the rest of the setup) ---------- */

/** What the closer form sends. The lists are option keys joined by commas (keys have no commas). */
export type GoalAnswers = {
  goalMove: string; goalMoveOther: string; goalPurposes: string; goalPurposeOther: string; targetRegions: string; struggles: string; struggleOther: string;
};
export const emptyGoalAnswers = (): GoalAnswers => ({ goalMove: "", goalMoveOther: "", goalPurposes: "", goalPurposeOther: "", targetRegions: "", struggles: "", struggleOther: "" });
/** A comma-joined key list as an array (trimmed, empties dropped), and back. */
export const keyList = (value: string) => value.split(",").map(item => item.trim()).filter(Boolean);
export const joinKeys = (values: readonly string[]) => values.join(",");
/**
 * Ticking a target region. "Open to anywhere" clears the others; a region can only be ticked while "Open to anywhere" is not (the form disables them then).
 */
export function toggleRegion(current: string, value: string, checked: boolean): string {
  const list = keyList(current);
  if (value === OPEN_TO_ANYWHERE.value) return checked ? OPEN_TO_ANYWHERE.value : "";
  if (list.includes(OPEN_TO_ANYWHERE.value)) return current;
  return joinKeys(checked ? [...new Set([...list, value])] : list.filter(item => item !== value));
}

/** The checked values as the server stores them. An "other" text is set only when "other" is picked. */
export type PlayerGoals = {
  move: string; moveOther: string | null; purposes: string[]; purposeOther: string | null; regions: string[]; struggles: string[]; struggleOther: string | null;
};

/* ---------- Validation (the form and the server) ---------- */

function picks(raw: string, options: readonly Option[], max: number, errors: Record<string, string>, key: string, empty?: string): string[] {
  const list = keyList(raw);
  if (list.some(item => !options.some(option => option.value === item))) errors[key] = "Choose from the list.";
  else if (new Set(list).size !== list.length) errors[key] = "Choose each option once.";
  else if (!list.length && empty) errors[key] = empty;
  else if (list.length > max) errors[key] = `Choose up to ${max}.`;
  return list;
}
function otherText(picked: boolean, raw: string, errors: Record<string, string>, key: string, ask: string): string | null {
  if (!picked) return null;
  const text = raw.trim().replace(/\s+/g, " ");
  if (!text) errors[key] = ask;
  else if (text.length > OTHER_MAX) errors[key] = `Keep this under ${OTHER_MAX} characters.`;
  return text || null;
}

/**
 * The four fields of Addendum A1: the move (one, required), what it is for (1 or 2, required), the target regions (1 or more, required; "Open to anywhere" only alone) and the
 * struggles (0 to 2). Each "Other" needs its own text (1 to 200 characters). Unknown keys and repeats are refused. Errors are keyed by field.
 */
export function validateGoals(sent: Partial<GoalAnswers>): { goals?: PlayerGoals; errors: Record<string, string> } {
  const errors: Record<string, string> = {}, s: GoalAnswers = { ...emptyGoalAnswers(), ...sent };
  const move = s.goalMove.trim();
  if (!GOAL_MOVES.some(option => option.value === move)) errors.goalMove = "Choose the move the player wants to make.";
  const moveOther = otherText(move === OTHER, s.goalMoveOther, errors, "goalMoveOther", "Enter the move in the player's words.");
  const purposes = picks(s.goalPurposes, GOAL_PURPOSES, MAX_PURPOSES, errors, "goalPurposes", "Choose what the move is for (1 or 2).");
  const purposeOther = otherText(purposes.includes(OTHER), s.goalPurposeOther, errors, "goalPurposeOther", "Enter what it is for in the player's words.");
  const regions = picks(s.targetRegions, TARGET_REGIONS, TARGET_REGIONS.length, errors, "targetRegions", "Choose at least one target region, or Open to anywhere.");
  if (!errors.targetRegions && regions.includes(OPEN_TO_ANYWHERE.value) && regions.length > 1) errors.targetRegions = "Open to anywhere goes alone. Untick it to choose regions.";
  const struggles = picks(s.struggles, STRUGGLES, MAX_STRUGGLES, errors, "struggles");
  const struggleOther = otherText(struggles.includes(OTHER), s.struggleOther, errors, "struggleOther", "Enter the struggle in the player's words.");
  if (Object.keys(errors).length) return { errors };
  return { errors, goals: { move, moveOther, purposes, purposeOther, regions, struggles, struggleOther } };
}

/** The move as one line: the player's words for "Other", else the option. Until the letter sentence (#200) it is the letter's goal line (`letter_goal`). */
export const moveText = (goals: Pick<PlayerGoals, "move" | "moveOther">) => (goals.move === OTHER ? goals.moveOther ?? "" : labelOf(GOAL_MOVES, goals.move));

/* ---------- Stored row ---------- */

export type PlayerGoalsRow = {
  move_key: string; move_other: string | null; purposes_json: string; purpose_other: string | null; regions_json: string; struggles_json: string; struggle_other: string | null;
};
const keysOf = (json: string, options: readonly Option[]) => {
  try { const value = JSON.parse(json) as unknown; return Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === "string" && options.some(option => option.value === item)))] : []; }
  catch { return []; }
};
/**
 * The stored row read back, every key checked against the options (an unknown key is dropped; an unreadable list is empty). Struggles are checked against every key of
 * `lib/struggles.ts`, not only the active Line library rows (#199): a struggle whose row is now inactive stays on the saved record.
 */
export function goalsOfRow(row: PlayerGoalsRow): PlayerGoals {
  const purposes = keysOf(row.purposes_json, GOAL_PURPOSES), struggles = keysOf(row.struggles_json, STRUGGLES);
  return {
    move: GOAL_MOVES.some(option => option.value === row.move_key) ? row.move_key : "", moveOther: row.move_key === OTHER ? row.move_other : null,
    purposes, purposeOther: purposes.includes(OTHER) ? row.purpose_other : null, regions: keysOf(row.regions_json, TARGET_REGIONS), struggles, struggleOther: struggles.includes(OTHER) ? row.struggle_other : null,
  };
}

/** What admins and the closer who onboarded the player see on /approvals/[id]: labels, with each "Other" as the player's words. Staff only. */
export type GoalsView = { move: string; purposes: string[]; regions: string[]; struggles: string[] };
export function goalsView(goals: PlayerGoals): GoalsView {
  const named = (options: readonly Option[], keys: readonly string[], other: string | null) => keys.map(key => (key === OTHER ? `Other: ${other ?? ""}` : labelOf(options, key)));
  return {
    move: goals.move === OTHER ? `Other: ${goals.moveOther ?? ""}` : labelOf(GOAL_MOVES, goals.move),
    purposes: named(GOAL_PURPOSES, goals.purposes, goals.purposeOther), regions: named(TARGET_REGIONS, goals.regions, null), struggles: named(STRUGGLES, goals.struggles, goals.struggleOther),
  };
}

/* ---------- GHL prefill (read only; no GHL writes) ---------- */

/**
 * The GHL contact fields each value prefills from, matched by field name (best first). REYNOLD (16.1) names the final fields: change the names here. The old goal fields only
 * fill the move as "Other" with their words, when the lead has no "Goal Move".
 */
export const GOAL_GHL_FIELDS = {
  goalMove: ["Goal Move", "Player Goal Move", "Goal Part 1", "Goal (the move)"],
  goalPurpose: ["Goal Purpose", "Player Goal Purpose", "Goal Part 2", "Goal (what it's for)"],
  targetRegions: ["Target Regions", "Player Target Regions", "Target Region"],
  struggles: ["Struggles", "Player Struggles", "Struggle"],
  legacyGoal: ["Goal", "Player Goal", "Application Motivation", "Main Goal"],
} as const;

const normalized = (text: string) => text.replace(/\s+/g, " ").trim();
const letter = (char: string | undefined) => !!char && /[a-z0-9]/i.test(char);
/**
 * The options a GHL value names, in the order it names them, and what is left over. A value matches an option by its label (case and spaces ignored, whole words) or by its key.
 * Several options can sit in one text ("Step up a level; Earn a living from football"); an array value is read item by item.
 */
export function matchOptions(value: unknown, options: readonly Option[]): { keys: string[]; rest: string } {
  const pieces = (Array.isArray(value) ? value.map(String) : [String(value ?? "")]).flatMap(item => item.split(/[;\n|]+/)).map(normalized).filter(Boolean);
  const found: { key: string; at: number }[] = [], rest: string[] = [];
  let offset = 0;
  for (const piece of pieces) {
    const lower = piece.toLowerCase(), whole = options.find(option => option.value !== OTHER && (option.value === lower || option.label.toLowerCase() === lower));
    if (whole) { found.push({ key: whole.value, at: offset }); offset += piece.length + 1; continue; }
    const mask = [...piece].map(() => false);
    // Longest label first, so a short label never takes part of a longer one.
    for (const option of [...options].filter(item => item.value !== OTHER).sort((a, b) => b.label.length - a.label.length)) {
      const label = option.label.toLowerCase();
      for (let at = lower.indexOf(label); at >= 0; at = lower.indexOf(label, at + 1)) {
        if (letter(lower[at - 1]) || letter(lower[at + label.length]) || mask.slice(at, at + label.length).some(Boolean)) continue;
        for (let index = at; index < at + label.length; index++) mask[index] = true;
        found.push({ key: option.value, at: offset + at });
        break;
      }
    }
    const left = [...piece].map((char, index) => (mask[index] ? " " : char)).join("").replace(/(^|[\s,/]+)and([\s,/]+|$)/gi, " ").replace(/[\s,/]+/g, " ").trim();
    if (/[a-z0-9]/i.test(left)) rest.push(left);
    offset += piece.length + 1;
  }
  const keys = [...new Set(found.sort((a, b) => a.at - b.at).map(item => item.key))];
  return { keys, rest: rest.join("; ").slice(0, OTHER_MAX) };
}

/** Issue #201: the saved target regions only (unknown keys dropped, like `goalsOfRow`). The unpaid Home reads this column alone, never the struggles. */
export const savedRegions = (json: string | null | undefined): string[] => json ? keysOf(json, TARGET_REGIONS) : [];

/**
 * What the four GHL fields prefill (form strings). Missing or empty fields stay empty; a value that names no option goes to "Other" (regions: dropped).
 * Issue #199: `activeStruggles` is the keys of the active Line library rows; a struggle whose row is inactive is matched (so its label does not go to "Other") but not filled.
 */
export type GoalPrefill = GoalAnswers;
export function goalPrefill(values: { goalMove: unknown; goalPurpose: unknown; targetRegions: unknown; struggles: unknown; legacyGoal: unknown }, activeStruggles?: readonly string[]): GoalPrefill {
  const out = emptyGoalAnswers();
  const move = matchOptions(values.goalMove, GOAL_MOVES), legacy = normalized(Array.isArray(values.legacyGoal) ? values.legacyGoal.map(String).join(", ") : String(values.legacyGoal ?? "")).slice(0, OTHER_MAX);
  if (move.keys.length) out.goalMove = move.keys[0];
  else if (move.rest) { out.goalMove = OTHER; out.goalMoveOther = move.rest; }
  else if (legacy) { out.goalMove = OTHER; out.goalMoveOther = legacy; }
  const many = (value: unknown, options: readonly Option[], max: number, allowed?: readonly string[]) => {
    const { keys, rest } = matchOptions(value, options), list = keys.filter(key => !allowed || allowed.includes(key)).slice(0, max);
    if (rest && list.length < max) list.push(OTHER);
    return { list: joinKeys(list), other: list.includes(OTHER) ? rest : "" };
  };
  const purposes = many(values.goalPurpose, GOAL_PURPOSES, MAX_PURPOSES), struggles = many(values.struggles, STRUGGLES, MAX_STRUGGLES, activeStruggles);
  out.goalPurposes = purposes.list; out.goalPurposeOther = purposes.other;
  out.struggles = struggles.list; out.struggleOther = struggles.other;
  const regions = matchOptions(values.targetRegions, [...TARGET_REGIONS]).keys;
  out.targetRegions = regions.includes(OPEN_TO_ANYWHERE.value) ? OPEN_TO_ANYWHERE.value : joinKeys(regions);
  return out;
}
