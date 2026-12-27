import { z } from "zod";
import { levelField } from "./level-field";
import type { LevelTier } from "./levels";
import { countryName } from "./payment-plan";
import { REGIONS, isOldRegion, isRegion, readCountryRegions, readRegions, regionLabel, regionOf } from "./regions";
import type { Region, StoredRegion } from "./regions";
import { videoEmbedUrl } from "./video-link";

/**
 * The Results list (issue #184): real FXP results, entered by an admin, that an unpaid player sees before paying. Pure: shared by the admin page, the API, the unpaid Home and the tests.
 * A row has no surname, club name, salary or contact data, so none of it can reach a player's screen. Only rows with the player's permission confirmed are ever shown.
 */
/** Strongest first (JAY to confirm the list). */
export const RESULT_OUTCOMES = [{ value: "signed_paid", label: "Signed paid contract" }, { value: "signed", label: "Signed" }, { value: "trial", label: "Trial" }] as const;
export type ResultOutcome = typeof RESULT_OUTCOMES[number]["value"];
/** The most results the unpaid Home shows, and the count a region needs before its own results are used. */
export const RESULT_LIMIT = 3;
/** The label above the results: FXP players' results, never "your results". */
export const RESULTS_LABEL = "Results from FXP players.";

export type Result = {
  id: string; label: string; country: string; levelTier: LevelTier; outcome: ResultOutcome; month: string;
  permissionConfirmed: boolean; permissionConfirmedAt: string | null; permissionConfirmedBy: string | null; archived: boolean;
  /**
   * Issue #362 (migration 0090), each optional, NULL on older rows: a short https video link, the route (the region the player came from and the region of the move) and the
   * level tag (the player's level when they joined FXP). "Players like you" on the unpaid Home matches on them. Issue #790: a route saved before it keeps its older region key,
   * which reads as one or two of today's regions.
   */
  videoUrl?: string | null; routeFrom?: StoredRegion | null; routeTo?: StoredRegion | null; levelTag?: LevelTier | null;
};

const OUTCOME_RANK: Record<ResultOutcome, number> = { signed_paid: 0, signed: 1, trial: 2 };
/** Level tiers, highest first. College or academy sits just below Entry Semi Pro. */
const TIER_RANK: Record<LevelTier, number> = { "Mid-Level Pro": 0, "Entry Pro": 1, "High Semi Pro": 2, "Semi Pro": 3, "Entry Semi Pro": 4, "College or academy": 5, "High Amateur": 6, Amateur: 7 };

/** The strongest order: outcome, then level tier (highest first), then newest month, then id. Deterministic. */
export const compareStrongest = (a: Result, b: Result) =>
  OUTCOME_RANK[a.outcome] - OUTCOME_RANK[b.outcome] || TIER_RANK[a.levelTier] - TIER_RANK[b.levelTier] || b.month.localeCompare(a.month) || a.id.localeCompare(b.id);

/** A row an unpaid player may see: permission confirmed and not archived. Every count and every pick uses this filter first. */
export const isShowable = (row: Result) => row.permissionConfirmed && !row.archived;

/**
 * The rule (issue #184): if 3 or more permitted results are in the player's regions, the 3 strongest of them; otherwise FXP's 3 strongest permitted results overall
 * (also when the player has no region: pass an empty list). Fewer than 3 in total: those that exist. `mapping` is the country to region map.
 */
export function pickResults(rows: readonly Result[], regions: readonly Region[], mapping: (country: string) => Region | null = regionOf): Result[] {
  const shown = rows.filter(isShowable).sort(compareStrongest), wanted = new Set(regions);
  const inRegion = wanted.size ? shown.filter(row => { const region = mapping(row.country); return region !== null && wanted.has(region); }) : [];
  return (inRegion.length >= RESULT_LIMIT ? inRegion : shown).slice(0, RESULT_LIMIT);
}

/* ---------- Issue #362: Players like you ---------- */

/** The fewest and the most results the "Players like you" card shows; under the fewest it is hidden. */
export const LIKE_YOU_MIN = 2;
export const LIKE_YOU_MAX = 3;
/** The player's side of the match: the region they come from (their country's), their target regions and their level tier. Each may be unknown. */
export type LikeYouPlayer = { from: Region | null; to: readonly Region[]; tier: LevelTier | null };
/**
 * Same route: the result's from region is the player's and its to region is one of the player's target regions. An older to region is read with the result's country, the
 * destination of the move (issue #790). Same level: the result's level tag is the player's tier.
 */
export const sameRoute = (row: Result, player: LikeYouPlayer) => player.from !== null && !!row.routeFrom && !!row.routeTo && readRegions([row.routeFrom]).includes(player.from)
  && readCountryRegions(row.country, row.routeTo).some(region => player.to.includes(region));
export const sameLevel = (row: Result, player: LikeYouPlayer) => !!row.levelTag && row.levelTag === player.tier;
/**
 * The rule (issue #362, Jaden's recommended answer): permitted results only; the same route first (both route and level first of all), then the same level; the strongest first in
 * each group (`compareStrongest`); at most 3. Fewer than 2 match: none, so the card is hidden. A result that matches neither is never a "player like you".
 */
export function pickPlayersLikeYou(rows: readonly Result[], player: LikeYouPlayer): Result[] {
  const score = (row: Result) => (sameRoute(row, player) ? 2 : 0) + (sameLevel(row, player) ? 1 : 0);
  const picked = rows.filter(isShowable).filter(row => score(row) > 0).sort((a, b) => score(b) - score(a) || compareStrongest(a, b)).slice(0, LIKE_YOU_MAX);
  return picked.length >= LIKE_YOU_MIN ? picked : [];
}
/** "North America to Nordics", or null without both regions. */
export function routeText(from: string | null | undefined, to: string | null | undefined): string | null {
  const a = regionLabel(from), b = regionLabel(to);
  return a && b ? `${a} to ${b}` : null;
}
/**
 * Issue #790: the region list of a route field on the admin form. A result saved before it keeps its older key until the admin picks another region, so that key stands in for the
 * region it reads as, or, when it reads as two ("Nordics and Baltics"), is a choice of its own.
 */
export function routeRegionOptions(saved: string): { value: string; label: string }[] {
  if (!isOldRegion(saved)) return [...REGIONS];
  const now = readRegions([saved]);
  return now.length > 1 ? [{ value: saved, label: regionLabel(saved) }, ...REGIONS] : REGIONS.map(region => (region.value === now[0] ? { value: saved, label: region.label } : region));
}
/** What a player sees: label, country, level, outcome and month; issue #362 adds the route and the video (its embed address, or null). Nothing else leaves the server. */
export type ResultCard = { id: string; label: string; country: string; level: string; outcome: string; month: string; route?: string | null; videoUrl?: string | null };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const resultMonth = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
export const outcomeLabel = (outcome: string) => RESULT_OUTCOMES.find(item => item.value === outcome)?.label ?? outcome;
export const resultCard = (row: Result): ResultCard => ({
  id: row.id, label: row.label, country: countryName(row.country), level: row.levelTier, outcome: outcomeLabel(row.outcome), month: resultMonth(row.month),
  ...(row.videoUrl !== undefined || row.routeFrom !== undefined ? { route: routeText(row.routeFrom, row.routeTo), videoUrl: videoEmbedUrl(row.videoUrl) } : {}),
});

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Issue #362: the longest video link. */
export const VIDEO_URL_MAX = 500;
const optionalRegion = (what: string) => z.string().nullish().transform((value, context) => {
  if (!value) return null;
  if (!isRegion(value) && !isOldRegion(value)) { context.addIssue({ code: "custom", message: `Choose the ${what} region.` }); return z.NEVER; }
  return value;
});
/** The admin form's body (create and edit). Archive is its own PATCH `{ archived }`. Issue #362: the video link, the route and the level tag are optional (blank: none). Issue #815: `stored` holds the levels of the result being edited (`levelField`). */
export const resultSchemaFor = (stored?: { level_tier: string; level_tag: string | null } | null) => z.strictObject({
  label: z.string().trim().min(1, "Enter the player's first name or initials.").max(20, "Use the first name or initials only (20 characters or fewer)."),
  country: z.string().trim().regex(/^[A-Za-z]{2}$/, "Choose the country.").transform(value => value.toUpperCase()),
  levelTier: levelField("Choose the level tier.", stored?.level_tier),
  outcome: z.enum(["signed_paid", "signed", "trial"], { message: "Choose the outcome." }),
  month: z.string().regex(MONTH, "Enter the month."),
  permissionConfirmed: z.boolean(),
  videoUrl: z.string().trim().max(VIDEO_URL_MAX, `Keep the video link to ${VIDEO_URL_MAX} characters.`).nullish()
    .transform(value => value || null).refine(value => value === null || /^https:\/\/[^\s]+$/.test(value) && videoEmbedUrl(value) !== null, "Enter a video link that starts with https://."),
  routeFrom: optionalRegion("from"), routeTo: optionalRegion("to"),
  levelTag: z.union([levelField("Choose the level tag.", stored?.level_tag), z.literal("")]).nullish().transform(value => value || null),
}).refine(value => (value.routeFrom === null) === (value.routeTo === null), { message: "Choose both route regions, or neither.", path: ["routeTo"] });
/** The body of a new result: the seven tiers only. */
export const resultSchema = resultSchemaFor();
export type ResultInput = z.infer<typeof resultSchema>;
