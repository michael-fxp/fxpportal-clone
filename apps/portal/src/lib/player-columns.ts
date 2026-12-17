/**
 * The keyed column registry of the Players table (issue #153, plan 0115 PR B): every column's key, header and whether the columns picker may hide it, in table order.
 * Pure, so the URL parser (`cols`), the page and PR C's CSV export share one list. The page maps each key to its cell (`playerColumns` in components/players-page.tsx).
 * Issue #356: Manager comes from `player_contacts.manager_account_id` (migration 0087) and Issues from `playerIssues` (lib/player-issues.ts).
 */
import type { ViewTab } from "./player-query";

export const PLAYER_COLUMN_KEYS = ["name", "status", "playerId", "age", "height", "weight", "passport", "positions", "level", "manager", "payment", "issues", "video", "youtube", "partners", "window", "actions"] as const;
export type PlayerColumnKey = typeof PLAYER_COLUMN_KEYS[number];
export const COLUMN_HEADERS: Record<PlayerColumnKey, string> = {
  name: "Player", status: "Status", playerId: "Player ID", age: "Age", height: "Height", weight: "Weight", passport: "Passport", positions: "Positions", level: "Level", manager: "Manager", payment: "Payment",
  issues: "Issues", video: "Video", youtube: "YouTube", partners: "Partners", window: "Window", actions: "Actions",
};
/** The checkbox (not a column here), the player and the actions are always shown (AC 9). */
export const FIXED_COLUMNS: readonly PlayerColumnKey[] = ["name", "actions"];
export const OPTIONAL_COLUMNS = PLAYER_COLUMN_KEYS.filter(key => !FIXED_COLUMNS.includes(key));

/**
 * The columns a tab shows by default, as the owner's second Players mockup: Player, Status, Age, Passport, Positions, Level, Payment, Issues, Video and Actions.
 * Manager, Partners, Window, Player ID, YouTube and (issue #622) Height and Weight are in the picker, hidden. Status is on All and Onboarding only (every row of another tab has the tab's status).
 */
export function defaultColumns(tab: ViewTab): PlayerColumnKey[] {
  const hidden = new Set<PlayerColumnKey>(["playerId", "youtube", "window", "manager", "partners", "height", "weight"]);
  if (tab !== "all" && tab !== "onboarding") hidden.add("status");
  return PLAYER_COLUMN_KEYS.filter(key => !hidden.has(key));
}

/** A `cols` value: the optional keys, comma separated, in table order; "none" for no optional column. Null when absent or holding no known key. */
export function parseColumns(value: string | null): PlayerColumnKey[] | null {
  if (value === null) return null;
  const text = value.trim();
  if (text === "none") return [...FIXED_COLUMNS].sort(byOrder);
  const wanted = new Set(text.split(",").map(item => item.trim()));
  const picked = OPTIONAL_COLUMNS.filter(key => wanted.has(key));
  return picked.length ? PLAYER_COLUMN_KEYS.filter(key => FIXED_COLUMNS.includes(key) || wanted.has(key)) : null;
}
const byOrder = (a: PlayerColumnKey, b: PlayerColumnKey) => PLAYER_COLUMN_KEYS.indexOf(a) - PLAYER_COLUMN_KEYS.indexOf(b);

/** The `cols` value of a column list ("" when it is the tab's default, so the URL leaves it out). */
export function columnsValue(tab: ViewTab, columns: readonly PlayerColumnKey[] | null): string {
  if (!columns) return "";
  const list = PLAYER_COLUMN_KEYS.filter(key => columns.includes(key) || FIXED_COLUMNS.includes(key));
  const fallback = defaultColumns(tab);
  if (list.length === fallback.length && list.every((key, index) => key === fallback[index])) return "";
  const optional = list.filter(key => !FIXED_COLUMNS.includes(key));
  return optional.length ? optional.join(",") : "none";
}

/** The columns shown: the chosen list, or the tab's default. Always in table order with the fixed columns. */
export const visibleColumns = (tab: ViewTab, columns: readonly PlayerColumnKey[] | null): PlayerColumnKey[] =>
  columns ? PLAYER_COLUMN_KEYS.filter(key => columns.includes(key) || FIXED_COLUMNS.includes(key)) : defaultColumns(tab);
