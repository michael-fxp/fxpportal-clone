/**
 * Issue #297: the player's permanent ID. The number comes from `player_numbers` (activation order, never renumbered, owner decision 26 Nov 2026), shown as 5 digits: "00350".
 * The Onboarding Sheet row is an optional admin reference shown next to it ("Sheet row 2"), not part of the ID, so the ID never changes once it is shown.
 */
export const PLAYER_ID_PENDING = "Player ID pending";
export const PLAYER_ID_LABEL = "Player ID";
export const SHEET_ROW_MAX = 9999;

/** "00350" from 350; null without a valid number (the UI then shows `PLAYER_ID_PENDING`). */
export function formatPlayerId(number: number | null | undefined): string | null {
  if (typeof number !== "number" || !Number.isInteger(number) || number < 1 || number > 99999) return null;
  return String(number).padStart(5, "0");
}
export const playerIdText = (number: number | null | undefined) => formatPlayerId(number) ?? PLAYER_ID_PENDING;
export const sheetRowText = (row: number | null | undefined) => (row ? `Sheet row ${row}` : "No sheet row");

/** A sheet row from a form value: a whole number from 1 to 9999. */
export function parseSheetRow(value: unknown): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" && /^\d{1,4}$/.test(value.trim()) ? Number(value.trim()) : NaN;
  return Number.isInteger(number) && number >= 1 && number <= SHEET_ROW_MAX ? number : null;
}
export const SHEET_ROW_ERROR = "Enter the sheet row, a whole number from 1 to 9999.";
export const SHEET_ROW_TAKEN = "Another player already has this sheet row.";
export const NO_PLAYER_NUMBER = "This player has no player number yet. They get one when activated.";
