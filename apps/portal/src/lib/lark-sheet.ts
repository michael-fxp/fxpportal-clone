import { larkTabLabels } from "./player-import";
import type { LarkInput, LarkRow, LarkTab, PlayerStatus, SheetContact } from "./player-import";
import { checkColumns, headerKey, isLinkHeader, problemText } from "./sheet-profile";

/**
 * Reads the workbook *From GHL players* (plan 0083, seed only; issue #532) from the grids SheetJS gives in the browser (`sheet_to_json` with `header: 1`), so this part
 * needs no parser and is tested on plain arrays.
 * - Sheet1: the contact ID, the names and every other column with a header (blank headers are ignored), each checked by type (`checkColumns`). A file with a failing
 *   column is refused before anything is sent, naming each column.
 * - The status tabs: each row's name and status, and the tab's other columns as one detail note. Rows with a name and a blank or unknown status are kept, so the
 *   preview lists them as not imported with the reason.
 */
export type Grid = unknown[][];
export const SHEET1 = "Sheet1";
const NAME_HEADERS = ["player name", "name", "full name", "player"];
const HEADER_ROWS = 10, MAX_ROWS = 5000, VALUE_MAX = 2000, DETAILS_MAX = 1000;

const cell = (value: unknown) => String(value ?? "").trim().replace(/\s+/g, " ");

/** The tab's Status as a portal status: "VSL only" is Onboarding with the VSL only mark (decision 8); blank or anything else gives none. */
export function larkStatus(value: unknown): { status: PlayerStatus; vslOnly?: true } | null {
  const text = headerKey(value);
  if (/^vsl\s*only$/.test(text)) return { status: "onboarding", vslOnly: true };
  const status: PlayerStatus | null = /^active/.test(text) ? "active" : /^pause/.test(text) ? "paused" : /^complete/.test(text) ? "completed" : /^onboarding/.test(text) ? "onboarding" : null;
  return status ? { status } : null;
}

/** The sheet with this name, ignoring case and outer spaces. */
const sheetNamed = (sheets: Record<string, Grid>, name: string) => Object.entries(sheets).find(([key]) => headerKey(key) === headerKey(name))?.[1];

/** The first of the top rows that has every wanted column, with each column's index (the first header of a set of aliases that is there). */
function headerRow(grid: Grid, wanted: Record<string, readonly string[]>): { index: number; columns: Record<string, number> } | undefined {
  for (let index = 0; index < Math.min(grid.length, HEADER_ROWS); index++) {
    const names = (grid[index] ?? []).map(headerKey), columns: Record<string, number> = {};
    for (const [key, aliases] of Object.entries(wanted)) { const at = aliases.map(alias => names.indexOf(alias)).find(position => position >= 0); if (at !== undefined) columns[key] = at; }
    if (Object.keys(columns).length === Object.keys(wanted).length) return { index, columns };
  }
  return undefined;
}

/** `ignored`: status-tab rows with a status but no name (they cannot be listed by name). */
export type LarkWorkbook = { lark: LarkInput; ignored: number } | { missing: string[] };

/** Sheet1: its headers and contacts, or the problems (a missing column, a column whose values fail its type). Rows with no contact ID are left out (out of scope). */
function readSheet1(sheet: Grid): { headers: string[]; sheet1: SheetContact[] } | { missing: string[] } {
  const found = headerRow(sheet, { id: ["contact id"], first: ["first name"], last: ["last name"] });
  if (!found) return { missing: [`The tab "${SHEET1}" needs the columns Contact Id, First Name and Last Name.`] };
  const columns: { header: string; at: number }[] = [], seen = new Set<string>();
  (sheet[found.index] ?? []).forEach((value, at) => { const header = cell(value); if (header && !seen.has(headerKey(header))) { seen.add(headerKey(header)); columns.push({ header, at }); } });
  const lines = sheet.slice(found.index + 1).map((line, offset) => ({ line, row: found.index + offset + 2 })).filter(({ line }) => cell(line[found.columns.id]));
  const checked = lines.map(({ line, row }) => ({ row, values: Object.fromEntries(columns.map(({ header, at }) => [header, (isLinkHeader(header) ? String(line[at] ?? "").trim() : cell(line[at])).slice(0, VALUE_MAX)]).filter(([, value]) => value)) as Record<string, string> }));
  const problems = checkColumns(columns.map(column => column.header), checked);
  if (problems.length) return { missing: problems.map(problemText) };
  const special = new Set([found.columns.id, found.columns.first, found.columns.last]);
  const sheet1 = lines.map(({ line }, index) => ({
    contactId: cell(line[found.columns.id]), firstName: cell(line[found.columns.first]).slice(0, 200), lastName: cell(line[found.columns.last]).slice(0, 200),
    values: Object.fromEntries(Object.entries(checked[index].values).filter(([header]) => !special.has(columns.find(column => column.header === header)!.at))) as Record<string, string>,
  }));
  return { headers: columns.map(column => column.header), sheet1 };
}

/** The seed input, or the list of what is wrong (a tab, a column, or values of the wrong type), so the admin can fix the file before anything is sent. */
export function readLarkWorkbook(sheets: Record<string, Grid>): LarkWorkbook {
  const missing: string[] = [], rows: LarkRow[] = [];
  let ignored = 0, headers: string[] = [], sheet1: SheetContact[] = [];
  const sheet = sheetNamed(sheets, SHEET1);
  if (!sheet) missing.push(`The tab "${SHEET1}" is missing.`);
  else { const read = readSheet1(sheet); if ("missing" in read) missing.push(...read.missing); else ({ headers, sheet1 } = read); }
  for (const tab of Object.keys(larkTabLabels) as LarkTab[]) {
    const label = larkTabLabels[tab], grid = sheetNamed(sheets, label);
    if (!grid) { missing.push(`The tab "${label}" is missing.`); continue; }
    const found = headerRow(grid, { name: NAME_HEADERS, status: ["status"] });
    if (!found) { missing.push(`The tab "${label}" needs a Player Name (or Name) column and a Status column.`); continue; }
    // Decision 9: the tab gives the status only; every other column with a header goes into the detail note.
    const details = (grid[found.index] ?? []).map((title, at) => ({ title: cell(title), at })).filter(entry => entry.title && entry.at !== found.columns.name && entry.at !== found.columns.status);
    for (const line of grid.slice(found.index + 1)) {
      const name = cell(line[found.columns.name]), statusText = cell(line[found.columns.status]);
      if (!name) { if (statusText) ignored++; continue; }
      const parsed = larkStatus(statusText);
      const text = details.map(entry => cell(line[entry.at]) && `${entry.title}: ${cell(line[entry.at])}`).filter(Boolean).join(" · ");
      rows.push({ tab, name: name.slice(0, 200), status: parsed?.status ?? null, ...(parsed?.vslOnly ? { vslOnly: true } : {}), ...(!parsed && statusText ? { statusText: statusText.slice(0, 60) } : {}), ...(text ? { details: text.slice(0, DETAILS_MAX) } : {}) });
    }
  }
  if (!missing.length && (sheet1.length > MAX_ROWS || rows.length > MAX_ROWS)) missing.push(`The sheet has more than ${MAX_ROWS} rows in a tab.`);
  return missing.length ? { missing } : { lark: { headers, sheet1, rows }, ignored };
}
