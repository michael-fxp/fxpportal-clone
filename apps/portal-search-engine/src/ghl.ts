import { ConfigError, setting } from "./env";
import type { Env, SearchAfter } from "./types";

// A minimal read-only copy of the portal's GHL client (apps/portal/src/server/ghl.ts): the same POST /contacts/search body the Players list sends, page by page.
const BASE = "https://services.leadconnectorhq.com", VERSION = "2021-07-28", MAX_PAGE_LIMIT = 100;

export type GhlSettings = { token: string; locationId: string; contactTypes: string[]; pageLimit: number; fetchImpl?: typeof fetch; baseUrl?: string };

/** Leads are indexed with the configured type, so a closer finds a lead by name or email as they already can by WhatsApp number. */
export const LEAD_TYPE = "lead";
type GhlContact = { id?: string; firstName?: string; lastName?: string; email?: string; type?: string; searchAfter?: unknown };

/** A contact as stored: the values as GHL has them (trimmed) and their lowercase copies, which the search ranges over. */
export type IndexRow = { id: string; firstName: string; lastName: string; email: string; firstNameLc: string; lastNameLc: string; emailLc: string; isLead: boolean };

/**
 * A page that could not be loaded. `retry` is true for what may pass (429, 5xx, no answer): the message is tried again after `retryAfter` seconds when
 * GHL said how long (Retry-After). Anything else (a refused token, a bad request) cannot pass by waiting and fails the run.
 */
export class GhlFailure extends Error {
  constructor(readonly retry: boolean, readonly status?: number, readonly retryAfter?: number) { super(`ghl_${status ?? "unreachable"}`); }
}

/** Only a loopback address may replace the GHL API address (to point a local run at a stub); anything else is ignored. */
export const localBaseUrl = (value: string | undefined) => (value && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(value.trim()) ? value.trim() : undefined);

/** GHL settings from the encrypted .env (see env.ts). The configured contact type is lowercased and defaults to Customer, as in the portal; Lead is always added. */
export function ghlSettings(env: Env, fetchImpl?: typeof fetch): GhlSettings {
  const token = setting(env, "GHL_PRIVATE_TOKEN"), locationId = setting(env, "GHL_LOCATION_ID");
  if (!token || !locationId) throw new ConfigError("ghl_not_configured");
  const limit = Number(setting(env, "GHL_PAGE_LIMIT"));
  return {
    token, locationId, contactTypes: [...new Set([(setting(env, "REQUIRED_CONTACT_TYPE") || "Customer").toLowerCase(), LEAD_TYPE])],
    pageLimit: Number.isInteger(limit) && limit >= 1 ? Math.min(limit, MAX_PAGE_LIMIT) : MAX_PAGE_LIMIT,
    baseUrl: localBaseUrl(setting(env, "GHL_API_BASE")), fetchImpl,
  };
}

const lower = (value: string) => value.trim().toLowerCase();

/** The stored row for a contact, or undefined for one that cannot be suggested: no id, or neither a name nor an email. */
export function indexRow(contact: GhlContact): IndexRow | undefined {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const id = text(contact.id), firstName = text(contact.firstName), lastName = text(contact.lastName), email = text(contact.email);
  if (!id || (!firstName && !lastName && !email)) return undefined;
  return { id, firstName, lastName, email, firstNameLc: lower(firstName), lastNameLc: lower(lastName), emailLc: lower(email), isLead: lower(text(contact.type)) === LEAD_TYPE };
}

/** Seconds from a Retry-After header (a number of seconds or an HTTP date), or undefined. */
export function retryAfterSeconds(header: string | null, now = Date.now()): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header), date = Date.parse(header);
  const value = Number.isFinite(seconds) ? seconds : Number.isFinite(date) ? Math.ceil((date - now) / 1000) : undefined;
  return value !== undefined && value >= 0 ? value : undefined;
}

/** A contact's searchAfter when it is a short list of strings and numbers, else undefined (the next page then goes by number). */
export const searchAfterOf = (contact: GhlContact | undefined): SearchAfter | undefined => {
  const value = contact?.searchAfter;
  return Array.isArray(value) && value.length >= 1 && value.length <= 4 && value.every(item => typeof item === "string" || (typeof item === "number" && Number.isFinite(item))) ? value as SearchAfter : undefined;
};

/** A delta run's filter: contacts GHL updated at or after `since` (epoch milliseconds). */
export const changedSince = (since: number) => ({ field: "dateUpdated", operator: "range", value: { gte: new Date(since).toISOString() } });

const typeFilter = (types: string[]) => {
  const each = types.map(value => ({ field: "type", operator: "eq", value }));
  return each.length === 1 ? each[0] : { group: "OR", filters: each };
};

/**
 * One page of contacts of the indexed types (the configured type, as in the portal's lookup, or Lead: one GHL OR group), as stored rows. `last` is true when no page follows. One attempt only:
 * the queue retries the message with a delay, so this never sleeps.
 */
export async function fetchContactPage(settings: GhlSettings, page: number, after?: SearchAfter, since?: number): Promise<{ rows: IndexRow[]; last: boolean; after?: SearchAfter }> {
  const call = settings.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await call(`${settings.baseUrl ?? BASE}/contacts/search`, {
      method: "POST",
      headers: { Authorization: `Bearer ${settings.token}`, Version: VERSION, Accept: "application/json", "Content-Type": "application/json" },
      // Page 1 by number; after it, GHL's searchAfter cursor of the last contact, since page numbers stop at 10,000 results (Customers and Leads pass that).
      body: JSON.stringify({ locationId: settings.locationId, ...(after ? { searchAfter: after } : { page }), pageLimit: settings.pageLimit, filters: [typeFilter(settings.contactTypes), ...(since === undefined ? [] : [changedSince(since)])] }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch { throw new GhlFailure(true); }
  if (!response.ok) throw new GhlFailure(response.status === 429 || response.status >= 500, response.status, retryAfterSeconds(response.headers.get("retry-after")));
  let data: { contacts?: GhlContact[]; total?: number };
  try { data = await response.json() as typeof data; } catch { throw new GhlFailure(true, response.status); }
  const contacts = Array.isArray(data.contacts) ? data.contacts : [], total = Number(data.total);
  // The last page is a short one, or the one that reaches GHL's total when it gives one.
  const last = contacts.length < settings.pageLimit || (Number.isFinite(total) && total > 0 && page * settings.pageLimit >= total);
  const cursor = searchAfterOf(contacts.at(-1));
  return { rows: contacts.map(indexRow).filter((row): row is IndexRow => row !== undefined), last, ...(cursor ? { after: cursor } : {}) };
}
