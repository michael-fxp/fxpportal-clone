import { appEnvironment } from "./environment";
import { envValue } from "./runtime-env";
import { customValue, hasAdvanced, matchFieldDefs, mapPlayer, mapPlayerDetail, matchesAdvanced, tabFilters } from "@/lib/players";
import type { AdvancedFilters, FieldDefs, GhlContact, GhlField, GhlFilter, Player, PlayerDetailFields, PlayerTab } from "@/lib/players";

const BASE = "https://services.leadconnectorhq.com", VERSION = "2021-07-28", FIELD_TTL_MS = 60 * 60 * 1000;

/** `readOnly` (the setting GHL_READ_ONLY, plan 0055) makes `ghl()` skip every request that would change GHL; reads still go through. */
export type GhlConfig = { token: string; locationId: string; contactType: string; fetchImpl?: typeof fetch; baseUrl?: string; readOnly?: boolean };

/** Only a loopback address may replace the GHL API address (to point a local run at a stub); anything else is ignored. */
export const localBaseUrl = (value: string | undefined) => (value && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(value.trim()) ? value.trim() : undefined);
/** `status` is what the portal answers with; `upstream` is the status GHL itself returned, when it answered. */
export class GhlError extends Error { constructor(message: string, readonly status = 502, readonly upstream?: number) { super(message); } }

/**
 * The GHL_READ_ONLY setting. Absent or empty means off (production). Anything else means on, except an explicit false, 0, no or off, so a mistyped value
 * in staging fails safe (writes stay skipped) instead of letting a write reach the production location.
 */
export const isReadOnly = (value: string | undefined) => value !== undefined && !/^(false|0|no|off)?$/i.test(value.trim());

/** GHL settings (Worker secrets or the encrypted .env, see runtime-env.ts). The token never leaves the server. */
export async function ghlConfig(): Promise<GhlConfig> {
  let token, locationId, contactType, baseUrl, readOnly;
  try { [token, locationId, contactType, baseUrl, readOnly] = await Promise.all([envValue("GHL_PRIVATE_TOKEN"), envValue("GHL_LOCATION_ID"), envValue("REQUIRED_CONTACT_TYPE"), envValue("GHL_API_BASE"), envValue("GHL_READ_ONLY")]); }
  catch { console.error(JSON.stringify({ event: "env_decrypt_failed" })); throw new GhlError("Player data is not configured.", 503); }
  if (!token || !locationId) throw new GhlError("Player data is not configured.", 503);
  // Staging reads the production GHL location: read-only there whatever the setting says, because no test can see an encrypted value (plan 0081).
  return { token, locationId, contactType: (contactType || "Customer").toLowerCase(), baseUrl: localBaseUrl(baseUrl), readOnly: isReadOnly(readOnly) || (await appEnvironment()) === "staging" };
}

/** A request that only reads: a GET, or the POST to /contacts/search (GHL's search takes a body, but changes nothing). Everything else writes. */
export const isGhlRead = (method: string, path: string) => { const verb = method.toUpperCase(); return verb === "GET" || verb === "HEAD" || (verb === "POST" && path.split("?")[0] === "/contacts/search"); };

async function ghl(config: GhlConfig, path: string, init: RequestInit = {}, failure?: string): Promise<unknown> {
  const method = (init.method ?? "GET").toUpperCase();
  if (config.readOnly && !isGhlRead(method, path)) {
    // Staging uses the production location (plan 0055), so a write is not sent: it is logged (method and path only, never the body) and answered with an empty success.
    console.log(JSON.stringify({ event: "ghl_write_skipped", method, path }));
    return {};
  }
  const call = config.fetchImpl ?? fetch;
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await call(`${config.baseUrl ?? BASE}${path}`, { ...init, headers: { Authorization: `Bearer ${config.token}`, Version: VERSION, Accept: "application/json", "Content-Type": "application/json" }, signal: AbortSignal.timeout(10_000) });
    } catch {
      if (attempt < 2) { await new Promise(resolve => setTimeout(resolve, 300 * 2 ** attempt)); continue; }
      throw new GhlError(failure ?? "Player data is unavailable. Try again.", 504);
    }
    if (response.ok) return response.json();
    if ((response.status === 429 || response.status >= 500) && attempt < 2) { await new Promise(resolve => setTimeout(resolve, 400 * 2 ** attempt)); continue; }
    console.error(JSON.stringify({ event: "ghl_request_failed", path, status: response.status }));
    throw new GhlError(failure ?? "Player data could not be loaded.", response.status === 429 ? 503 : response.status === 404 ? 404 : 502, response.status);
  }
}

let fieldCache: { at: number; fields: GhlField[] } | undefined, inflight: Promise<GhlField[]> | undefined;
export function resetFieldCache() { fieldCache = undefined; inflight = undefined; }

/** Every contact custom field of the location (id, name, key), cached for an hour. */
export async function getContactFields(config: GhlConfig): Promise<GhlField[]> {
  if (fieldCache && Date.now() - fieldCache.at < FIELD_TTL_MS) return fieldCache.fields;
  inflight ??= (async () => {
    const data = await ghl(config, `/locations/${encodeURIComponent(config.locationId)}/customFields?model=contact`) as { customFields?: GhlField[] };
    const fields = data.customFields ?? [];
    fieldCache = { at: Date.now(), fields };
    return fields;
  })().finally(() => { inflight = undefined; });
  return inflight;
}

let defsCache: { fields: GhlField[]; defs: FieldDefs } | undefined;
/** The matched player fields. Matching ranks every field per label, so it runs once per cached field list, not once per request (CPU time is limited per request). */
export async function getFieldDefs(config: GhlConfig): Promise<FieldDefs> {
  const fields = await getContactFields(config);
  if (defsCache?.fields !== fields) defsCache = { fields, defs: matchFieldDefs(fields) };
  return defsCache.defs;
}

export type PlayerPage = { rows: Player[]; total: number; page: number; pageSize: number };

const ALL_PAGE_SIZE = 100, ALL_MAX_PAGES = 10;

/** A stable page order for full reads (plan 0083, step 0: GHL accepts it), so a contact does not slip between pages while they are read. */
const STABLE_SORT = [{ field: "dateAdded", direction: "asc" }];

async function searchPage(config: GhlConfig, filters: GhlFilter[], page: number, pageLimit: number, q?: string, sort?: typeof STABLE_SORT) {
  const body: Record<string, unknown> = { locationId: config.locationId, page, pageLimit, filters };
  if (q?.trim()) body.query = q.trim();
  if (sort) body.sort = sort;
  const data = await ghl(config, "/contacts/search", { method: "POST", body: JSON.stringify(body) }) as { contacts?: GhlContact[]; total?: number };
  return { contacts: data.contacts ?? [], total: Number(data.total) || 0, totalKnown: typeof data.total === "number" && Number.isInteger(data.total) && data.total >= 0 };
}

/** Every contact matching the filters, up to 1000 (the account has a few hundred players). */
async function searchAll(config: GhlConfig, filters: GhlFilter[], q?: string) {
  const all: GhlContact[] = [];
  for (let page = 1; page <= ALL_MAX_PAGES; page++) {
    const result = await searchPage(config, filters, page, ALL_PAGE_SIZE, q);
    all.push(...result.contacts);
    if (result.contacts.length < ALL_PAGE_SIZE || all.length >= result.total) break;
  }
  return all;
}

const INCOMPLETE = "GHL returned an incomplete list of players, so nothing was used. Reload the page and try again.";

/**
 * Every contact the search returns, read in pages of 100 with a stable sort and deduplicated by id (plan 0083, decision 10). Refuses the whole read (503)
 * when the distinct ids are fewer than GHL's total: a page that slipped, or more than 10 pages. Never a partial answer.
 */
async function searchComplete(config: GhlConfig, filters: GhlFilter[], q?: string): Promise<GhlContact[]> {
  const found = new Map<string, GhlContact>();
  let read = 0, total = 0;
  for (let page = 1; page <= ALL_MAX_PAGES; page++) {
    const result = await searchPage(config, filters, page, ALL_PAGE_SIZE, q, STABLE_SORT);
    // A page without a usable total can't prove the read is complete (it would stop after page 1), so the whole read is refused.
    if (!result.totalKnown) { console.error(JSON.stringify({ event: "ghl_read_no_total", page })); throw new GhlError(INCOMPLETE, 503); }
    total = result.total; read += result.contacts.length;
    for (const contact of result.contacts) if (contact?.id && !found.has(contact.id)) found.set(contact.id, contact);
    if (result.contacts.length < ALL_PAGE_SIZE || read >= total) break;
  }
  if (found.size < total) {
    console.error(JSON.stringify({ event: "ghl_read_incomplete", distinct: found.size, total }));
    throw new GhlError(INCOMPLETE, 503);
  }
  return [...found.values()];
}

/** Every contact of the player type, whatever its tags, with the matched fields (the manual import, plan 0083). Read only. */
export async function readPlayerContacts(config: GhlConfig): Promise<{ contacts: GhlContact[]; defs: FieldDefs }> {
  const defs = await getFieldDefs(config);
  const contacts = await searchComplete(config, [{ field: "type", operator: "eq", value: config.contactType }]);
  // GHL's type filter is not trusted alone, as in searchPlayersByEmail: another type would become a player whose detail page refuses it.
  return { contacts: contacts.filter(contact => !contact.type || contact.type.toLowerCase() === config.contactType), defs };
}

/**
 * Player-type contacts whose email is exactly this one (import by email, plan 0083 decision 14). GHL's query is fuzzy, so every page is read and the rows are kept
 * only when the lowercased email matches and the type, when present, is the player type. Read only.
 */
export async function searchPlayersByEmail(config: GhlConfig, email: string): Promise<GhlContact[]> {
  const wanted = email.trim().toLowerCase();
  const contacts = await searchComplete(config, [{ field: "type", operator: "eq", value: config.contactType }], wanted);
  return contacts.filter(contact => (contact.email ?? "").trim().toLowerCase() === wanted && (!contact.type || contact.type.toLowerCase() === config.contactType));
}

/**
 * One page of players for a tab. Without advanced filters, filtering, search and paging all run in GHL.
 * With them, the tab's players are loaded, filtered here and paged in memory.
 */
export async function listPlayers(config: GhlConfig, options: { tab: PlayerTab; page: number; pageSize: number; q?: string; advanced?: AdvancedFilters }): Promise<PlayerPage> {
  const defs = await getFieldDefs(config);
  const pageSize = Math.min(100, Math.max(1, options.pageSize)), page = Math.max(1, options.page);
  const filters: GhlFilter[] = [{ field: "type", operator: "eq", value: config.contactType }, ...tabFilters(options.tab, defs)];
  if (!options.advanced || !hasAdvanced(options.advanced)) {
    const result = await searchPage(config, filters, page, pageSize, options.q);
    return { rows: result.contacts.map(contact => mapPlayer(contact, defs)), total: result.total, page, pageSize };
  }
  const matches = (await searchAll(config, filters, options.q)).map(contact => mapPlayer(contact, defs)).filter(player => matchesAdvanced(player, options.advanced!));
  return { rows: matches.slice((page - 1) * pageSize, page * pageSize), total: matches.length, page, pageSize };
}

export type PlayerFacets = { countries: string[]; partners: string[]; preferred: string[] };
let facetCache: { at: number; facets: PlayerFacets } | undefined;
export function resetFacetCache() { facetCache = undefined; }

/** Suggestions for the filter inputs: the distinct values across all players, most common first. Cached for 10 minutes. */
export async function playerFacets(config: GhlConfig): Promise<PlayerFacets> {
  if (facetCache && Date.now() - facetCache.at < 10 * 60 * 1000) return facetCache.facets;
  const defs = await getFieldDefs(config);
  const players = (await searchAll(config, [{ field: "type", operator: "eq", value: config.contactType }])).map(contact => mapPlayer(contact, defs));
  const top = (lists: string[][]) => {
    const counts = new Map<string, number>();
    for (const value of lists.flat()) counts.set(value, (counts.get(value) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value]) => value).slice(0, 200);
  };
  const facets = { countries: top(players.map(p => p.passportCountry)), partners: top(players.map(p => p.partners)), preferred: top(players.map(p => p.preferredCountries)) };
  facetCache = { at: Date.now(), facets };
  return facets;
}

export type PlayerCounts = Record<PlayerTab, number>;
let countCache: { at: number; counts: PlayerCounts } | undefined;
export function resetCountCache() { countCache = undefined; }

/** Player totals per tab (the tabs do not overlap), for the dashboard. One tiny GHL query per tab, cached for a minute. */
export async function playerCounts(config: GhlConfig): Promise<PlayerCounts> {
  if (countCache && Date.now() - countCache.at < 60_000) return countCache.counts;
  const tabs: PlayerTab[] = ["active", "completed", "paused", "onboarding"];
  const totals = await Promise.all(tabs.map(async tab => (await listPlayers(config, { tab, page: 1, pageSize: 1 })).total));
  const counts = Object.fromEntries(tabs.map((tab, index) => [tab, totals[index]])) as PlayerCounts;
  countCache = { at: Date.now(), counts };
  return counts;
}

/** Drop the cached facets and tab counts so the next read reflects a change just written to GHL. */
export function clearPlayerCaches() { resetFacetCache(); resetCountCache(); }

const WRITE_FAILED = "The player could not be updated. Try again.";

/**
 * One contact with the matched fields, or undefined when GHL has no such contact or it is not of the required contact type. Read only.
 * `badRequestIsMissing`: GHL answers 400 (not 404) for a contact ID it does not know; the detail read treats that as not found too.
 */
async function playerContact(config: GhlConfig, contactId: string, badRequestIsMissing = false): Promise<{ contact: GhlContact; defs: FieldDefs } | undefined> {
  const defs = await getFieldDefs(config);
  let data: { contact?: GhlContact };
  try { data = await ghl(config, `/contacts/${encodeURIComponent(contactId)}`, {}, "The player could not be loaded.") as { contact?: GhlContact }; }
  catch (error) { if (error instanceof GhlError && (error.status === 404 || (badRequestIsMissing && error.upstream === 400))) return undefined; throw error; }
  const contact = data.contact;
  if (!contact || (contact.type ?? "").toLowerCase() !== config.contactType) return undefined;
  return { contact, defs };
}

/** One contact of the player type as GHL returns it, with the matched fields; undefined when missing or of another type (GHL's 400 counts as missing). Read only. */
export const getPlayerContact = (config: GhlConfig, contactId: string) => playerContact(config, contactId, true);

/** The player's tags and Program Status, or undefined when GHL has no such player of the required contact type. */
export async function getPlayerState(config: GhlConfig, contactId: string): Promise<{ tags: string[]; programStatus: string; name: string } | undefined> {
  const found = await playerContact(config, contactId);
  if (!found) return undefined;
  const { contact, defs } = found;
  return { tags: contact.tags ?? [], programStatus: String(customValue(contact, defs.programStatus) ?? "").trim(), name: mapPlayer(contact, defs).name };
}

/** One player for the Player Detail page (plan 0068), or undefined when GHL has no such player of the required contact type. Two reads (the cached field list and the contact); never a write. */
export async function getPlayer(config: GhlConfig, contactId: string): Promise<PlayerDetailFields | undefined> {
  const found = await playerContact(config, contactId, true);
  return found && mapPlayerDetail(found.contact, found.defs);
}

/** Add or remove tags on one contact. Repeating the call is harmless. */
export async function updateTags(config: GhlConfig, contactId: string, method: "add" | "remove", tags: string[]) {
  if (!tags.length) return;
  await ghl(config, `/contacts/${encodeURIComponent(contactId)}/tags`, { method: method === "add" ? "POST" : "DELETE", body: JSON.stringify({ tags }) }, WRITE_FAILED);
}

/** Set the Program Status custom field, or clear it with an empty value. */
export async function setProgramStatus(config: GhlConfig, contactId: string, value: string) {
  const field = (await getFieldDefs(config)).programStatus[0];
  if (!field) throw new GhlError(WRITE_FAILED, 502);
  await ghl(config, `/contacts/${encodeURIComponent(contactId)}`, { method: "PUT", body: JSON.stringify({ customFields: [{ id: field.id, value }] }) }, WRITE_FAILED);
}

const APPROVAL_FAILED = "The approval could not be recorded. Try again.";
const LOOKUP_FAILED = "The player could not be looked up in GHL, so nothing was written. Try again.";
const LOOKUP_DENIED = "The GHL token cannot read contacts, so the player could not be looked up and nothing was written. Check the token's contact permissions.";

export type ContactInput = {
  /** Left out on a guardian-email match, so the found contact keeps its own name and email. */
  firstName?: string; lastName?: string; email?: string;
  phone?: string;
  /** Custom field values in GHL's input shape (`field_value`). */
  customFields?: { id: string; field_value: string | string[] }[];
};

/**
 * The contact of this location with exactly this email, or undefined when there is none (GHL's duplicate search). Used before any approval write, so
 * the portal decides between update and create itself rather than trusting the location's duplicate rule (which may merge on phone).
 * A token without contact read access is reported as a configuration problem (503), not as "no such contact".
 */
export async function findContactByEmail(config: GhlConfig, email: string): Promise<{ id: string } | undefined> {
  const query = new URLSearchParams({ locationId: config.locationId, email });
  let data: { contact?: { id?: string } | null };
  try { data = await ghl(config, `/contacts/search/duplicate?${query}`, {}, LOOKUP_FAILED) as typeof data; }
  catch (error) {
    if (error instanceof GhlError && error.status === 404) return undefined;
    if (error instanceof GhlError && (error.upstream === 401 || error.upstream === 403)) throw new GhlError(LOOKUP_DENIED, 503, error.upstream);
    throw error;
  }
  const id = data?.contact?.id;
  return id ? { id } : undefined;
}

/** Create a contact in this location. Tags are not sent here because GHL replaces the whole tag list when they are; add them with `updateTags`. */
export async function createContact(config: GhlConfig, contact: ContactInput): Promise<{ id: string }> {
  const data = await ghl(config, "/contacts/", { method: "POST", body: JSON.stringify({ ...contact, locationId: config.locationId }) }, APPROVAL_FAILED) as { contact?: { id?: string } };
  // Read-only (staging): nothing was created, so the id is made up. It never matches a GHL contact, which is why such a player is not in the Players list.
  if (config.readOnly) return { id: `skipped-${crypto.randomUUID()}` };
  const id = data.contact?.id;
  if (!id) throw new GhlError(APPROVAL_FAILED, 502);
  return { id };
}

/** Update an existing contact. Only the properties given are changed; custom fields not in the list keep their values. */
export async function updateContact(config: GhlConfig, contactId: string, contact: ContactInput) {
  await ghl(config, `/contacts/${encodeURIComponent(contactId)}`, { method: "PUT", body: JSON.stringify(contact) }, APPROVAL_FAILED);
}

/** Delete a contact. Only used to undo a contact that an approval created when a later step failed. */
export async function deleteContact(config: GhlConfig, contactId: string) {
  await ghl(config, `/contacts/${encodeURIComponent(contactId)}`, { method: "DELETE" }, APPROVAL_FAILED);
}

/** What the contact lookup returns for a match: nothing else about the contact leaves the server. */
export type ContactMatchSummary = { id: string; email: string; firstName: string; lastName: string };

/**
 * Player contacts whose email matches the search, at most `limit`, for the onboarding form's lookup. The same search as the Players list (contact type
 * filter and the email as the query), reduced to id, email and names. Read-only.
 */
export async function searchContactsByEmail(config: GhlConfig, email: string, limit = 5): Promise<ContactMatchSummary[]> {
  const result = await searchPage(config, [{ field: "type", operator: "eq", value: config.contactType }], 1, limit, email);
  return result.contacts.map(contact => ({ id: contact.id, email: contact.email ?? "", firstName: contact.firstName ?? "", lastName: contact.lastName ?? "" }));
}
