import { matchLabels } from "./players";
import type { GhlField } from "./players";

/**
 * Issue #532: Sheet1 of the workbook *From GHL players* as the seed's only profile source. Pure: the browser runs the same checks before upload and the server runs
 * them again before it writes anything.
 * - Every column has a type, picked by its header: `id`, `email`, `phone`, `date`, `number`, or `text` for every other header (the link columns too, issue #542).
 * - A file with one value that fails its column's type is refused, with each failing column named (decision 5): a misaligned export puts emails under "Payment Status"
 *   or contact IDs under "First Name", and that must never reach D1. A `text` column fails on an email (the usual sign of a shifted column).
 * - "N/A", "none", "-" and "—" in a typed column count as empty. An empty cell writes nothing.
 * - Headers map to GHL fields by name through `ghl_fields`, with the same matching as `FIELD_LABELS` (`matchLabels`). A header with no field is listed and skipped.
 */
export type ColumnType = "id" | "email" | "phone" | "date" | "number" | "text";

/** A header as it is compared: trimmed, one space, lower case. */
export const headerKey = (value: unknown) => String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();

const TYPED: Record<string, ColumnType> = {
  "contact id": "id", email: "email", phone: "phone",
  "first payment date": "date", "date of birth": "date", "available date": "date", "program end date": "date", "program extension end date": "date",
  "date editor started": "date", "date editor submitted": "date",
  "total amount paid": "number", "weight (kg)": "number", "height (cm)": "number",
};
export const columnType = (header: string): ColumnType => TYPED[headerKey(header)] ?? "text";

/**
 * Issue #542 (decision 1): the 10 link columns are `text`, saved as typed (outer spaces trimmed only): no `https://` added, no links joined, nothing refused, an
 * email address included, since a cell with no link never refuses the file. "N/A", "none", "-" and "—" still count as empty. Player details find the links in
 * the text when they show it (`LinkText`).
 */
export const LINK_HEADERS: ReadonlySet<string> = new Set([
  "video highlight", "transfermarkt link", "full match link", "cv link", "video review link", "completed video link",
  "video resource link", "revisions review link", "revisions resource link", "revision completed link",
]);
export const isLinkHeader = (header: string) => LINK_HEADERS.has(headerKey(header));

/** Sheet1 columns that are GHL standard contact fields, not custom fields: each goes to its own key of `contact_json`. */
export const STANDARD_HEADERS = { "contact id": "id", "first name": "firstName", "last name": "lastName", email: "email", phone: "phone", "date of birth": "dateOfBirth", tags: "tags" } as const;
export const isStandardHeader = (header: string) => headerKey(header) in STANDARD_HEADERS;

const PLACEHOLDERS = new Set(["n/a", "na", "none", "-", "—", "–"]);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** A real calendar day as YYYY-MM-DD, or null. */
function ymd(year: number, month: number, day: number): string | null {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : null;
}
const monthOf = (name: string) => { const at = MONTHS.indexOf(name.slice(0, 3).toLowerCase()); return at >= 0 && (name.length === 3 || MONTHS[at] === name.slice(0, 3).toLowerCase()) ? at + 1 : 0; };
const fullYear = (text: string) => text.length === 4 ? Number(text) : Number(text) > new Date().getUTCFullYear() % 100 ? 1900 + Number(text) : 2000 + Number(text);

/**
 * A date as YYYY-MM-DD, or null when it is not one. Takes ISO dates, GHL's export ("Jan 05 2025", "Jan 5th, 2025"), "5 Jan 2025", and numbers with slashes, read month
 * first as GHL and SheetJS write them, unless the first number is above 12. A time after the date is ignored.
 */
export function parseSheetDate(value: string): string | null {
  const text = value.trim().replace(/\s+\d{1,2}:\d{2}(:\d{2})?(\s*[ap]\.?m\.?)?$/i, "").replace(/T\d{2}:\d{2}.*$/, "");
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (match) return ymd(Number(match[1]), Number(match[2]), Number(match[3]));
  match = /^(?:[a-z]+,?\s+)?([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i.exec(text);
  if (match) return ymd(Number(match[3]), monthOf(match[1]), Number(match[2]));
  match = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?,?\s+(\d{4})$/i.exec(text);
  if (match) return ymd(Number(match[3]), monthOf(match[2]), Number(match[1]));
  match = /^(\d{1,2})[/.](\d{1,2})[/.](\d{2}|\d{4})$/.exec(text);
  if (match) { const a = Number(match[1]), b = Number(match[2]), year = fullYear(match[3]); return a > 12 ? ymd(year, b, a) : ymd(year, a, b); }
  return null;
}

/** A number written with an optional currency or unit ("1,500.00", "$1500", "75 kg", "1.82"), or null. */
export function parseSheetNumber(value: string): number | null {
  const text = value.trim().replace(/^(usd|eur|gbp|php)\s*|\s*(usd|eur|gbp|php|kg|kgs|cm|m)$/i, "").replace(/[$€£\s]/g, "");
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) return Number(text.replace(/,/g, ""));
  if (/^\d+([.,]\d+)?$/.test(text)) return Number(text.replace(",", "."));
  return null;
}

const isPlaceholder = (text: string) => PLACEHOLDERS.has(text.toLowerCase()) || /^(n\/a|none)\b[\s,.:;-]/i.test(text);

/** The value as it is written to `contact_json`, `undefined` for an empty cell, or `null` when it fails its column's type. */
export function sheetValue(type: ColumnType, raw: string): string | number | undefined | null {
  const text = raw.trim().replace(/\s+/g, " ");
  if (!text) return undefined;
  if (type === "id") return /^[A-Za-z0-9_-]{8,120}$/.test(text) && /[A-Za-z]/.test(text) ? text : null;
  if (type === "text") return EMAIL.test(text) ? null : text;
  if (isPlaceholder(text)) return undefined;
  switch (type) {
    case "email": return EMAIL.test(text) ? text.toLowerCase() : null;
    case "phone": return /^\+?[\d\s().\-/]+$/.test(text) && text.replace(/\D/g, "").length >= 6 ? text : null;
    case "date": return parseSheetDate(text);
    case "number": return parseSheetNumber(text);
  }
}

/**
 * A Sheet1 cell as it is written to `contact_json` under its header: a link column's text as typed (issue #542; `undefined` when empty or a placeholder, never
 * `null`), else `sheetValue` by the column's type.
 */
export function cellValue(header: string, raw: string): string | number | undefined | null {
  if (!isLinkHeader(header)) return sheetValue(columnType(header), raw);
  const text = raw.trim();
  return !text || isPlaceholder(text.replace(/\s+/g, " ")) ? undefined : text;
}

export const TYPE_LABELS: Record<ColumnType, string> = { id: "a GHL contact ID", email: "an email address", phone: "a phone number", date: "a date", number: "a number", text: "text, not an email address" };
/** A column with values that fail its type: how many, and the first few sheet rows (1-based, as the spreadsheet shows them). */
export type ColumnProblem = { header: string; type: ColumnType; count: number; rows: number[] };
export const problemText = (problem: ColumnProblem) =>
  `Column "${problem.header}" should hold ${TYPE_LABELS[problem.type]}, but ${problem.count} ${problem.count === 1 ? "value does" : "values do"} not${problem.rows.length ? ` (row ${problem.rows.join(", ")}${problem.count > problem.rows.length ? ", …" : ""})` : ""}.`;

/** Each column whose values fail its type, in sheet order. `rows` carry the cell text by header and, in the browser, the sheet row number. */
export function checkColumns(headers: readonly string[], rows: readonly { row?: number; values: Record<string, string> }[]): ColumnProblem[] {
  const problems: ColumnProblem[] = [];
  for (const header of headers) {
    const type = columnType(header), problem: ColumnProblem = { header, type, count: 0, rows: [] };
    for (const line of rows) {
      const raw = line.values[header];
      if (raw === undefined || cellValue(header, raw) !== null) continue;
      problem.count++;
      if (line.row !== undefined && problem.rows.length < 3) problem.rows.push(line.row);
    }
    if (problem.count) problems.push(problem);
  }
  return problems;
}

/** A Sheet1 header that maps to no GHL field (skipped), or to the same field as an earlier header. */
export type UnmappedHeader = { header: string; reason: "no_field" | "duplicate" };
export const unmappedLabels: Record<UnmappedHeader["reason"], string> = { no_field: "No GHL field has this name", duplicate: "Another column already maps to the same GHL field" };
export type HeaderMap = { fields: Map<string, string>; unmapped: UnmappedHeader[] };

/** Each custom header's GHL field key (`fieldKey`, else the field ID), by `matchLabels`'s ranking, best match first. Standard headers are not here. */
export function mapHeaders(headers: readonly string[], fields: readonly GhlField[]): HeaderMap {
  const out = new Map<string, string>(), unmapped: UnmappedHeader[] = [], taken = new Set<string>();
  for (const header of headers) {
    if (isStandardHeader(header)) continue;
    const best = matchLabels(fields, { wanted: [header.trim()] }).wanted[0];
    const key = best && (best.fieldKey || best.id);
    if (!key) unmapped.push({ header, reason: "no_field" });
    else if (taken.has(key)) unmapped.push({ header, reason: "duplicate" });
    else { taken.add(key); out.set(header, key); }
  }
  return { fields: out, unmapped };
}
