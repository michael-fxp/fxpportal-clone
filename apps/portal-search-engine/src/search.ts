import type { Contact } from "./types";

/** What a suggest query may be: 2 to 100 characters, up to 3 words. The portal checks the same before it asks. */
export const SUGGEST_LIMIT = 5, SUGGEST_MIN_CHARS = 2, SUGGEST_MAX_CHARS = 100, SUGGEST_MAX_WORDS = 3;

/** The lowercase words of a typed query, or undefined when the query is not allowed (not text, too short, too long, too many words). */
export function queryWords(q: unknown): string[] | undefined {
  if (typeof q !== "string") return undefined;
  const text = q.trim();
  if (text.length < SUGGEST_MIN_CHARS || text.length > SUGGEST_MAX_CHARS) return undefined;
  const words = text.toLowerCase().split(/\s+/);
  return words.length <= SUGGEST_MAX_WORDS ? words : undefined;
}

/**
 * The exclusive upper end of the range holding every string that starts with `word`: the word with its last character incremented. A last character that
 * cannot be incremented (the highest code point) is dropped and the one before it is incremented instead. Undefined when no upper end exists.
 */
export function prefixEnd(word: string): string | undefined {
  const points = Array.from(word);
  while (points.length) {
    let next = points.pop()!.codePointAt(0)! + 1;
    if (next >= 0xd800 && next <= 0xdfff) next = 0xe000; // skip the surrogate range, which is not text
    if (next <= 0x10ffff) return points.join("") + String.fromCodePoint(next);
  }
  return undefined;
}

type Row = { id: string; first_name: string; last_name: string; email: string };
const COLUMNS = ["first_name_lc", "last_name_lc", "email_lc"] as const;

/**
 * Contacts where every typed word starts the first name, the last name or the email, at most five: Customers before Leads, each in name order. Each start is a range
 * (`>= word AND < word with its last character incremented`), so it needs no LIKE escaping and always uses the index on the column.
 */
export async function searchContacts(database: D1Database, words: string[]): Promise<Contact[]> {
  const binds: string[] = [];
  const clause = words.map(word => {
    const end = prefixEnd(word);
    return "(" + COLUMNS.map(column => { binds.push(word); if (end !== undefined) binds.push(end); return end === undefined ? `${column} >= ?` : `(${column} >= ? AND ${column} < ?)`; }).join(" OR ") + ")";
  }).join(" AND ");
  const result = await database.prepare(`SELECT id, first_name, last_name, email FROM search_contact WHERE ${clause} ORDER BY is_lead, first_name_lc, last_name_lc, id LIMIT ${SUGGEST_LIMIT}`).bind(...binds).all<Row>();
  return result.results.map(row => ({ id: row.id, email: row.email, firstName: row.first_name, lastName: row.last_name }));
}
