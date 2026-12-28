import { PASSPORT_CHIP, REQUEST_STATUS_LABEL, ageChip } from "./opportunities";
import type { FitPlayer, LiveOpportunity, RequestStatus } from "./opportunities";
import { levelBlock, rangeLabel } from "./levels";
import type { LevelRange, LevelTier } from "./levels";
import { HOUR_MS, STAGE_LABEL } from "./opportunity-responses";
import type { RequestStage } from "./opportunity-responses";
import { searchText } from "./search-term";

/**
 * Issue #862: the Player requests tab of Opportunities (`/opportunities?tab=requests`). Pure and client-safe: the server, the pages and the tests share the filters in the
 * address, the fit facts and the words.
 */

/* ---------- The tabs and the filters in the address ---------- */

export const OPPORTUNITY_TABS = ["log", "requests", "partners"] as const;
export type OpportunityTab = typeof OPPORTUNITY_TABS[number];
type Params = Pick<URLSearchParams, "get">;
/** `?request=<id>` alone (a notice sent before the tabs) opens Player requests. */
export function opportunityTab(params: Params): OpportunityTab {
  const tab = params.get("tab");
  return OPPORTUNITY_TABS.find(value => value === tab) ?? (params.get("request") ? "requests" : "log");
}

export const REQUEST_STAGES = ["requested", "sent_to_club", "club_responded", "interested", "not_interested", "no_response", "not_a_fit", "closed"] as const satisfies readonly RequestStage[];
export const STAGE_OPTIONS = REQUEST_STAGES.map(value => ({ value, label: STAGE_LABEL[value] }));
/** Who sent the request: the player, their guardian, or the team (Match to player). */
export const REQUEST_SOURCES = ["player", "guardian", "matched"] as const;
export type RequestSource = typeof REQUEST_SOURCES[number];
export const SOURCE_LABEL: Record<RequestSource, string> = { player: "Player", guardian: "Guardian", matched: "Matched by the team" };

export const QUEUE_SIZES = [25, 50, 100] as const;
export type QueueView = "action" | "all";
export type QueueFilters = { q: string; view: QueueView; stages: RequestStage[]; source: RequestSource | ""; country: string; page: number; size: number };
/** The keys the table keeps in the address (`tab` and `request` are the page's). */
export const QUEUE_KEYS = ["q", "view", "stage", "source", "country", "page", "size"] as const;

/** The filters of an address. Anything unknown is left out, so an old or edited link still opens. */
export function readQueueFilters(params: Params): QueueFilters {
  const asked = new Set((params.get("stage") ?? "").split(",")), page = Number(params.get("page")), size = Number(params.get("size"));
  const country = (params.get("country") ?? "").toUpperCase();
  return {
    q: searchText(params.get("q")), view: params.get("view") === "all" ? "all" : "action", stages: REQUEST_STAGES.filter(stage => asked.has(stage)),
    source: REQUEST_SOURCES.find(source => source === params.get("source")) ?? "", country: /^[A-Z]{2}$/.test(country) ? country : "",
    page: Number.isInteger(page) && page > 0 ? page : 1, size: QUEUE_SIZES.find(value => value === size) ?? QUEUE_SIZES[0],
  };
}
/** The filters as address values; "" leaves the key out. */
export const queueParams = (filters: QueueFilters): Record<typeof QUEUE_KEYS[number], string> => ({
  q: filters.q, view: filters.view === "all" ? "all" : "", stage: filters.stages.join(","), source: filters.source, country: filters.country,
  page: filters.page > 1 ? String(filters.page) : "", size: filters.size === QUEUE_SIZES[0] ? "" : String(filters.size),
});
/** The stages the list shows: the chosen ones; with none, the unanswered requests on Needs action and every stage (null) on All. */
export const shownStages = (filters: Pick<QueueFilters, "stages" | "view">): RequestStage[] | null => filters.stages.length ? filters.stages : filters.view === "action" ? ["requested"] : null;

/* ---------- The fit, as staff read it ---------- */

export type RoleFacts = Pick<LiveOpportunity, "levelTier" | "passport" | "ageMin" | "ageMax">;
export type FactState = "ok" | "off" | "unknown";
export type RequestFit = {
  /** The tier the verdict is for. */ level: LevelTier | null; /** Issue #844: the range in use, which ends at that tier; a single level is from and to the same tier. */ range: LevelRange | null; minimum: string; levelState: FactState;
  passport: "EU" | "Non-EU" | null; passportState: FactState;
  age: number | null; ageRange: string | null; ageState: FactState;
};
const state = (known: boolean, ok: boolean): FactState => known ? (ok ? "ok" : "off") : "unknown";
/** The same rules as `fitsOpportunity` (level at or above the minimum, passport, age), one by one, with "unknown" kept apart from "does not fit". `range` is only shown: the level is judged on the tier. */
export function requestFit(role: RoleFacts, player: FitPlayer, range: LevelRange | null = player.tier && { from: player.tier, to: player.tier }): RequestFit {
  const passport = player.passport || null, { age, tier } = player;
  return {
    level: tier, range, minimum: role.levelTier, levelState: state(!!tier, !levelBlock(tier, role.levelTier)),
    passport, passportState: role.passport === "any" ? "ok" : state(!!passport, role.passport === "non_eu" || passport === "EU"),
    age, ageRange: ageChip(role.ageMin, role.ageMax)?.replace(/^Age /, "") ?? null,
    ageState: role.ageMin === null && role.ageMax === null ? "ok" : state(age !== null, age !== null && (role.ageMin === null || age >= role.ageMin) && (role.ageMax === null || age <= role.ageMax)),
  };
}
/** The player's level as staff read it on a request: "Entry Semi Pro to Semi Pro" for a range (issue #844), else the one tier. */
export const playerLevelLabel = (fit: Pick<RequestFit, "range">) => fit.range ? rangeLabel(fit.range) : "No level";
export const passportNeed = (passport: LiveOpportunity["passport"]) => PASSPORT_CHIP[passport];

/* ---------- Waiting ---------- */

/** An unanswered request is late from here: the Waiting column marks it and the Dashboard makes it High priority. */
export const WAITING_LATE_HOURS = 48;
export const waitingLate = (createdAt: string, nowMs: number) => nowMs - Date.parse(createdAt) >= WAITING_LATE_HOURS * HOUR_MS;
/** The player's page with their opportunity requests in view: Market & Opportunities starts closed for an admin. */
export const playerRequestsHref = (contactId: string) => `/players/${encodeURIComponent(contactId)}?open=requests#opportunity-requests`;

/** "under 1 h", "5 h", "2 d", "2 d 3 h". Whole hours, rounded down. */
export function waitingText(createdAt: string, nowMs: number): string {
  const hours = Math.floor(Math.max(0, nowMs - Date.parse(createdAt)) / HOUR_MS), days = Math.floor(hours / 24), rest = hours % 24;
  if (!hours) return "under 1 h";
  return days ? `${days} d${rest ? ` ${rest} h` : ""}` : `${hours} h`;
}

/* ---------- The history of one request ---------- */

export type RequestHistoryItem = { id: string; at: string; title: string; by: string; /** The staff-only note of a Not a fit. */ note: string | null; status: RequestStatus | null };
export const decisionTitle = (status: RequestStatus) => status === "requested" ? "Requested" : `Set to ${REQUEST_STATUS_LABEL[status]}`;
