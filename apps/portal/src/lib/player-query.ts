import { searchText } from "./search-term";
import { POSITIONS, REGISTRATION_STATUSES } from "./players";
import { playerRange } from "./players";
import type { AdvancedFilters, Player, PlayerTab } from "./players";
import { NO_LEVEL, levelTier, rangeSortKey } from "./levels";
import type { LevelFilter } from "./levels";
import { columnsValue, parseColumns } from "./player-columns";
import type { IssuesFilter } from "./player-issues";
import type { PlayerColumnKey } from "./player-columns";

/**
 * The Players view state (issue #153, plan 0115 PR A): one parser for the page URL and `GET /api/players`, so both always agree on the row set.
 * Export, copy and saved views (PR C) use it too. Unknown or bad values fall back to the default, never an error. `playerQueryString` writes the
 * normalised query: new keys only, defaults left out, so a copied link, Back and a saved view all give the same view.
 *
 * Keys: `tab`, `q`, `region` (EU, Non-EU), `age` (a band or a custom `min-max`), `pos` (repeat), `secondary=1`, `countries`, `partners`, `preferred` (repeat),
 * `tm` (1 or 0), `club` (signed, free_agent), `sort`, `dir`, `page`, `pageSize`, and since PR B `level` (a tier), `view` (cards; table is the default) and `cols` (the optional
 * columns shown, comma separated, see lib/player-columns.ts). Issue #356 adds `issues` (any, critical) and `manager` (none, me or an account ID).
 * Issue #532 adds `vsl=1` (only players with the "VSL only" mark). Issue #622 adds `heightMin`, `heightMax` (cm) and `weightMin`, `weightMax` (kg), whole numbers, inclusive.
 * Legacy keys (the API before #153): `status` = `region`; `positions` = `pos` with `secondary=1` (they matched any position); `ageMin`/`ageMax` = `age`. A new key beats its legacy key.
 */
export const VIEW_TABS = ["all", "active", "paused", "onboarding", "completed"] as const;
export type ViewTab = typeof VIEW_TABS[number];
export const VIEW_TAB_LABELS: Record<ViewTab, string> = { all: "All", active: "Active", paused: "Paused", onboarding: "Onboarding", completed: "Completed" };
/** Status labels for a contact row (its D1 status). */
export const STATUS_LABELS: Record<PlayerTab, string> = { active: "Active", paused: "Paused", onboarding: "Onboarding", completed: "Completed" };

export const AGE_BANDS = [
  { value: "u18", label: "Under 18", min: 0, max: 17 },
  { value: "18-21", label: "18 to 21", min: 18, max: 21 },
  { value: "22-25", label: "22 to 25", min: 22, max: 25 },
  { value: "26-29", label: "26 to 29", min: 26, max: 29 },
  { value: "30+", label: "30+", min: 30, max: 120 },
] as const;

export const SORT_KEYS = ["name", "age", "height", "weight", "level", "status", "added", "issues"] as const;
export type SortKey = typeof SORT_KEYS[number];
export type SortDir = "asc" | "desc";
/** Each key's natural direction: names A to Z, youngest first, tallest and heaviest first (issue #622), highest level first, tab order, newest first, most critical first (issue #356). */
export const DEFAULT_DIR: Record<SortKey, SortDir> = { name: "asc", age: "asc", height: "desc", weight: "desc", level: "desc", status: "asc", added: "desc", issues: "desc" };
export const PAGE_SIZES = [20, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = PAGE_SIZES[0];

export type Region = "" | "EU" | "Non-EU";
export type Position = typeof POSITIONS[number];
/** Full names of the position codes: the chips' titles and accessible names. */
export const POSITION_NAMES: Record<Position, string> = {
  GK: "Goalkeeper", RB: "Right back", CB: "Centre back", LB: "Left back", RWB: "Right wing back", LWB: "Left wing back", CDM: "Defensive midfielder", CM: "Central midfielder", CAM: "Attacking midfielder", RW: "Right winger", LW: "Left winger", ST: "Striker",
};
export type PlayerQuery = {
  tab: ViewTab; q: string; region: Region;
  /** "" (any), a band value from `AGE_BANDS`, or a custom range "min-max" (a legacy `ageMin`/`ageMax` pair that is no band). */
  age: string;
  pos: Position[];
  /** Positions also match secondary positions (a row whose split is unknown matches on any position either way). */
  secondary: boolean;
  /** Issue #622: whole centimetres and kilograms, null for no limit. Min is never above max (`parseRange`). */
  heightMin: number | null; heightMax: number | null; weightMin: number | null; weightMax: number | null;
  /** One level tier, "none" for no level (issue #764), or "" for any level. */
  level: LevelFilter;
  countries: string[]; partners: string[]; preferred: string[];
  tm: "" | "1" | "0"; club: "" | "signed" | "free_agent";
  sort: SortKey; dir: SortDir; page: number; pageSize: number;
  /** Table or Cards (PR B). At 700px and under the page shows Cards whatever this says. */
  view: "table" | "cards";
  /** The columns the picker chose, null for the tab's default (lib/player-columns.ts). */
  cols: PlayerColumnKey[] | null;
  /** Issue #356: rows with one item or more (`any`) or one critical item or more (`critical`); "" for every row. */
  issues: IssuesFilter;
  /** Issue #356: "" (any), "none" (no manager), "me" (the signed-in account, resolved on the server) or an account ID. An unknown ID is no filter. */
  manager: string;
  /** Issue #532: "1" for only the players with the "VSL only" mark; "" for every row. */
  vsl: "" | "1";
};

export const DEFAULT_QUERY: PlayerQuery = {
  tab: "all", q: "", region: "", age: "", pos: [], secondary: false, heightMin: null, heightMax: null, weightMin: null, weightMax: null, level: "", countries: [], partners: [], preferred: [], tm: "", club: "",
  sort: "name", dir: "asc", page: 1, pageSize: DEFAULT_PAGE_SIZE, view: "table", cols: null, issues: "", manager: "", vsl: "",
};
/** A `manager` value: none, me, or an account ID (letters, digits, - and _). Anything else is no filter. */
const MANAGER_ID = /^[A-Za-z0-9_-]{1,64}$/;
const parseManager = (value: string | null) => { const text = (value ?? "").trim(); return MANAGER_ID.test(text) ? text : ""; };

type Source = URLSearchParams | string | Record<string, string | string[] | undefined>;
function toParams(input: Source): URLSearchParams {
  if (typeof input === "string" || input instanceof URLSearchParams) return new URLSearchParams(input);
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) params.append(key, item);
  return params;
}

const int = (value: string | null, min: number, max: number) => {
  if (value === null || !/^\d{1,6}$/.test(value.trim())) return undefined;
  const number = Number(value.trim());
  return number >= min && number <= max ? number : undefined;
};
/** A text list: trimmed, 1 to 80 characters, no repeats (ignoring case), at most 30. */
const textList = (values: string[]) => {
  const seen = new Set<string>(), out: string[] = [];
  for (const value of values.map(item => item.trim())) {
    if (!value || value.length > 80 || seen.has(value.toLowerCase())) continue;
    seen.add(value.toLowerCase()); out.push(value);
  }
  return out.slice(0, 30);
};
/** Known position codes in any case, in `POSITIONS` order. */
const positionList = (values: string[]) => {
  const wanted = new Set(values.map(value => value.trim().toUpperCase()));
  return POSITIONS.filter(code => wanted.has(code));
};

/** An age range as "min-max" ("" when both are open), using a band's value when the pair is one. */
function ageValue(min: number | undefined, max: number | undefined): string {
  if (min === undefined && max === undefined) return "";
  const low = Math.min(min ?? 0, max ?? 120), high = Math.max(min ?? 0, max ?? 120);
  return AGE_BANDS.find(band => band.min === low && band.max === high)?.value ?? `${low}-${high}`;
}
const parseAge = (value: string | null) => {
  const text = (value ?? "").trim().toLowerCase();
  if (AGE_BANDS.some(band => band.value === text)) return text;
  const match = /^(\d{1,3})-(\d{1,3})$/.exec(text);
  return match && Number(match[1]) <= 120 && Number(match[2]) <= 120 ? ageValue(Number(match[1]), Number(match[2])) : "";
};

/** Issue #622: a min and a max from the URL, each a whole number from 1 to 999 or null; a min above the max swaps them (as `ageValue` does). */
function parseRange(min: string | null, max: string | null) {
  const low = int(min, 1, 999) ?? null, high = int(max, 1, 999) ?? null;
  return low !== null && high !== null && low > high ? { min: high, max: low } : { min: low, max: high };
}

/** The age range of `age`, or null for any age. */
export function ageRange(age: string): { min: number; max: number } | null {
  const band = AGE_BANDS.find(item => item.value === age);
  if (band) return { min: band.min, max: band.max };
  const match = /^(\d{1,3})-(\d{1,3})$/.exec(age);
  return match ? { min: Number(match[1]), max: Number(match[2]) } : null;
}

export function parsePlayerQuery(input: Source): PlayerQuery {
  const params = toParams(input), get = (key: string) => params.get(key), all = (key: string) => params.getAll(key);
  const tab = VIEW_TABS.find(value => value === get("tab")) ?? DEFAULT_QUERY.tab;
  const region = (["EU", "Non-EU"] as const).find(value => value === (get("region") ?? get("status"))) ?? "";
  // A new key wins over its legacy key: `pos` (with its own `secondary`) beats `positions`, `age` beats `ageMin`/`ageMax`.
  const pos = positionList(all("pos")), legacyPositions = positionList(all("positions"));
  const usePos = all("pos").length > 0;
  const age = get("age") !== null ? parseAge(get("age")) : ageValue(int(get("ageMin"), 0, 120), int(get("ageMax"), 0, 120));
  const height = parseRange(get("heightMin"), get("heightMax")), weight = parseRange(get("weightMin"), get("weightMax"));
  const sort = SORT_KEYS.find(value => value === get("sort")) ?? DEFAULT_QUERY.sort;
  const dir = (["asc", "desc"] as const).find(value => value === get("dir")) ?? DEFAULT_DIR[sort];
  return {
    tab, q: searchText(get("q")), region, age,
    pos: usePos ? pos : legacyPositions, secondary: usePos ? get("secondary") === "1" : legacyPositions.length > 0,
    heightMin: height.min, heightMax: height.max, weightMin: weight.min, weightMax: weight.max,
    level: (get("level") ?? "").trim().toLowerCase() === NO_LEVEL ? NO_LEVEL : levelTier(get("level")) ?? "",
    countries: textList(all("countries")), partners: textList(all("partners")), preferred: textList(all("preferred")),
    tm: get("tm") === "1" || get("tm") === "0" ? get("tm") as "1" | "0" : "",
    club: get("club") === "signed" || get("club") === "free_agent" ? get("club") as "signed" | "free_agent" : "",
    sort, dir, page: int(get("page"), 1, 10_000) ?? 1, pageSize: int(get("pageSize"), 1, 100) ?? DEFAULT_PAGE_SIZE,
    view: get("view") === "cards" ? "cards" : "table", cols: parseColumns(get("cols")),
    issues: get("issues") === "any" || get("issues") === "critical" ? get("issues") as IssuesFilter : "", manager: parseManager(get("manager")),
    vsl: get("vsl") === "1" ? "1" : "",
  };
}

/** The normalised query string (no "?"): new keys only, in a fixed order, defaults left out. */
export function playerQueryString(query: PlayerQuery): string {
  const params = new URLSearchParams();
  if (query.tab !== DEFAULT_QUERY.tab) params.set("tab", query.tab);
  if (query.q.trim()) params.set("q", query.q.trim());
  if (query.region) params.set("region", query.region);
  if (query.age) params.set("age", query.age);
  for (const key of ["heightMin", "heightMax", "weightMin", "weightMax"] as const) if (query[key] !== null) params.set(key, String(query[key]));
  for (const code of query.pos) params.append("pos", code);
  if (query.secondary && query.pos.length) params.set("secondary", "1");
  if (query.level) params.set("level", query.level);
  for (const key of ["countries", "partners", "preferred"] as const) for (const value of query[key]) params.append(key, value);
  if (query.tm) params.set("tm", query.tm);
  if (query.club) params.set("club", query.club);
  if (query.issues) params.set("issues", query.issues);
  if (query.manager) params.set("manager", query.manager);
  if (query.vsl) params.set("vsl", query.vsl);
  if (query.sort !== DEFAULT_QUERY.sort || query.dir !== DEFAULT_DIR[query.sort]) params.set("sort", query.sort);
  if (query.dir !== DEFAULT_DIR[query.sort]) params.set("dir", query.dir);
  if (query.page > 1) params.set("page", String(query.page));
  if (query.pageSize !== DEFAULT_PAGE_SIZE) params.set("pageSize", String(query.pageSize));
  if (query.view === "cards") params.set("view", "cards");
  const cols = columnsValue(query.tab, query.cols);
  if (cols) params.set("cols", cols);
  return params.toString();
}

/** The filters of a query as the in-memory matcher takes them (`matchesAdvanced`). The search runs in SQL, so it is not here. */
export function filtersOf(query: PlayerQuery): AdvancedFilters {
  const out: AdvancedFilters = {}, range = ageRange(query.age);
  if (query.countries.length) out.countries = query.countries;
  if (query.partners.length) out.partners = query.partners;
  if (query.preferred.length) out.preferred = query.preferred;
  if (query.pos.length) { out.positions = query.pos; if (query.secondary) out.secondary = true; }
  if (query.level) out.level = query.level;
  if (range) { out.ageMin = range.min; out.ageMax = range.max; }
  for (const key of ["heightMin", "heightMax", "weightMin", "weightMax"] as const) if (query[key] !== null) out[key] = query[key];
  if (query.tm) out.tm = query.tm === "1";
  if (query.club) out.club = query.club;
  if (query.region) out.status = query.region;
  return out;
}

/** Issue #622: Height and Weight each count as one filter group, whichever limit (or both) is set. */
const rangeGroups = (query: PlayerQuery) => [query.heightMin !== null || query.heightMax !== null, query.weightMin !== null || query.weightMax !== null];

/** The filter groups in use, the search included: what Clear resets. */
export function activeFilterCount(query: PlayerQuery) {
  return [query.q.trim(), query.region, query.level, query.age, ...rangeGroups(query), query.pos.length, query.countries.length, query.partners.length, query.preferred.length, query.tm, query.club, query.issues, query.manager, query.vsl].filter(Boolean).length;
}
/** The More filters groups in use (the ones not shown in the panel's first row). */
export function moreFilterCount(query: PlayerQuery) {
  return [...rangeGroups(query), query.countries.length, query.partners.length, query.preferred.length, query.tm, query.club, query.issues, query.manager, query.vsl].filter(Boolean).length;
}

/** Clear: every filter and the search reset; the tab, sort, page size, view and columns stay; back to page 1. */
export function clearFilters(query: PlayerQuery): PlayerQuery {
  return { ...DEFAULT_QUERY, tab: query.tab, sort: query.sort, dir: query.dir, pageSize: query.pageSize, view: query.view, cols: query.cols };
}

/** A change to the view: anything but the page sends the list back to page 1 (a filter, sort or tab change), as the spec asks. */
export function withChange(query: PlayerQuery, change: Partial<PlayerQuery>): PlayerQuery {
  const next = { ...query, ...change };
  if (change.sort && !change.dir) next.dir = DEFAULT_DIR[change.sort];
  if (!("page" in change)) next.page = 1;
  return next;
}

/** The sort dropdown's choices: a key with a direction, as "key:dir". */
export const SORT_OPTIONS: { value: `${SortKey}:${SortDir}`; label: string }[] = [
  { value: "name:asc", label: "Name, A to Z" }, { value: "name:desc", label: "Name, Z to A" },
  { value: "age:asc", label: "Age, youngest first" }, { value: "age:desc", label: "Age, oldest first" },
  { value: "height:desc", label: "Height, tallest first" }, { value: "height:asc", label: "Height, shortest first" },
  { value: "weight:desc", label: "Weight, heaviest first" }, { value: "weight:asc", label: "Weight, lightest first" },
  { value: "level:desc", label: "Level, highest first" }, { value: "level:asc", label: "Level, lowest first" },
  { value: "status:asc", label: "Status" }, { value: "status:desc", label: "Status, reversed" },
  { value: "added:desc", label: "Date added, newest first" }, { value: "added:asc", label: "Date added, oldest first" },
  { value: "issues:desc", label: "Issues, most critical first" }, { value: "issues:asc", label: "Issues, fewest first" },
];

/** A row with what sorting needs beyond the `Player`: when it was added (a contact's `created_at`, a registration's `submitted_at`). */
export type SortableRow = { player: Player; added: string; firstName: string; lastName: string; /** The level's sort key (`rangeSortKey`): the lower end's rank then the upper end's, 1 to 7 on the pro scale, 0 College or academy; null none. */ level?: readonly [number, number] | null };

/** Status order: the tabs (Active, Paused, Onboarding, Completed); a registration sorts with Onboarding, after the onboarding contacts, in `REGISTRATION_STATUSES` order. */
function statusRank(player: Player) {
  if (player.registration) return 20 + REGISTRATION_STATUSES.indexOf(player.registration.status);
  return { active: 0, paused: 10, onboarding: 19, completed: 40 }[player.status ?? "active"];
}
const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const byText = (a: string, b: string) => fold(a) < fold(b) ? -1 : fold(a) > fold(b) ? 1 : 0;

/**
 * Sorts the rows by `sort` in `dir`. Blanks (no age, height, weight, level or date) go last in both directions. Level (issue #153 decision 2): the `LEVEL_TIERS` order (a range by its lower end, then its upper end), with College or
 * academy outside the pro scale, after it in both directions (then the blanks). Ties fall back to first name, last name and id, as the store's SQL order did.
 */
export function sortRows<T extends SortableRow>(rows: readonly T[], sort: SortKey, dir: SortDir): T[] {
  const sign = dir === "asc" ? 1 : -1;
  const tie = (a: T, b: T) => byText(a.firstName, b.firstName) || byText(a.lastName, b.lastName) || (a.player.id < b.player.id ? -1 : a.player.id > b.player.id ? 1 : 0);
  const value = (row: T): string | number | null => {
    switch (sort) {
      case "age": return row.player.age;
      case "height": return row.player.heightCm ?? null;
      case "weight": return row.player.weightKg ?? null;
      case "status": return statusRank(row.player);
      case "added": return row.added || null;
      default: return null;
    }
  };
  return [...rows].sort((a, b) => {
    if (sort === "name") return sign * (byText(a.player.name, b.player.name) || tie(a, b));
    // Issue #356: by the critical count, then the issue count; the name breaks ties A to Z in both directions.
    if (sort === "issues") {
      const critical = (row: T) => row.player.issues?.critical.length ?? 0, gaps = (row: T) => row.player.issues?.issues.length ?? 0;
      return sign * (critical(a) - critical(b) || gaps(a) - gaps(b)) || byText(a.player.name, b.player.name) || tie(a, b);
    }
    if (sort === "level") {
      // Issue #844 decision 6: by the lower end, then the upper end; a range from College or academy groups with College or academy.
      const group = (row: T) => (!row.level ? 2 : row.level[0] === 0 ? 1 : 0);
      return group(a) - group(b) || sign * ((a.level?.[0] ?? 0) - (b.level?.[0] ?? 0) || (a.level?.[1] ?? 0) - (b.level?.[1] ?? 0)) || tie(a, b);
    }
    const x = value(a), y = value(b);
    if (x === null || y === null) return x === y ? tie(a, b) : x === null ? 1 : -1;
    return (x < y ? -sign : x > y ? sign : 0) || tie(a, b);
  });
}

/** A row's level sort key. */
export const rankOf = (player: Pick<Player, "level" | "levelFrom">) => rangeSortKey(playerRange(player));
