import { TARGET_REGIONS, mapLegacyRegions, regionOf } from "./regions";
import type { Region, RegionMapping } from "./regions";
import { normalizePassports } from "./field-lists";
import { KNOWN_STRUGGLES, LEGACY_STRUGGLES, LETTER_STRUGGLES, OTHER, STRUGGLES, mapLegacyStruggles } from "./struggles";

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
export { TARGET_REGIONS, STRUGGLES, KNOWN_STRUGGLES, LETTER_STRUGGLES };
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
/** Ticking a tick box (a target region or a struggle): the list in tick order, each key once. */
export function toggleKey(current: string, value: string, checked: boolean): string {
  const list = keyList(current);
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
 * The four fields of Addendum A1: the move (one, required), what it is for (1 or 2, required), the target regions (1 or more of the pack's 8, required) and the
 * struggles (0 or more of the pack's 7, issue #243). Each "Other" needs its own text (1 to 200 characters). Unknown keys and repeats are refused. Errors are keyed by field.
 */
export function validateGoals(sent: Partial<GoalAnswers>): { goals?: PlayerGoals; errors: Record<string, string> } {
  const errors: Record<string, string> = {}, s: GoalAnswers = { ...emptyGoalAnswers(), ...sent };
  const move = s.goalMove.trim();
  if (!GOAL_MOVES.some(option => option.value === move)) errors.goalMove = "Choose the move the player wants to make.";
  const moveOther = otherText(move === OTHER, s.goalMoveOther, errors, "goalMoveOther", "Enter the move in the player's words.");
  const purposes = picks(s.goalPurposes, GOAL_PURPOSES, MAX_PURPOSES, errors, "goalPurposes", "Choose what the move is for (1 or 2).");
  const purposeOther = otherText(purposes.includes(OTHER), s.goalPurposeOther, errors, "goalPurposeOther", "Enter what it is for in the player's words.");
  const regions = picks(s.targetRegions, TARGET_REGIONS, TARGET_REGIONS.length, errors, "targetRegions", "Choose at least one target region.");
  // Issue #243: no limit on ticks (the letter takes the first 3 in library order). "Other" is accepted only so a reopened old plan that has it can be saved again.
  const struggles = picks(s.struggles, KNOWN_STRUGGLES, KNOWN_STRUGGLES.length, errors, "struggles");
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
const stringsOf = (json: string): string[] => {
  try { const value = JSON.parse(json) as unknown; return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []; }
  catch { return []; }
};
const keysOf = (json: string, options: readonly Option[]) => [...new Set(stringsOf(json).filter(item => options.some(option => option.value === item)))];
/**
 * The stored row read back, every key checked against the options (an unknown key is dropped; an unreadable list is empty). Struggles are checked against every key of
 * `lib/struggles.ts`, not only the active Line library rows (#199): a struggle whose row is now inactive stays on the saved record. Issue #243: an Addendum A key still
 * stored (a row written by the old code during the release) reads as its pack key, the same mapping as migration 0059.
 */
export function goalsOfRow(row: PlayerGoalsRow): PlayerGoals {
  const purposes = keysOf(row.purposes_json, GOAL_PURPOSES), struggles = mapLegacyStruggles(stringsOf(row.struggles_json));
  return {
    move: GOAL_MOVES.some(option => option.value === row.move_key) ? row.move_key : "", moveOther: row.move_key === OTHER ? row.move_other : null,
    purposes, purposeOther: purposes.includes(OTHER) ? row.purpose_other : null, regions: savedRegions(row.regions_json), struggles, struggleOther: struggles.includes(OTHER) ? row.struggle_other : null,
  };
}

/** What admins and the closer who onboarded the player see on /approvals/[id]: labels, with each "Other" as the player's words. Staff only. */
export type GoalsView = { move: string; purposes: string[]; regions: string[]; struggles: string[] };
export function goalsView(goals: PlayerGoals): GoalsView {
  const named = (options: readonly Option[], keys: readonly string[], other: string | null) => keys.map(key => (key === OTHER ? `Other: ${other ?? ""}` : labelOf(options, key)));
  return {
    move: goals.move === OTHER ? `Other: ${goals.moveOther ?? ""}` : labelOf(GOAL_MOVES, goals.move),
    purposes: named(GOAL_PURPOSES, goals.purposes, goals.purposeOther), regions: named(TARGET_REGIONS, goals.regions, null), struggles: named(KNOWN_STRUGGLES, goals.struggles, goals.struggleOther),
  };
}

/* ---------- GHL prefill (read only; no GHL writes) ---------- */

/*
 * Issue #455: the GHL names the goals prefill from live in `prefill-sources.ts` (Application Motivation, Next Move Purpose, Countries Preferred and Country Preferences).
 * Goal Move, Goal Purpose, Target Regions and Struggles are not fields of the location (`REMOVED_READS`), so the lead prefill no longer passes them; `goalPrefill` still takes
 * them, so a later source can feed them.
 */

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

/** Issue #243: the Addendum A region labels, so an old GHL value still prefills (mapped by `mapLegacyRegions`). */
const LEGACY_REGION_LABELS: readonly Option[] = [
  { value: "europe", label: "Europe" }, { value: "nordic_baltic", label: "Scandinavia and the Baltics" }, { value: "oceania", label: "Australia and NZ" },
  { value: "anywhere", label: "Open to anywhere" },
];
/** Issue #201: the saved target regions only (unknown keys dropped, like `goalsOfRow`). The unpaid Home reads this column alone, never the struggles. */
export const savedRegions = (json: string | null | undefined): string[] => json ? mapLegacyRegions(stringsOf(json)) : [];
/** Issue #224: the saved struggles only (pack keys, like `goalsOfRow`), for the letter snapshot's section 2. */
export const savedStruggles = (json: string | null | undefined): string[] => json ? mapLegacyStruggles(stringsOf(json)) : [];

/**
 * What the four GHL fields prefill (form strings). Missing or empty fields stay empty; a value that names no option goes to "Other" (regions and struggles: dropped).
 * Issue #199: `activeStruggles` is the keys of the active Line library rows; a struggle whose row is inactive is matched but not filled.
 * Issue #243: struggles and regions also match their Addendum A labels, mapped to the pack keys (`mapLegacyStruggles`, `mapLegacyRegions`).
 */
export type GoalPrefill = GoalAnswers;
/**
 * Issue #334: the target regions "Countries Preferred" names: region names (the pack's and Addendum A's), and countries through the admin's country to region mapping (`mapping`,
 * the D1 `country_regions` overrides, else `regionOf`). A country outside the 8 regions is dropped. In the order named, each region once.
 */
export function preferredRegions(value: unknown, mapping: RegionMapping = regionOf): Region[] {
  const named = mapLegacyRegions(matchOptions(value, [...TARGET_REGIONS, ...LEGACY_REGION_LABELS]).keys);
  const countries = normalizePassports(value).codes.map(code => mapping(code)).filter((region): region is Region => !!region);
  return [...new Set([...named, ...countries])];
}
/**
 * Issue #455: the Next Move Purpose answer as GHL has it (whitespace collapsed, within 200 characters) when it names no "What it's for" option, else nothing. The form shows it
 * as a hint to pick from the list; it is never filled or saved.
 */
export function unmatchedPurpose(value: unknown): string[] {
  const raw = normalized(Array.isArray(value) ? value.map(String).join(", ") : value !== null && typeof value === "object" ? "" : String(value ?? "")).slice(0, OTHER_MAX);
  return raw && !matchOptions(value, GOAL_PURPOSES).keys.length ? [raw] : [];
}
/**
 * Issue #455 PR 2: the Preferred Region answers as target region keys, item by item: a region name (the pack's or Addendum A's, mapped), else a country through the same mapping
 * as Countries Preferred. `unknown` holds the items that name neither, as GHL has them (a hint for the closer; never filled or saved).
 */
export function regionNames(value: unknown, mapping: RegionMapping = regionOf): { regions: Region[]; unknown: string[] } {
  const regions: Region[] = [], unknown: string[] = [];
  for (const item of toItems(value)) {
    const named = mapLegacyRegions(matchOptions(item, [...TARGET_REGIONS, ...LEGACY_REGION_LABELS]).keys);
    const found = named.length ? named : preferredRegions(item, mapping);
    if (found.length) regions.push(...found); else unknown.push(item.slice(0, OTHER_MAX));
  }
  return { regions: [...new Set(regions)], unknown: [...new Set(unknown)] };
}
/** A multiple options value (an array) or a text with commas, semicolons, bars or new lines, as trimmed items. */
const toItems = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : value !== null && typeof value === "object" ? [] : String(value ?? "").split(/[,;|\n]+/))
  .map(normalized).filter(Boolean);
export function goalPrefill(values: { goalMove?: unknown; goalPurpose?: unknown; targetRegions?: unknown; struggles?: unknown; legacyGoal: unknown; nextMovePurpose?: unknown; countriesPreferred?: unknown; preferredRegion?: unknown },
  activeStruggles?: readonly string[], mapping?: RegionMapping): GoalPrefill {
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
  const purposes = many(values.goalPurpose, GOAL_PURPOSES, MAX_PURPOSES);
  out.goalPurposes = purposes.list; out.goalPurposeOther = purposes.other;
  // Issue #334 (decision 9): "Next Move Purpose" fills only when "Goal Purpose" names none, and only with list options. An answer off the list stays blank (never "Other").
  if (!out.goalPurposes) out.goalPurposes = joinKeys(matchOptions(values.nextMovePurpose, GOAL_PURPOSES).keys.slice(0, MAX_PURPOSES));
  const struggles = mapLegacyStruggles(matchOptions(values.struggles, [...STRUGGLES, ...LEGACY_STRUGGLES]).keys);
  out.struggles = joinKeys(struggles.filter(key => !activeStruggles || activeStruggles.includes(key)));
  out.targetRegions = joinKeys(mapLegacyRegions(matchOptions(values.targetRegions, [...TARGET_REGIONS, ...LEGACY_REGION_LABELS]).keys));
  // Issue #334: "Countries Preferred" fills the target regions only when "Target Regions" names none. Issue #455 PR 2: Preferred Region's regions come first, then the
  // countries' regions, each once, within the 8 regions.
  if (!out.targetRegions) out.targetRegions = joinKeys([...new Set([...regionNames(values.preferredRegion, mapping).regions, ...preferredRegions(values.countriesPreferred, mapping)])].slice(0, TARGET_REGIONS.length));
  return out;
}
