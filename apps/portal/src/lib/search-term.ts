/**
 * The text of a staff search box, read at the boundary (issue #642). A term longer than the cap is cut to it, never refused: no search box answers an error for a long term.
 * Pure, so the pages use `SEARCH_CAP` for the input's `maxLength` and the routes use `searchText` (and `searchTerm` in src/server/sql-text.ts for a zod query).
 */
export const SEARCH_CAP = 100;
/** The player pickers (New message, group members) search names and emails by a shorter term. */
export const PICKER_SEARCH_CAP = 60;

/** Trimmed and cut to `cap` UTF-16 units without splitting a surrogate pair. Anything that is not text is the empty term. */
export function searchText(value: unknown, cap = SEARCH_CAP): string {
  if (typeof value !== "string") return "";
  const cut = value.trim().slice(0, cap);
  return (/[\ud800-\udbff]$/.test(cut) ? cut.slice(0, -1) : cut).trim();
}
