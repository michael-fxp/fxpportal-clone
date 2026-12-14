import { normalizeName } from "./player-import";
import type { GhlContact, GhlField } from "./players";

/**
 * Pure part of scripts/seed-workbook-fill.ts: fills a seed workbook (From GHL players) whose Sheet1 export misses players that the status tabs name. Each status-tab
 * row the seed preview cannot match is looked up in GHL by name; these helpers rank the candidates, decide when a pick is safe without a person, and build the
 * Sheet1 row in the export's own format (lists joined with ", ", dates as YYYY-MM-DD, the phone without "+"), so the seed reads it like any exported row.
 */
export type Candidate = { id: string; name: string; type: string; tags: number };
export type ScoredCandidate = Candidate & { score: NameScore };
/** 3: the same name. 2: the same first and last word, or the same words in another order. 1: one name's words all in the other, same first word. 0: no match. */
export type NameScore = 0 | 1 | 2 | 3;

const words = (name: string) => normalizeName(name).split(" ").filter(Boolean);
const firstLast = (list: string[]) => list.length > 1 ? `${list[0]} ${list.at(-1)}` : list.join(" ");

export function nameScore(a: string, b: string): NameScore {
  const x = words(a), y = words(b);
  if (!x.length || !y.length) return 0;
  if (x.join(" ") === y.join(" ")) return 3;
  if (firstLast(x) === firstLast(y)) return 2;
  if (x.length > 1 && [...x].sort().join(" ") === [...y].sort().join(" ")) return 2;
  const [short, long] = x.length < y.length ? [x, y] : [y, x];
  return short.length > 1 && short[0] === long[0] && short.every(word => long.includes(word)) ? 1 : 0;
}

/** A customer with a strong name match (score 2 or 3) comes first: players are customer contacts. Then the score, then the contact with more tags. */
const rank = (candidate: ScoredCandidate) => candidate.type === "customer" && candidate.score >= 2 ? 1 : 0;

/** The candidates whose name matches the tab name at all, best first. */
export function rankCandidates(tabName: string, candidates: readonly Candidate[]): ScoredCandidate[] {
  const unique = [...new Map(candidates.map(candidate => [candidate.id, candidate])).values()];
  return unique.map(candidate => ({ ...candidate, score: nameScore(tabName, candidate.name) }))
    .filter(candidate => candidate.score > 0)
    .sort((a, b) => rank(b) - rank(a) || b.score - a.score || b.tags - a.tags);
}

/**
 * The contact the script may take without a person: the best candidate, only when it matches strongly (score 2 or 3) and no other candidate has the same
 * score and type. Anything else (a weak match, two customers with the same name) is null and needs an entry in the decisions file.
 */
export function autoPick(ranked: readonly ScoredCandidate[]): ScoredCandidate | null {
  const [best, next] = ranked;
  if (!best || best.score < 2) return null;
  if (next && rank(next) === rank(best) && next.score === best.score && next.type === best.type) return null;
  return best;
}

/** One GHL value as the export writes it. */
export function formatValue(value: unknown, dataType?: string): string | number {
  if (value === null || value === undefined || value === "") return "";
  if (Array.isArray(value)) return value.map(String).join(", ");
  if (dataType === "DATE") {
    const date = typeof value === "number" ? new Date(value) : new Date(String(value));
    return Number.isNaN(date.getTime()) ? String(value) : date.toISOString().slice(0, 10);
  }
  if (dataType === "NUMERICAL" || dataType === "MONETORY") { const number = Number(value); return Number.isFinite(number) ? number : String(value); }
  return typeof value === "string" ? value.trim() : String(value);
}

export type FillContact = GhlContact & { country?: string };
const region = new Intl.DisplayNames(["en"], { type: "region" });
const countryName = (code: string) => { try { return region.of(code) ?? code; } catch { return code; } };

/** The Sheet1 row for one contact, cell by cell in the sheet's header order. Custom fields are found by their GHL name (case and outer spaces ignored). */
export function sheet1Row(headers: readonly string[], contact: FillContact, fields: readonly GhlField[]): (string | number)[] {
  const byId = new Map(fields.map(field => [field.id, field]));
  const custom = new Map((contact.customFields ?? []).flatMap(entry => {
    const field = entry.id ? byId.get(entry.id) : undefined;
    return field?.name ? [[field.name.trim().toLowerCase(), formatValue(entry.value, field.dataType)] as const] : [];
  }));
  return headers.map(header => {
    switch (header.trim().toLowerCase()) {
      case "": return "";
      case "contact id": return contact.id;
      case "first name": return (contact.firstName ?? "").trim();
      case "last name": return (contact.lastName ?? "").trim();
      case "email": return (contact.email ?? "").trim();
      case "phone": return contact.phone ? String(contact.phone).replace(/^\+/, "") : "";
      case "date of birth": return formatValue(contact.dateOfBirth, "DATE");
      case "tags": return (contact.tags ?? []).join(", ");
      case "country": return contact.country ? countryName(contact.country) : "";
      default: return custom.get(header.trim().toLowerCase()) ?? "";
    }
  });
}

/** The contact's full name as GHL gives it. */
export const contactName = (contact: Pick<GhlContact, "firstName" | "lastName">) => [contact.firstName, contact.lastName].map(part => (part ?? "").trim()).filter(Boolean).join(" ");
/** Whether two names are the same for the seed's exact match. */
export const sameName = (a: string, b: string) => normalizeName(a) === normalizeName(b);
