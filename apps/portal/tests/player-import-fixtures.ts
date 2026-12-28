import { readPlayerContacts, resetFieldCache } from "../src/server/ghl";
import { importContact } from "../src/lib/player-import";
import type { PlayerStatus } from "../src/lib/player-import";
import { writeSeed } from "../src/server/player-import";
import type { AccountDeps } from "../src/server/player-accounts";
import type { GhlConfig } from "../src/server/ghl";
import { openPortalDb, sessionCookieFor } from "./portal-db";

/*
 * Shared by the import tests (plan 0083): a fake GHL that pages the contact search like the live API, a local D1 with an admin, and route requests.
 * Names are made up; nothing leaves the process.
 */
export const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9";
const CONTEXT = Symbol.for("__cloudflare-context__");
export const FIELDS = [{ id: "ps", name: "Program Status" }, { id: "pp", name: "Primary Position" }, { id: "cv", name: "Approved CV Link" }];

export type FakeContact = { id: string; type: string; firstName: string; lastName: string; email: string; tags: string[]; customFields: { id: string; value: unknown }[]; dateOfBirth?: string };
/** A player-type contact. `ps` is its Program Status; `type` defaults to the player type (customer). */
export const person = (id: string, first: string, last: string, options: { tags?: string[]; ps?: string; type?: string; email?: string; position?: string } = {}): FakeContact => ({
  id, type: options.type ?? "customer", firstName: first, lastName: last, email: options.email ?? `${id}@example.test`, tags: options.tags ?? [],
  customFields: [...(options.ps ? [{ id: "ps", value: options.ps }] : []), { id: "pp", value: options.position ?? "ST" }],
});
export const ACTIVE = ["pro_pathway", "shortlist_completed"], ONBOARDING = ["pro_pathway"], COMPLETED = ["program_completed"];

export type Call = { method: string; path: string; body?: Record<string, unknown> };
/**
 * GHL as the import sees it. `contacts` is the location; `pages` may replace what a search page returns (to drop or repeat a contact) and `total` what GHL reports.
 * `fail` answers that status to every request; `failSearch` to the contact search only; `failWrite` to a contact update (PUT) only. `fields` replaces the field list (FIELDS)
 * the location answers (plan 0084).
 */
export type FakeGhl = { contacts: FakeContact[]; calls: Call[]; pages?: (page: number, rows: FakeContact[]) => FakeContact[]; total?: number; omitTotal?: boolean; fail?: number; failSearch?: number; failWrite?: number; fields?: { id: string; name: string; fieldKey?: string; dataType?: string }[] };
export const fakeGhl = (contacts: FakeContact[] = []): FakeGhl => ({ contacts, calls: [] });

export function ghlFetch(state: FakeGhl, base = STUB) {
  return (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith(base)) throw new Error("Network is off in tests.");
    const path = url.slice(base.length), method = init?.method ?? "GET", body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    state.calls.push({ method, path, body });
    if (state.fail) return new Response("upstream says no", { status: state.fail });
    if (path.startsWith("/locations/")) return Response.json({ customFields: state.fields ?? FIELDS });
    if (path.startsWith("/contacts/search/duplicate")) {
      const email = (new URL(url).searchParams.get("email") ?? "").toLowerCase();
      const found = state.contacts.find(contact => contact.email.toLowerCase() === email);
      return Response.json({ contact: found ? { id: found.id } : null });
    }
    if (path === "/contacts/search" && method === "POST") {
      if (state.failSearch) return new Response("upstream says no", { status: state.failSearch });
      const { page, pageLimit, query, filters } = body as { page: number; pageLimit: number; query?: string; filters: { field: string; value?: string }[] };
      const type = filters.find(filter => filter.field === "type")?.value, q = query?.toLowerCase();
      const matches = state.contacts.filter(contact => contact.type === type && (!q || contact.email.toLowerCase().includes(q.split("@")[0]) || contact.email.toLowerCase().includes(q)));
      const rows = matches.slice((page - 1) * pageLimit, page * pageLimit);
      return Response.json(state.omitTotal ? { contacts: state.pages ? state.pages(page, rows) : rows } : { contacts: state.pages ? state.pages(page, rows) : rows, total: state.total ?? matches.length });
    }
    if (method === "GET" && path.startsWith("/contacts/")) {
      const found = state.contacts.find(contact => path === `/contacts/${encodeURIComponent(contact.id)}`);
      return found ? Response.json({ contact: found }) : new Response("unknown", { status: 400 });
    }
    if (method === "PUT" && path.startsWith("/contacts/")) {
      if (state.failWrite) return new Response("upstream says no", { status: state.failWrite });
      // The Edit player save: standard fields replace, custom fields by id (`field_value`), the others kept.
      const found = state.contacts.find(contact => path === `/contacts/${encodeURIComponent(contact.id)}`);
      if (!found) return new Response("unknown", { status: 400 });
      const { customFields = [], ...standard } = body as { customFields?: { id: string; field_value: unknown }[] } & Record<string, unknown>;
      Object.assign(found, standard);
      for (const entry of customFields) { const at = found.customFields.findIndex(field => field.id === entry.id); if (at >= 0) found.customFields[at] = { id: entry.id, value: entry.field_value }; else found.customFields.push({ id: entry.id, value: entry.field_value }); }
      return Response.json({ contact: found });
    }
    return new Response("refused", { status: 405 });
  }) as typeof fetch;
}

/** A config for calling the services directly (no route): GHL is the fake. */
export const configFor = (state: FakeGhl): GhlConfig => ({ token: "t", locationId: "loc", contactType: "customer", baseUrl: STUB, fetchImpl: ghlFetch(state) });

/** A fresh local D1 with every migration and one admin `admin-1` (and a staff account `staff-1`). */
export async function importWorld() {
  resetFieldCache();
  const world = await openPortalDb();
  for (const [id, role] of [["admin-1", "admin"], ["staff-1", "staff"]]) {
    await world.database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,'active',1,NULL,0,0)")
      .bind(id, `${id} name`, `${id}@example.test`, role).run();
  }
  return world;
}

/** Runs a route handler with the Worker bindings it reads: this database, the stub GHL address, and `env` on top. `waits` collects the work handed to `ctx.waitUntil`. */
export async function withBindings<T>(database: D1Database, files: R2Bucket, run: () => Promise<T>, env: Record<string, unknown> = {}, waits?: Promise<unknown>[]) {
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env: { DB: database, PORTAL_FILES: files, APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", REQUIRED_CONTACT_TYPE: "customer", GHL_API_BASE: STUB, ...env }, cf: {}, ctx: { waitUntil: (work: Promise<unknown>) => { waits?.push(work); }, passThroughOnException: () => undefined } };
  try { return await run(); } finally { global[CONTEXT] = previous; }
}

export const cookieFor = (database: D1Database, userId: string) => sessionCookieFor(database, userId);
/** A JSON request to a route, same origin unless `origin` says otherwise. */
export const routeRequest = (path: string, body: unknown, cookie = "", method = "POST", origin = ORIGIN) =>
  new Request(`${ORIGIN}${path}`, { method, headers: { host: "portal.test", origin, "content-type": "application/json", ...(cookie ? { cookie } : {}) }, ...(method === "GET" ? {} : { body: JSON.stringify(body) }) });

export const count = async (database: D1Database, sql: string) => Number((await database.prepare(`SELECT count(*) n FROM ${sql}`).first<{ n: number }>())?.n ?? 0);
export const statuses = async (database: D1Database) => Object.fromEntries((await database.prepare("SELECT contact_id, status FROM player_contacts ORDER BY contact_id").all<{ contact_id: string; status: string }>()).results.map(row => [row.contact_id, row.status]));
export const openPauses = async (database: D1Database) => Object.fromEntries((await database.prepare("SELECT contact_id, reason FROM player_pause WHERE resumed_at IS NULL ORDER BY contact_id").all<{ contact_id: string; reason: string }>()).results.map(row => [row.contact_id, row.reason]));
export const audits = async (database: D1Database, action: string) => (await database.prepare("SELECT actor_user_id, affected_user_id, metadata_json FROM audit_events WHERE action = ? ORDER BY created_at, rowid").bind(action).all<{ actor_user_id: string; affected_user_id: string; metadata_json: string }>()).results.map(row => ({ ...row, metadata: JSON.parse(row.metadata_json) as Record<string, unknown> }));
/** A portal pause opened before the import, as a status action leaves it. */
export const portalPause = (database: D1Database, contactId: string, reason = "Injured") => database.prepare("INSERT INTO player_pause(id,contact_id,reason,actor_user_id) VALUES (?,?,?,'admin-1')").bind(crypto.randomUUID(), contactId, reason).run();

/**
 * Issue #532: seeds players for tests that need them in D1, with the copy and list built from the fake GHL contacts (as the seed builds them from Sheet1), through the
 * seed's own write (`writeSeed`): the marker, the rows, pauses, the audit row, player numbers, `ghl_fields` and, with `accounts`, the invited accounts.
 */
export async function seedPlayers(config: GhlConfig, database: D1Database, actor: { id: string }, newRows: { contactId: string; status: PlayerStatus; vslOnly?: boolean }[], accounts?: AccountDeps) {
  const { contacts, defs, fields } = await readPlayerContacts(config), byId = new Map(contacts.map(contact => [contact.id, importContact(contact, defs, fields)]));
  return writeSeed(database, actor, newRows.map(row => ({ contact: byId.get(row.contactId)!, status: row.status, vslOnly: !!row.vslOnly })), { fields, accounts });
}
