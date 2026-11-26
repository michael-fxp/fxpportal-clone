import { mapPlayer } from "@/lib/players";
import { PARTNER_NAME_MAX, PLAYER_PARTNERS_MAX, partnerCreateSchema, partnerDiff, partnerUpdateSchema, playerPartnersSchema } from "@/lib/partners";
import type { Partner, PartnerImportReport, PartnerImportState, PartnerRef } from "@/lib/partners";
import { GhlError, readPlayerContacts } from "./ghl";
import type { GhlConfig } from "./ghl";
import { gate } from "./journey-admin";
import { CONTACT_ID } from "./own-contact";

/**
 * Issue #140: partners and the players each one is assigned to, in D1 (migration 0071, owner decision 25 Nov 2026). The portal never writes partners to GHL:
 * the GHL "Partner Access" values are imported once (`importPartners`), read only. Admins only (`partners.manage`, issue #274), through the admin tables' `gate`
 * (active admin, password changed; writes same origin). Every change writes an audit_events row (who, when). Logs carry an event name only.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const ID = /^[A-Za-z0-9-]{1,64}$/;
type Actor = Parameters<typeof gate>[1];
export type PartnerDeps = { database: D1Database; now?: () => number; newId?: () => string; config?: () => Promise<GhlConfig> };
const stamp = (deps: PartnerDeps) => new Date((deps.now ?? Date.now)()).toISOString();
const newId = (deps: PartnerDeps) => (deps.newId ?? (() => crypto.randomUUID()))();
const firstIssue = (issues: readonly { message: string }[]) => issues[0]?.message ?? "Invalid request.";
const body = (request: Request) => request.json().catch(() => undefined);

/** One audit row; audit_events is keyed by account, so the admin is actor and affected account and the subject goes in the metadata (as player-edit.ts). */
const audit = (database: D1Database, actorId: string, action: string, metadata: Record<string, unknown>, at: string) =>
  database.prepare("INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), actorId, action, actorId, JSON.stringify(metadata), at);

type PartnerRow = { id: string; name: string; account_id: string | null; archived_at: string | null; updated_at: string; players: number };
const toPartner = (row: PartnerRow): Partner => ({ id: row.id, name: row.name, archived: row.archived_at !== null, players: row.players, accountId: row.account_id, updatedAt: row.updated_at });

/** Every partner (active and archived) with its number of players, by name. The Partners page, the pickers and the filter read it. */
export async function listPartners(database: D1Database): Promise<Partner[]> {
  const { results } = await database.prepare(`SELECT p.id, p.name, p.account_id, p.archived_at, p.updated_at, (SELECT count(*) FROM player_partners pp WHERE pp.partner_id = p.id) AS players
      FROM partners p ORDER BY p.name, p.id`).all<PartnerRow>();
  return results.map(toPartner);
}

/**
 * The partners of each player, by contact id, names sorted. Every assignment is read whole (a few hundred rows) and filtered in memory, so a page of 100 ids never
 * becomes an IN list over D1's parameter limit. `contactIds` limits the answer; without it every player is in it.
 */
export async function partnersByPlayer(database: D1Database, contactIds?: readonly string[]): Promise<Map<string, PartnerRef[]>> {
  const { results } = await database.prepare(`SELECT pp.contact_id, p.id, p.name, p.archived_at FROM player_partners pp JOIN partners p ON p.id = pp.partner_id ORDER BY p.name, p.id`)
    .all<{ contact_id: string; id: string; name: string; archived_at: string | null }>();
  const wanted = contactIds && new Set(contactIds), out = new Map<string, PartnerRef[]>();
  for (const row of results) {
    if (wanted && !wanted.has(row.contact_id)) continue;
    const list = out.get(row.contact_id) ?? [];
    list.push({ id: row.id, name: row.name, archived: row.archived_at !== null });
    out.set(row.contact_id, list);
  }
  return out;
}

/** One player's partners (Player Detail and the picker). */
export const playerPartners = async (database: D1Database, contactId: string): Promise<PartnerRef[]> => (await partnersByPlayer(database, [contactId])).get(contactId) ?? [];

class PartnerError extends Error { constructor(message: string, readonly status: number) { super(message); } }

/** Adds a partner (active). A name already used (ignoring case), archived or not, is refused (409), so the import and the filter never see two partners with one name. */
export async function createPartner(deps: PartnerDeps, actorId: string, input: unknown): Promise<Partner> {
  const parsed = partnerCreateSchema.safeParse(input);
  if (!parsed.success) throw new PartnerError(firstIssue(parsed.error.issues), 400);
  const id = newId(deps), at = stamp(deps), name = parsed.data.name;
  if (await deps.database.prepare("SELECT 1 FROM partners WHERE name = ? COLLATE NOCASE").bind(name).first()) throw new PartnerError("A partner with this name already exists.", 409);
  await deps.database.batch([
    deps.database.prepare("INSERT INTO partners (id, name, created_at, created_by, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)").bind(id, name, at, actorId, at, actorId),
    audit(deps.database, actorId, "partner.created", { partnerId: id, name }, at),
  ]);
  return { id, name, archived: false, players: 0, accountId: null, updatedAt: at };
}

/** Renames a partner, or archives or restores it. Archiving keeps its players; it is only hidden from new assignments. */
export async function updatePartner(deps: PartnerDeps, actorId: string, id: string, input: unknown): Promise<void> {
  if (!ID.test(id)) throw new PartnerError("Partner not found.", 404);
  const parsed = partnerUpdateSchema.safeParse(input);
  if (!parsed.success) throw new PartnerError(firstIssue(parsed.error.issues), 400);
  const current = await deps.database.prepare("SELECT name, archived_at FROM partners WHERE id = ?").bind(id).first<{ name: string; archived_at: string | null }>();
  if (!current) throw new PartnerError("Partner not found.", 404);
  const { name = current.name, archived = current.archived_at !== null } = parsed.data, at = stamp(deps);
  if (name !== current.name && await deps.database.prepare("SELECT 1 FROM partners WHERE name = ? COLLATE NOCASE AND id <> ?").bind(name, id).first()) throw new PartnerError("A partner with this name already exists.", 409);
  const archivedAt = archived ? (current.archived_at ?? at) : null;
  const changes: Record<string, unknown> = {};
  if (name !== current.name) changes.name = { from: current.name, to: name };
  if (archived !== (current.archived_at !== null)) changes.archived = archived;
  if (!Object.keys(changes).length) return;
  await deps.database.batch([
    deps.database.prepare("UPDATE partners SET name = ?, archived_at = ?, updated_at = ?, updated_by = ? WHERE id = ?").bind(name, archivedAt, at, actorId, id),
    audit(deps.database, actorId, "partner.updated", { partnerId: id, ...changes }, at),
  ]);
}

/**
 * Replaces a player's partners with `partnerIds` (at most 30, no duplicates). A new pick must be an active partner; an archived partner the player already has may
 * stay. Writes the added and removed rows and one `player.edited` audit row listing "Partners" (with the names added and removed), so Player Detail's history shows
 * it. No change, no write. D1 only; GHL is never written.
 */
export async function setPlayerPartners(deps: PartnerDeps, actorId: string, contactId: string, input: unknown): Promise<PartnerRef[]> {
  if (!CONTACT_ID.test(contactId)) throw new PartnerError("Player not found.", 404);
  const parsed = playerPartnersSchema.safeParse(input);
  if (!parsed.success) throw new PartnerError(firstIssue(parsed.error.issues), 400);
  const { database } = deps;
  if (!(await database.prepare("SELECT 1 FROM player_contacts WHERE contact_id = ?").bind(contactId).first())) throw new PartnerError("Player not found.", 404);
  const wanted = parsed.data.partnerIds, before = (await playerPartners(database, contactId)).map(partner => partner.id);
  const known = new Map((await listPartners(database)).map(partner => [partner.id, partner]));
  for (const id of wanted) {
    const partner = known.get(id);
    if (!partner) throw new PartnerError("Unknown partner.", 400);
    if (partner.archived && !before.includes(id)) throw new PartnerError(`${partner.name} is archived. Restore it on the Partners page first.`, 400);
  }
  const { added, removed } = partnerDiff(before, wanted), at = stamp(deps);
  if (added.length || removed.length) {
    const nameOf = (id: string) => known.get(id)?.name ?? id;
    await database.batch([
      ...removed.map(id => database.prepare("DELETE FROM player_partners WHERE contact_id = ? AND partner_id = ?").bind(contactId, id)),
      ...added.map(id => database.prepare("INSERT INTO player_partners (contact_id, partner_id, assigned_by, assigned_at) VALUES (?, ?, ?, ?)").bind(contactId, id, actorId, at)),
      audit(database, actorId, "player.edited", { contactId, fields: ["Partners"], added: added.map(nameOf), removed: removed.map(nameOf) }, at),
    ]);
  }
  return playerPartners(database, contactId);
}

/** Whether the one-time GHL import ran, and what it added. */
export async function importState(database: D1Database): Promise<PartnerImportState> {
  const row = await database.prepare("SELECT imported_at, imported_by, partners_added, links_added FROM partner_import WHERE id = 1")
    .first<{ imported_at: string; imported_by: string; partners_added: number; links_added: number }>();
  return row ? { importedAt: row.imported_at, importedBy: row.imported_by, partnersAdded: row.partners_added, linksAdded: row.links_added } : null;
}

export const IMPORT_DONE = "The partners were already imported from GHL. Manage them here from now on.";

/**
 * The one-time import of the GHL "Partner Access" values (owner decision: read only). Reads every player-type contact through the GHL client (only GET and the
 * contact search, never a write), takes each contact's partner names as the Players list did (`mapPlayer`), adds each name not in `partners` yet and assigns it
 * to the player when the player has a `player_contacts` row. A name over 80 characters, or past a player's 30th, is skipped and counted; a contact with partners
 * and no player row is counted as unlinked. Runs once: the `partner_import` row is written in the same batch, so a second run (or a race) adds nothing (409).
 * Names and links already in D1 are kept, never duplicated.
 */
export async function importPartners(config: GhlConfig, deps: PartnerDeps, actorId: string): Promise<PartnerImportReport> {
  const { database } = deps;
  if (await importState(database)) throw new PartnerError(IMPORT_DONE, 409);
  let read: Awaited<ReturnType<typeof readPlayerContacts>>;
  try { read = await readPlayerContacts(config); } catch (error) {
    // GHL refused the token: say so plainly, as the player import does.
    if (error instanceof GhlError && (error.upstream === 401 || error.upstream === 403)) throw new PartnerError("GHL refused the request. Check the GHL connection, then try again.", 503);
    throw error;
  }
  const players = new Set((await database.prepare("SELECT contact_id FROM player_contacts").all<{ contact_id: string }>()).results.map(row => row.contact_id));
  const byName = new Map((await database.prepare("SELECT id, name FROM partners").all<{ id: string; name: string }>()).results.map(row => [row.name.toLowerCase(), row.id]));
  const links = new Set((await database.prepare("SELECT contact_id, partner_id FROM player_partners").all<{ contact_id: string; partner_id: string }>()).results.map(row => `${row.contact_id}\u0000${row.partner_id}`));
  const at = stamp(deps), newPartners: { id: string; name: string }[] = [], newLinks: { contactId: string; partnerId: string }[] = [], seen = new Set<string>();
  let unlinked = 0, skipped = 0;
  for (const contact of read.contacts) {
    const names = [...new Set(mapPlayer(contact, read.defs).partners.map(name => name.trim()).filter(Boolean))];
    if (!names.length) continue;
    if (!players.has(contact.id)) { unlinked++; continue; }
    let onPlayer = [...links].filter(key => key.startsWith(`${contact.id}\u0000`)).length;
    for (const name of names) {
      if (name.length > PARTNER_NAME_MAX || onPlayer >= PLAYER_PARTNERS_MAX) { skipped++; continue; }
      seen.add(name.toLowerCase());
      // Names are unique ignoring case (migration 0071), so "club a" in GHL is the partner "Club A".
      let partnerId = byName.get(name.toLowerCase());
      if (!partnerId) { partnerId = newId(deps); byName.set(name.toLowerCase(), partnerId); newPartners.push({ id: partnerId, name }); }
      const key = `${contact.id}\u0000${partnerId}`;
      if (links.has(key)) continue;
      links.add(key); onPlayer++; newLinks.push({ contactId: contact.id, partnerId });
    }
  }
  const report: PartnerImportReport = { partnersAdded: newPartners.length, linksAdded: newLinks.length, partnersSeen: seen.size, unlinked, skipped };
  try {
    await database.batch([
      database.prepare("INSERT INTO partner_import (id, imported_at, imported_by, partners_added, links_added) VALUES (1, ?, ?, ?, ?)").bind(at, actorId, report.partnersAdded, report.linksAdded),
      ...newPartners.map(partner => database.prepare("INSERT INTO partners (id, name, created_at, created_by, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)").bind(partner.id, partner.name, at, actorId, at, actorId)),
      ...newLinks.map(link => database.prepare("INSERT INTO player_partners (contact_id, partner_id, assigned_by, assigned_at) VALUES (?, ?, ?, ?)").bind(link.contactId, link.partnerId, actorId, at)),
      audit(database, actorId, "partners.import", report, at),
    ]);
  } catch (error) {
    // Another admin ran the import at the same moment: their batch holds the row, this one wrote nothing.
    if (await importState(database)) throw new PartnerError(IMPORT_DONE, 409);
    throw error;
  }
  return report;
}

/** The answer for a failure: a known error with its message and status, anything else logged by event name and answered generically. */
function failure(error: unknown, event: string, fallback: string): Response {
  if (error instanceof PartnerError || error instanceof GhlError) return json({ error: error.message }, error.status);
  log(event);
  return json({ error: fallback }, 500);
}

/** GET /api/partners: every partner and the import state. POST: add one (`{ name }`). */
export async function partnersRoute(request: Request, deps: PartnerDeps, user: Actor): Promise<Response> {
  try {
    const denial = gate(request, user, "partners.manage");
    if (denial) return denial;
    if (request.method === "POST") return json({ partner: await createPartner(deps, user!.id, await body(request)) }, 201);
    const [partners, imported] = await Promise.all([listPartners(deps.database), importState(deps.database)]);
    return json({ partners, imported });
  } catch (error) { return failure(error, "partners_route_failed", "The partners could not be saved. Try again."); }
}

/** PATCH /api/partners/[id]: `{ name?, archived? }`. There is no delete. */
export async function partnerRoute(request: Request, deps: PartnerDeps, user: Actor, id: string): Promise<Response> {
  try {
    const denial = gate(request, user, "partners.manage");
    if (denial) return denial;
    await updatePartner(deps, user!.id, id, await body(request));
    return json({ ok: true });
  } catch (error) { return failure(error, "partner_route_failed", "The partner could not be saved. Try again."); }
}

/** GET /api/players/[id]/partners: the player's partners and every partner (for the picker). PUT `{ partnerIds }`: replaces them. */
export async function playerPartnersRoute(request: Request, deps: PartnerDeps, user: Actor, contactId: string): Promise<Response> {
  try {
    const denial = gate(request, user, "partners.manage");
    if (denial) return denial;
    if (request.method === "PUT") return json({ partners: await setPlayerPartners(deps, user!.id, contactId, await body(request)) });
    if (!CONTACT_ID.test(contactId)) return json({ error: "Player not found." }, 404);
    const [partners, all] = await Promise.all([playerPartners(deps.database, contactId), listPartners(deps.database)]);
    return json({ partners, all });
  } catch (error) { return failure(error, "player_partners_route_failed", "The partners could not be saved. Try again."); }
}

/** POST /api/partners/import: the one-time read-only GHL import. */
export async function partnerImportRoute(request: Request, deps: PartnerDeps, user: Actor): Promise<Response> {
  try {
    const denial = gate(request, user, "partners.manage");
    if (denial) return denial;
    if (!deps.config) return json({ error: "GHL is not configured." }, 503);
    return json({ report: await importPartners(await deps.config(), deps, user!.id), imported: await importState(deps.database) });
  } catch (error) { return failure(error, "partner_import_failed", "The partners could not be imported. Try again."); }
}
