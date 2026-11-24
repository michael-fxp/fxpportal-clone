import { z } from "zod";
import { LEVEL_TIERS } from "./registration";
import type { LevelTier } from "./registration";
import { addDays, countryName } from "./payment-plan";
import { positionCode, positionName } from "./player-detail";
import { OPEN_TO_ANYWHERE, isRegion, regionOf } from "./regions";
import type { RegionMapping } from "./regions";

/**
 * The Opportunities log (issue #179): what FXP players were offered recently, entered by an admin. Pure: shared by the admin page, the API, the unpaid Home and the tests.
 * A row has no club name and no salary, so neither can reach a player's screen.
 */
export const OPPORTUNITY_KINDS = [{ value: "trial", label: "Trial" }, { value: "signing", label: "Signing" }] as const;
export type OpportunityKind = typeof OPPORTUNITY_KINDS[number]["value"];
export const PASSPORT_REQUIREMENTS = [{ value: "any", label: "Any passport" }, { value: "eu", label: "EU passport" }, { value: "non_eu", label: "Non-EU passport" }] as const;
export type PassportRequirement = typeof PASSPORT_REQUIREMENTS[number]["value"];
/** The days an opportunity stays "recent". */
export const OPPORTUNITY_DAYS = 60;
/** The most opportunities the unpaid Home shows. */
export const OPPORTUNITY_LIMIT = 3;
/** The label above the cards: shared with FXP players, never "your opportunities". */
export const OPPORTUNITIES_LABEL = "Recent opportunities shared with FXP players.";

export type Opportunity = {
  id: string; country: string; levelTier: string; position: string; kind: OpportunityKind; opportunityOn: string; passport: PassportRequirement; archived: boolean;
};

/** The player's side of the match. Every part may be missing: no tier or no position matches nothing; an unknown passport matches only "any" rows. */
export type OpportunityPlayer = { positions: readonly string[]; passport: "EU" | "Non-EU" | "" | null; tier: LevelTier | null };

/**
 * The matching rule (issue #179): not archived, dated in the last 60 days (today included, nothing in the future), the position is one of the player's,
 * the level tier is the player's, and the passport requirement is "any" or the player's passport type. Newest first (id tiebreak), every match.
 */
export function filterOpportunities(rows: readonly Opportunity[], player: OpportunityPlayer, today: string): Opportunity[] {
  if (!player.tier) return [];
  const positions = new Set(player.positions.map(positionCode).filter((code): code is string => !!code));
  const passport = player.passport === "EU" ? "eu" : player.passport === "Non-EU" ? "non_eu" : null, from = addDays(today, -OPPORTUNITY_DAYS);
  return rows
    .filter(row => !row.archived && row.opportunityOn >= from && row.opportunityOn <= today && positions.has(row.position) && row.levelTier === player.tier
      && (row.passport === "any" || row.passport === passport))
    .sort((a, b) => b.opportunityOn.localeCompare(a.opportunityOn) || a.id.localeCompare(b.id));
}

/**
 * Issue #202: rows (newest first) whose country's region is one of the player's ticked regions first, the rest after, each group keeping its order.
 * A country with no region goes in the second group. "Open to anywhere", or no regions: the order is unchanged.
 */
export function rankByRegions(rows: readonly Opportunity[], regions: readonly string[], mapping: RegionMapping = regionOf): Opportunity[] {
  if (regions.includes(OPEN_TO_ANYWHERE.value)) return [...rows];
  const wanted = new Set(regions.filter(isRegion));
  if (!wanted.size) return [...rows];
  const inRegion = (row: Opportunity) => { const region = mapping(row.country); return region !== null && wanted.has(region); };
  return [...rows.filter(inRegion), ...rows.filter(row => !inRegion(row))];
}

/** What the unpaid Home shows: filter, then region first (#202), then at most 3. The groups are ranked before the cut, so an older region row still shows. */
export function matchOpportunities(rows: readonly Opportunity[], player: OpportunityPlayer, today: string, regions: readonly string[] = [],
  mapping: RegionMapping = regionOf): Opportunity[] {
  return rankByRegions(filterOpportunities(rows, player, today), regions, mapping).slice(0, OPPORTUNITY_LIMIT);
}

/** What a player's card shows: country, level, position, trial or signing, and month. Nothing else leaves the server. */
export type OpportunityCard = { id: string; country: string; level: string; position: string; kind: string; month: string };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const opportunityCard = (row: Opportunity): OpportunityCard => ({
  id: row.id, country: countryName(row.country), level: row.levelTier, position: positionName(row.position),
  kind: row.kind === "trial" ? "Trial" : "Signing", month: `${MONTHS[Number(row.opportunityOn.slice(5, 7)) - 1]} ${row.opportunityOn.slice(0, 4)}`,
});

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The admin form's body (create and edit). Archive is its own PATCH `{ archived }`. */
export const opportunitySchema = z.strictObject({
  country: z.string().trim().regex(/^[A-Za-z]{2}$/, "Choose the country.").transform(value => value.toUpperCase()),
  levelTier: z.enum(LEVEL_TIERS, { message: "Choose the level tier." }),
  position: z.string().refine(value => positionCode(value) === value, "Choose the position."),
  kind: z.enum(["trial", "signing"], { message: "Choose trial or signing." }),
  opportunityOn: z.string().regex(DAY, "Enter the opportunity date.").refine(value => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), "Enter the opportunity date."),
  passport: z.enum(["any", "eu", "non_eu"], { message: "Choose the passport requirement." }),
});
export type OpportunityInput = z.infer<typeof opportunitySchema>;
