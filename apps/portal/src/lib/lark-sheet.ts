import { larkTabLabels } from "./player-import";
import type { LarkInput, LarkRow, LarkTab, PlayerStatus, SheetContact } from "./player-import";

/**
 * Reads the Lark sheet *From GHL players* (plan 0083, seed only) from the grids SheetJS gives in the browser (`sheet_to_json` with `header: 1`), so this part
 * needs no parser and is tested on plain arrays. Only the columns the seed needs leave the browser: Sheet1's contact id and names, and each status tab's name,
 * status and the Onboarding details shown in the preview only.
 */
export type Grid = unknown[][];
export const SHEET1 = "Sheet1";
const NAME_HEADERS = ["player name", "name", "full name", "player"];
const DETAIL_HEADERS = ["Payment Status", "CV Status", "Video Highlights", "Window"];
const HEADER_ROWS = 10, MAX_ROWS = 2000;

const header = (value: unknown) => String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const cell = (value: unknown) => String(value ?? "").trim().replace(/\s+/g, " ");

/** The Lark Status as a portal status; blank or anything else gives none (the GHL rule then applies, plan 0083). */
export function larkStatus(value: unknown): PlayerStatus | null {
  const text = header(value);
  return /^active/.test(text) ? "active" : /^pause/.test(text) ? "paused" : /^complete/.test(text) ? "completed" : /^onboarding/.test(text) ? "onboarding" : null;
}

/** The sheet with this name, ignoring case and outer spaces. */
const sheetNamed = (sheets: Record<string, Grid>, name: string) => Object.entries(sheets).find(([key]) => header(key) === header(name))?.[1];

/** The first of the top rows that has every wanted column, with each column's index (the first header of a set of aliases that is there). */
function headerRow(grid: Grid, wanted: Record<string, readonly string[]>): { index: number; columns: Record<string, number> } | undefined {
  for (let index = 0; index < Math.min(grid.length, HEADER_ROWS); index++) {
    const names = (grid[index] ?? []).map(header), columns: Record<string, number> = {};
    for (const [key, aliases] of Object.entries(wanted)) { const at = aliases.map(alias => names.indexOf(alias)).find(position => position >= 0); if (at !== undefined) columns[key] = at; }
    if (Object.keys(columns).length === Object.keys(wanted).length) return { index, columns };
  }
  return undefined;
}

/** `ignored`: status-tab rows with no name or a status that is not one of the four; `unknownStatuses`: the distinct status values not recognised (blank left out). */
export type LarkWorkbook = { lark: LarkInput; ignored: number; unknownStatuses: string[] } | { missing: string[] };

/** The seed input, or the list of what is missing (a tab, or a column in a tab), so the admin can fix the file before anything is sent. */
export function readLarkWorkbook(sheets: Record<string, Grid>): LarkWorkbook {
  const missing: string[] = [], sheet1: SheetContact[] = [], rows: LarkRow[] = [];
  let ignored = 0;
  const unknown = new Set<string>();
  const sheet = sheetNamed(sheets, SHEET1);
  if (!sheet) missing.push(`The tab "${SHEET1}" is missing.`);
  else {
    const found = headerRow(sheet, { id: ["contact id"], first: ["first name"], last: ["last name"] });
    if (!found) missing.push(`The tab "${SHEET1}" needs the columns Contact Id, First Name and Last Name.`);
    else for (const line of sheet.slice(found.index + 1)) {
      const contactId = cell(line[found.columns.id]);
      if (contactId) sheet1.push({ contactId, firstName: cell(line[found.columns.first]).slice(0, 200), lastName: cell(line[found.columns.last]).slice(0, 200) });
    }
  }
  for (const tab of Object.keys(larkTabLabels) as LarkTab[]) {
    const label = larkTabLabels[tab], grid = sheetNamed(sheets, label);
    if (!grid) { missing.push(`The tab "${label}" is missing.`); continue; }
    const found = headerRow(grid, { name: NAME_HEADERS, status: ["status"] });
    if (!found) { missing.push(`The tab "${label}" needs a Player Name (or Name) column and a Status column.`); continue; }
    const names = (grid[found.index] ?? []).map(header), details = DETAIL_HEADERS.map(title => ({ title, at: names.indexOf(header(title)) })).filter(entry => entry.at >= 0);
    for (const line of grid.slice(found.index + 1)) {
      const name = cell(line[found.columns.name]), status = larkStatus(line[found.columns.status]);
      if (!name && !cell(line[found.columns.status])) continue;
      if (!status && cell(line[found.columns.status])) unknown.add(cell(line[found.columns.status]).slice(0, 60));
      if (!name || !status) { ignored++; continue; }
      const text = details.map(entry => cell(line[entry.at]) && `${entry.title}: ${cell(line[entry.at])}`).filter(Boolean).join(" · ");
      rows.push({ tab, name: name.slice(0, 200), status, ...(text ? { details: text.slice(0, 300) } : {}) });
    }
  }
  if (!missing.length && (sheet1.length > MAX_ROWS || rows.length > MAX_ROWS)) missing.push(`The sheet has more than ${MAX_ROWS} rows in a tab.`);
  return missing.length ? { missing } : { lark: { sheet1, rows }, ignored, unknownStatuses: [...unknown].sort() };
}
