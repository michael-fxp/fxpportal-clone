import { appEnvironment } from "./environment";
import { db } from "./db";
import { readGhlSync } from "./ghl-sync";
import { ghlWriteGate, isReadOnly } from "@/lib/ghl-write-gate";
import type { GhlSyncRead } from "@/lib/ghl-write-gate";
import { envValue } from "./runtime-env";
import { matchFieldDefs, mapPlayerDetail } from "@/lib/players";
import type { GhlContactUpdate } from "@/lib/player-edit";
import type { FieldDefs, GhlContact, GhlField, GhlFilter, GhlPlayerDetail } from "@/lib/players";
import type { GhlUser } from "./video-ghl-payload";

const BASE = "https://services.leadconnectorhq.com", VERSION = "2021-07-28", FIELD_TTL_MS = 60 * 60 * 1000;
/** Issue #334: GHL's own API host and version, for the pre-call CV download (`server/cv-import.ts`): the one other host-bound read, kept here with the API's own. */
export const GHL_API_HOST = new URL(BASE).hostname, GHL_API_VERSION = VERSION;

/**
 * `readOnly` (the write gate, `ghlWriteGate`: GHL_READ_ONLY, plan 0055, and on staging the GHL sync switch, issue #329) makes `ghl()` skip every request that would change GHL;
 * reads still go through. `stagingWrites`: staging with the switch on, so each write that is sent is logged (`ghl_write_sent_staging`).
 * `once` (issue #667): every request is tried once, never again on a timeout, a 429 or a 5xx, for work that must stay short and leaves a failure to a later run.
 */
export type GhlConfig = { token: string; locationId: string; contactType: string; fetchImpl?: typeof fetch; baseUrl?: string; readOnly?: boolean; stagingWrites?: boolean; once?: boolean };

/** Only a loopback address may replace the GHL API address (to point a local run at a stub); anything else is ignored. */
export const localBaseUrl = (value: string | undefined) => (value && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(value.trim()) ? value.trim() : undefined);
/** Issue #355: GHL's error, reduced to a short code from this list. Never the raw message (it can hold a name, an email, a phone number or another contact's ID). */
export type GhlErrorCode = "duplicate_phone" | "duplicate_email" | "validation" | "other";
/**
 * The allowlisted code of a failed GHL answer. A duplicate names its matching field (`meta.matchingField`, for example "phone"); some answers only say it in the message, so a
 * message about a duplicate that names the phone or the email counts too. Any other 400 or 422 is `validation`; everything else `other`. Pure: the body is read, never logged.
 */
export function ghlErrorCode(status: number, body: unknown): GhlErrorCode {
  const data = (body && typeof body === "object" ? body : {}) as { message?: unknown; meta?: { matchingField?: unknown } | null };
  const field = String(data.meta?.matchingField ?? "").toLowerCase();
  if (field === "phone") return "duplicate_phone";
  if (field === "email") return "duplicate_email";
  const message = (Array.isArray(data.message) ? data.message.join(" ") : String(data.message ?? "")).toLowerCase();
  if (/duplicat/.test(message) && /phone/.test(message)) return "duplicate_phone";
  if (/duplicat/.test(message) && /email/.test(message)) return "duplicate_email";
  return status === 400 || status === 422 ? "validation" : "other";
}
/** `status` is what the portal answers with; `upstream` is the status GHL itself returned, when it answered; `code` the allowlisted reason (issue #355). */
export class GhlError extends Error { constructor(message: string, readonly status = 502, readonly upstream?: number, readonly code?: GhlErrorCode) { super(message); } }

export { isReadOnly };

/** The GHL sync switch as read for this request (issue #329). Any failure, including no database, is a failed read: read-only. */
async function syncRead(): Promise<GhlSyncRead> {
  try { return (await readGhlSync(await db(), Date.now())).read; } catch { return { state: "failed" }; }
}

/** GHL settings (Worker secrets or the encrypted .env, see runtime-env.ts). The token never leaves the server. */
export async function ghlConfig(): Promise<GhlConfig> {
  let token, locationId, contactType, baseUrl, readOnly;
  try { [token, locationId, contactType, baseUrl, readOnly] = await Promise.all([envValue("GHL_PRIVATE_TOKEN"), envValue("GHL_LOCATION_ID"), envValue("REQUIRED_CONTACT_TYPE"), envValue("GHL_API_BASE"), envValue("GHL_READ_ONLY")]); }
  catch { console.error(JSON.stringify({ event: "env_decrypt_failed" })); throw new GhlError("Player data is not configured.", 503); }
  if (!token || !locationId) throw new GhlError("Player data is not configured.", 503);
  // Staging reads the production GHL location: read-only there unless an admin turned the GHL sync switch on and it has not expired (issue #329). One gate decides.
  const environment = await appEnvironment();
  const gate = ghlWriteGate({ environment, readOnlySetting: readOnly, sync: environment === "staging" ? await syncRead() : { state: "absent" }, now: Date.now() });
  return { token, locationId, contactType: (contactType || "Customer").toLowerCase(), baseUrl: localBaseUrl(baseUrl), readOnly: gate.readOnly, stagingWrites: gate.reason === "staging_on" };
}

/** A request that only reads: a GET, or the POST to /contacts/search (GHL's search takes a body, but changes nothing). Everything else writes. */
export const isGhlRead = (method: string, path: string) => { const verb = method.toUpperCase(); return verb === "GET" || verb === "HEAD" || (verb === "POST" && path.split("?")[0] === "/contacts/search"); };

/** Issue #155, item 8: a request path for a log line, without its query (the duplicate search carries an email or a phone number there). */
export const logPath = (path: string) => path.split("?")[0];

/** `retry` false (issue #155): one try only, so the caller can re-check its own conditions before trying again (the WhatsApp tag add). */
async function ghl(config: GhlConfig, path: string, init: RequestInit = {}, failure?: string, retry = true): Promise<unknown> {
  const method = (init.method ?? "GET").toUpperCase();
  if (config.readOnly && !isGhlRead(method, path)) {
    // Staging uses the production location (plan 0055), so a write is not sent: it is logged (method and path only, never the body) and answered with an empty success.
    console.log(JSON.stringify({ event: "ghl_write_skipped", method, path: logPath(path) }));
    return {};
  }
  // Issue #329: staging with the GHL sync switch on writes to the production location, so each write sent is logged (method and path only, never the body).
  if (config.stagingWrites && !isGhlRead(method, path)) console.log(JSON.stringify({ event: "ghl_write_sent_staging", method, path: logPath(path) }));
  const call = config.fetchImpl ?? fetch;
  if (config.once) retry = false;
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await call(`${config.baseUrl ?? BASE}${path}`, { ...init, headers: { Authorization: `Bearer ${config.token}`, Version: VERSION, Accept: "application/json", "Content-Type": "application/json" }, signal: AbortSignal.timeout(10_000) });
    } catch {
      if (retry && attempt < 2) { await new Promise(resolve => setTimeout(resolve, 300 * 2 ** attempt)); continue; }
      throw new GhlError(failure ?? "Player data is unavailable. Try again.", 504);
    }
    if (response.ok) return response.json();
    if (retry && (response.status === 429 || response.status >= 500) && attempt < 2) { await new Promise(resolve => setTimeout(resolve, 400 * 2 ** attempt)); continue; }
    let body: unknown;
    try { body = JSON.parse(await response.text()); } catch { body = undefined; }
    const code = ghlErrorCode(response.status, body);
    console.error(JSON.stringify({ event: "ghl_request_failed", path: logPath(path).replace(/^\/contacts\/(?!search\b)[^/]+/, "/contacts/:id"), status: response.status, code }));
    throw new GhlError(failure ?? "Player data could not be loaded.", response.status === 429 ? 503 : response.status === 404 ? 404 : 502, response.status, code);
  }
}

/**
 * Issue #876: `config` with a clock of its requests. `askedAt()` is the time (ISO) just before the newest HTTP attempt, so after an answer it is that of the attempt that succeeded,
 * never of one GHL refused before (`ghl` waits between its tries, and GHL can change meanwhile).
 */
function timed(config: GhlConfig): { config: GhlConfig; askedAt: () => string } {
  const call = config.fetchImpl ?? fetch;
  let asked = "";
  return { config: { ...config, fetchImpl: (input, init) => { asked = new Date().toISOString(); return call(input, init); } }, askedAt: () => asked };
}

let fieldCache: { at: number; fields: GhlField[] } | undefined;
/** When GHL was asked for each field list (`timed`). */
const listTimes = new WeakMap<readonly GhlField[], string>();
/** The time (ISO) just before GHL was asked for this field list, which is one `getContactFields` answered; undefined for any other. */
export const fieldsReadAt = (fields: readonly GhlField[]) => listTimes.get(fields);
/**
 * Issue #510: a field read in flight, per config. `ghlConfig()` builds a new config for each request, so the dedupe stays inside one request: a request never awaits
 * another request's fetch (on Workers that can get it cancelled as hung). Only the finished list is shared across requests (`fieldCache`).
 */
let inflight = new WeakMap<GhlConfig, Promise<GhlField[]>>();
export function resetFieldCache() { fieldCache = undefined; inflight = new WeakMap(); }

/** Every contact custom field of the location (id, name, key and data type, plan 0084), cached for an hour. */
export async function getContactFields(config: GhlConfig): Promise<GhlField[]> {
  if (fieldCache && Date.now() - fieldCache.at < FIELD_TTL_MS) return fieldCache.fields;
  const pending = inflight.get(config);
  if (pending) return pending;
  const read = (async () => {
    const clock = timed(config), data = await ghl(clock.config, `/locations/${encodeURIComponent(config.locationId)}/customFields?model=contact`) as { customFields?: GhlField[] };
    const fields = (data.customFields ?? []).filter(field => field?.id).map(field => ({ id: field.id, name: field.name, fieldKey: field.fieldKey, dataType: field.dataType }));
    fieldCache = { at: Date.now(), fields }; listTimes.set(fields, clock.askedAt());
    return fields;
  })().finally(() => { if (inflight.get(config) === read) inflight.delete(config); });
  inflight.set(config, read);
  return read;
}

let defsCache: { fields: GhlField[]; defs: FieldDefs } | undefined;
/** The matched player fields. Matching ranks every field per label, so it runs once per cached field list, not once per request (CPU time is limited per request). */
export const getFieldDefs = async (config: GhlConfig): Promise<FieldDefs> => (await getFieldList(config)).defs;
/** GHL's field list, the player fields matched in it, and when GHL was asked for it. */
export type FieldList = { fields: GhlField[]; defs: FieldDefs; fieldsReadAt: string };
export async function getFieldList(config: GhlConfig): Promise<FieldList> {
  const fields = await getContactFields(config);
  if (defsCache?.fields !== fields) defsCache = { fields, defs: matchFieldDefs(fields) };
  return { fields, defs: defsCache.defs, fieldsReadAt: listTimes.get(fields)! };
}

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

const INCOMPLETE = "GHL returned an incomplete list of players, so nothing was used. Reload the page and try again.";
/** An incomplete read (see searchComplete): a 503 with the INCOMPLETE message, its own class so the nightly sync can tell it apart from other GHL errors. */
export class GhlIncompleteError extends GhlError { constructor() { super(INCOMPLETE, 503); } }

/**
 * Every contact the search returns, read in pages of 100 with a stable sort and deduplicated by id (plan 0083, decision 10). Refuses the whole read (503)
 * when the distinct ids are fewer than GHL's total: a page that slipped, or more than 10 pages. Never a partial answer. `readAt` gets, by contact id, the time just before
 * GHL was asked for the page that contact came on (`timed`).
 */
async function searchComplete(config: GhlConfig, filters: GhlFilter[], q?: string, readAt = new Map<string, string>()): Promise<GhlContact[]> {
  const found = new Map<string, GhlContact>(), clock = timed(config);
  let read = 0, total = 0;
  for (let page = 1; page <= ALL_MAX_PAGES; page++) {
    const result = await searchPage(clock.config, filters, page, ALL_PAGE_SIZE, q, STABLE_SORT);
    // A page without a usable total can't prove the read is complete (it would stop after page 1), so the whole read is refused.
    if (!result.totalKnown) { console.error(JSON.stringify({ event: "ghl_read_no_total", page })); throw new GhlIncompleteError(); }
    total = result.total; read += result.contacts.length;
    for (const contact of result.contacts) if (contact?.id && !found.has(contact.id)) { found.set(contact.id, contact); readAt.set(contact.id, clock.askedAt()); }
    if (result.contacts.length < ALL_PAGE_SIZE || read >= total) break;
  }
  if (found.size < total) {
    console.error(JSON.stringify({ event: "ghl_read_incomplete", distinct: found.size, total }));
    throw new GhlIncompleteError();
  }
  return [...found.values()];
}

/** Every contact of the player type, whatever its tags, with the matched fields and the field list (the manual import, plan 0083; the copy, plan 0084). `readAt`: see `searchComplete`. Read only. */
export async function readPlayerContacts(config: GhlConfig): Promise<FieldList & { contacts: GhlContact[]; readAt: ReadonlyMap<string, string> }> {
  const list = await getFieldList(config), readAt = new Map<string, string>();
  const contacts = await searchComplete(config, [{ field: "type", operator: "eq", value: config.contactType }], undefined, readAt);
  // GHL's type filter is not trusted alone, as in searchPlayersByEmail: another type would become a player whose detail page refuses it.
  return { contacts: contacts.filter(contact => (contact.type ?? "").toLowerCase() === config.contactType), ...list, readAt };
}

/**
 * Player-type contacts whose email is exactly this one (import by email, plan 0083 decision 14). GHL's query is fuzzy, so every page is read and the rows are kept
 * only when the lowercased email matches and the type, when present, is the player type. Read only.
 */
export async function searchPlayersByEmail(config: GhlConfig, email: string): Promise<GhlContact[]> {
  const wanted = email.trim().toLowerCase();
  const contacts = await searchComplete(config, [{ field: "type", operator: "eq", value: config.contactType }], wanted);
  return contacts.filter(contact => (contact.email ?? "").trim().toLowerCase() === wanted && (contact.type ?? "").toLowerCase() === config.contactType);
}

const WRITE_FAILED = "The player could not be updated. Try again.";

/** One contact as GHL answered it. `readAt`: the time just before GHL was asked (`timed`), so nothing GHL got later can be taken for part of it. */
export type GhlRead = FieldList & { contact: GhlContact; readAt: string };

/**
 * One contact with the matched fields, or undefined when GHL has no such contact or it is not of the required contact type. Read only.
 * `badRequestIsMissing`: GHL answers 400 (not 404) for a contact ID it does not know; the detail read treats that as not found too.
 */
async function playerContact(config: GhlConfig, contactId: string, badRequestIsMissing = false): Promise<GhlRead | undefined> {
  const list = await getFieldList(config), clock = timed(config);
  let data: { contact?: GhlContact };
  try { data = await ghl(clock.config, `/contacts/${encodeURIComponent(contactId)}`, {}, "The player could not be loaded.") as { contact?: GhlContact }; }
  catch (error) { if (error instanceof GhlError && (error.status === 404 || (badRequestIsMissing && error.upstream === 400))) return undefined; throw error; }
  const contact = data.contact;
  if (!contact || (contact.type ?? "").toLowerCase() !== config.contactType) return undefined;
  return { contact, ...list, readAt: clock.askedAt() };
}

/** One contact of the player type as GHL returns it, with the matched fields and the field list; undefined when missing or of another type (GHL's 400 counts as missing). Read only. */
export const getPlayerContact = (config: GhlConfig, contactId: string) => playerContact(config, contactId, true);

/**
 * One player's GHL profile for the Player Detail page (plan 0068), or undefined when GHL has no such player of the required contact type. Two reads (the cached field
 * list and the contact); never a write. It has no `list`: the player's status comes from D1 only (plan 0083).
 */
export async function getPlayer(config: GhlConfig, contactId: string): Promise<GhlPlayerDetail | undefined> {
  const found = await playerContact(config, contactId, true);
  return found && mapPlayerDetail(found.contact, found.defs);
}

/** Add or remove tags on one contact. Repeating the call is harmless. `retry` false: one try (issue #155, the WhatsApp tag add re-checks its link before every try). */
export async function updateTags(config: GhlConfig, contactId: string, method: "add" | "remove", tags: string[], options: { retry?: boolean } = {}) {
  if (!tags.length) return;
  await ghl(config, `/contacts/${encodeURIComponent(contactId)}/tags`, { method: method === "add" ? "POST" : "DELETE", body: JSON.stringify({ tags }) }, WRITE_FAILED, options.retry ?? true);
}

/**
 * Issue #155: the email and primary phone of one contact of any type, to check a WhatsApp goes to the right person. Undefined when GHL has no such contact (404, or its 400 for an
 * unknown ID). Read only. The values never leave the server and are never logged.
 */
export async function getContactIdentity(config: GhlConfig, contactId: string): Promise<{ email: string; phone: string } | undefined> {
  let data: { contact?: { id?: string; email?: string | null; phone?: string | null } };
  try { data = await ghl(config, `/contacts/${encodeURIComponent(contactId)}`, {}, "The contact could not be loaded.") as typeof data; }
  catch (error) { if (error instanceof GhlError && (error.status === 404 || error.upstream === 400)) return undefined; throw error; }
  return data.contact?.id ? { email: data.contact.email ?? "", phone: data.contact.phone ?? "" } : undefined;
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
  /** Issue #696 (Assign): the contact type, and the Owner (a GHL user's ID). Each goes in a request of its own (src/server/video-ghl-writes.ts). */
  type?: string; assignedTo?: string;
};

/**
 * The contact of this location with exactly this email, or undefined when there is none (GHL's duplicate search). Used before any approval write, so
 * the portal decides between update and create itself rather than trusting the location's duplicate rule (which may merge on phone).
 * A token without contact read access is reported as a configuration problem (503), not as "no such contact".
 */
export const findContactByEmail = (config: GhlConfig, email: string) => findDuplicate(config, "email", email);

/** The contact of this location with exactly this phone number (E.164, for example +12025550147), or undefined. Same rules as `findContactByEmail` (issue #83). */
export const findContactByPhone = (config: GhlConfig, phone: string) => findDuplicate(config, "number", phone);

async function findDuplicate(config: GhlConfig, key: "email" | "number", value: string): Promise<{ id: string } | undefined> {
  const query = new URLSearchParams({ locationId: config.locationId, [key]: value });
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

/** The Edit player modal's save (Player Detail): only the changed standard and custom fields. A null date of birth clears it. */
export async function updatePlayerContact(config: GhlConfig, contactId: string, update: GhlContactUpdate) {
  await ghl(config, `/contacts/${encodeURIComponent(contactId)}`, { method: "PUT", body: JSON.stringify(update) }, "GHL could not be updated, so nothing was saved. Try again.");
}

const USERS_TTL_MS = 5 * 60 * 1000;
let usersCache: { at: number; locationId: string; users: GhlUser[] } | undefined;
export function resetUsersCache() { usersCache = undefined; }
/**
 * Issue #696: the users of the GHL location (id, email and, for the admin's GHL user list of issue #724, name; nothing else leaves GHL's answer), cached for 5 minutes in this Worker so a run of Assigns reads the list once.
 * A read, so it goes through the write gate. Needs the token's users.readonly scope: without it the answer is a GhlError (401 or 403) and the job retries.
 */
export async function getLocationUsers(config: GhlConfig): Promise<GhlUser[]> {
  if (usersCache && usersCache.locationId === config.locationId && Date.now() - usersCache.at < USERS_TTL_MS) return usersCache.users;
  const data = await ghl(config, `/users/?locationId=${encodeURIComponent(config.locationId)}`, {}, "The GHL users could not be loaded.") as { users?: { id?: string; email?: string; name?: string; firstName?: string; lastName?: string }[] };
  const users = (data.users ?? []).flatMap(user => (user?.id ? [{ id: user.id, email: user.email ?? "", name: user.name?.trim() || [user.firstName, user.lastName].filter(Boolean).join(" ").trim() }] : []));
  usersCache = { at: Date.now(), locationId: config.locationId, users };
  return users;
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

/**
 * Issue #173 (5.1): contacts whose phone matches a WhatsApp number typed in the lead search, at most `limit`, reduced to id, email and names. Any contact type: a lead is not a
 * player yet. Only contacts whose phone digits end with the typed digits are kept (GHL's query is fuzzy). Read-only.
 */
export async function searchContactsByPhone(config: GhlConfig, phone: string, limit = 5): Promise<ContactMatchSummary[]> {
  const digits = phone.replace(/\D/g, "");
  const result = await searchPage(config, [], 1, Math.max(limit * 4, 20), digits);
  return result.contacts.filter(contact => (contact.phone ?? "").replace(/\D/g, "").endsWith(digits)).slice(0, limit)
    .map(contact => ({ id: contact.id, email: contact.email ?? "", firstName: contact.firstName ?? "", lastName: contact.lastName ?? "" }));
}

/**
 * Issue #155 (part B): the IDs of every contact, of any type, whose primary phone has exactly these digits. Every page of GHL's fuzzy search is read (`searchComplete`: an
 * incomplete read throws, never a partial answer), then only exact digit matches are kept. Read only. The phone is never logged.
 */
export async function contactIdsByExactPhone(config: GhlConfig, phone: string): Promise<string[]> {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return [];
  const contacts = await searchComplete(config, [], digits);
  return contacts.filter(contact => (contact.phone ?? "").replace(/\D/g, "") === digits).map(contact => contact.id);
}

/** Issue #173 (5.1): one contact of any type (a lead), with the location's field list, for the registration prefill; undefined when GHL has no such contact. Read only. */
export async function getLeadContact(config: GhlConfig, contactId: string): Promise<{ contact: GhlContact & { country?: string }; fields: GhlField[] } | undefined> {
  const fields = await getContactFields(config);
  let data: { contact?: GhlContact & { country?: string } };
  try { data = await ghl(config, `/contacts/${encodeURIComponent(contactId)}`, {}, "The lead could not be loaded.") as typeof data; }
  catch (error) { if (error instanceof GhlError && (error.status === 404 || error.upstream === 400)) return undefined; throw error; }
  return data.contact?.id ? { contact: data.contact, fields } : undefined;
}

/** One form submission as GHL stored it. `others` holds the submitted values, the custom fields by their field ID. A later submission changes the contact, never this. */
export type FormSubmission = { id?: string; formId?: string; contactId?: string; createdAt?: string; email?: unknown; others?: Record<string, unknown> };
const SUBMISSION_PAGE = 100, SUBMISSION_PAGES = 10;
/**
 * Issue #795: the contact's submissions of one form between two days (YYYY-MM-DD, both included), from every page. Past the page cap it fails: a part of the list must not pass for
 * all of it. Read only; the token needs the `forms.readonly` scope.
 */
export async function getContactSubmissions(config: GhlConfig, { contactId, formId, from, to }: { contactId: string; formId: string; from: string; to: string }): Promise<FormSubmission[]> {
  const found: FormSubmission[] = [];
  for (let page = 1; page <= SUBMISSION_PAGES; page++) {
    const query = new URLSearchParams({ locationId: config.locationId, formId, q: contactId, startAt: from, endAt: to, page: String(page), limit: String(SUBMISSION_PAGE) });
    const { submissions = [], meta } = await ghl(config, `/forms/submissions?${query}`, {}, "The form submissions could not be loaded.") as { submissions?: FormSubmission[]; meta?: { nextPage?: number | null } };
    found.push(...submissions);
    if (!meta?.nextPage && submissions.length < SUBMISSION_PAGE) return found.filter(submission => submission.contactId === contactId && submission.formId === formId);
  }
  throw new GhlError("This contact has too many form submissions to read.", 503);
}
