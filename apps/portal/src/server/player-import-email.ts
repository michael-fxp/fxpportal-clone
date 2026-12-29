import { migratedLiveSql } from "@/lib/player-stage";
import { contactRow, importContact, statusLabels } from "@/lib/player-import";
import type { PlayerStatus } from "@/lib/player-import";
import { findContactByEmail, getFieldDefs, getPlayerContact, searchPlayersByEmail } from "./ghl";
import type { GhlConfig } from "./ghl";
import { COPY_JSON_LIMIT, NO_NEWER_FIELDS, WRITE_TRIES, copyWriteStatement, fieldStatements, ghlWrite, heldPlayers, whileRowIs, withNewestFields } from "./ghl-copy";
import { accountsAfterImport } from "./player-accounts";
import type { AccountDeps, AccountReport } from "./player-accounts";
import { deniedAs503, ImportError, seedState } from "./player-import";
import { assignMissingNumbers } from "./player-numbers";

/**
 * Import by email (plan 0083, decision 14): one player-type GHL contact by its exact email, whatever its tags, added with the status the admin chooses, or only
 * refreshed when it is a player already. Player type only, so a parent's or a lead's contact sharing the email is never picked. Anytime after the seed.
 * Issue #532 (decision 3): after the one seed this is the only way a player is added; the admin always picks the status (no GHL-rule default).
 */
/** Issue #532: no GHL-rule status is proposed; the admin picks the status of a new player. */
export type EmailMatch = { contactId: string; name: string; email: string; tags: string[]; currentStatus: PlayerStatus | null };
export type EmailPreview = { matches: EmailMatch[]; outcome?: "other_type" | "none" };

async function afterSeed(database: D1Database) {
  if (!(await seedState(database))) throw new ImportError("Run the seed first: import by email opens after it.", 409);
}

const ghlCall = async <T>(run: () => Promise<T>): Promise<T> => { try { return await run(); } catch (error) { throw deniedAs503(error); } };

/** The exact player-type matches, each with its D1 status. With none, GHL's duplicate search tells a contact of another type from no contact at all. Writes nothing. */
export async function previewEmailImport(config: GhlConfig, database: D1Database, email: string): Promise<EmailPreview> {
  await afterSeed(database);
  const wanted = email.trim().toLowerCase();
  let contacts = await ghlCall(() => searchPlayersByEmail(config, wanted));
  let outcome: EmailPreview["outcome"];
  if (!contacts.length) {
    const other = await ghlCall(() => findContactByEmail(config, wanted));
    const player = other && await ghlCall(() => getPlayerContact(config, other.id));
    if (player) contacts = [player.contact];
    else outcome = other ? "other_type" : "none";
  }
  const defs = await ghlCall(() => getFieldDefs(config));
  const rows = contacts.map(contact => importContact(contact, defs));
  const stored = new Map<string, PlayerStatus>();
  for (const row of rows) {
    const found = await database.prepare("SELECT status FROM player_contacts WHERE contact_id = ?").bind(row.contactId).first<{ status: PlayerStatus }>();
    if (found) stored.set(row.contactId, found.status);
  }
  return { matches: rows.map(row => ({ contactId: row.contactId, name: row.name, email: row.email, tags: row.tags, currentStatus: stored.get(row.contactId) ?? null })), ...(outcome ? { outcome } : {}) };
}

const CHANGED_MEANWHILE = "This player was changed while GHL was being read, so nothing was written. Try again.";

export type EmailApplyResult = { contactId: string; name: string; outcome: "added" | "refreshed" | "already_added"; status: PlayerStatus; message: string } & Partial<AccountReport>;

/**
 * Adds or refreshes the picked contact in one batch, with its GHL copy and `ghl_fields` (plan 0084; one contact, so no chunks; a copy over the size limit is left out). It reads the contact again (409 when it is gone or no longer of the player type), and D1 decides new or existing:
 * a new one needs `status` (400 without), an existing one keeps its status whatever was sent. The pause statements only touch a row this INSERT added.
 */
export async function applyEmailImport(config: GhlConfig, database: D1Database, actor: { id: string }, input: { contactId: string; status?: PlayerStatus }, accounts?: AccountDeps): Promise<EmailApplyResult> {
  await afterSeed(database);
  for (let tries = 0; tries < WRITE_TRIES; tries++) {
    const done = await applyOnce(config, database, actor, input);
    if (!done) continue;
    // Plan 0097, issue #486: a contact this call added gets a password-less invited account, and no email.
    return { ...done, ...(accounts && done.outcome === "added" ? await accountsAfterImport(accounts, actor, [done.contactId]) : {}) };
  }
  throw new ImportError(CHANGED_MEANWHILE, 409);
}
/** One try of `applyEmailImport`: undefined, with nothing written of the player, when the row is newer than the read of GHL or changed since it was read. */
async function applyOnce(config: GhlConfig, database: D1Database, actor: { id: string }, input: { contactId: string; status?: PlayerStatus }): Promise<EmailApplyResult | undefined> {
  const found = await ghlCall(() => getPlayerContact(config, input.contactId));
  if (!found) throw new ImportError("This contact is no longer a player-type contact in GHL, so nothing was written. Find the email again.", 409);
  const read = await withNewestFields(database, found), contact = importContact(read.contact, read.defs, read.fields), row = contactRow(contact);
  let copy: string | null = JSON.stringify(contact.copy);
  if (new TextEncoder().encode(copy).length > COPY_JSON_LIMIT) { console.error(JSON.stringify({ event: "player_copy_too_large", from: "player_import_email", count: 1 })); copy = null; }
  const held = (await heldPlayers(database, [contact.contactId], read.defs, read.fields)).get(contact.contactId);
  if (!held && !input.status) throw new ImportError("Choose a status for the new player.", 400);
  const item = held && ghlWrite(read, held);
  if (item === "anonymised") throw new ImportError("This player was anonymised, so nothing was written.", 409);
  if (item === "newer") return undefined;
  const applyId = crypto.randomUUID(), now = new Date().toISOString(), id = contact.contactId;
  const ours = "SELECT contact_id FROM player_contacts WHERE contact_id = ? AND added_by = ?";
  const same = held && whileRowIs(id, held.row, read.fieldsReadAt);
  const write = item
    ? copyWriteStatement(database, JSON.stringify([{ ...item, ...(copy ? {} : { contact: undefined }) }]), now)
    // Issue #487, widened by #502: a contact added with any status (no new-flow registration) is a migrated live player (`migratedLiveSql` binds the contact twice, #516). `ghl_status` is GHL's own status (#502).
    : database.prepare(`INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, contact_json, contact_copied_at, added_by, created_at, updated_at, migrated_live_at, ghl_status, ghl_read_at)
        SELECT ?, ?, ?, ?, ?, ?, coalesce(?, '{}'), ?, ?, ?, ?, ${migratedLiveSql("?", "?")}, ?, ? WHERE ${NO_NEWER_FIELDS} ON CONFLICT (contact_id) DO NOTHING`)
      .bind(id, row.first, row.last, row.email, input.status!, row.list, copy, copy && now, applyId, now, now, input.status!, id, id, now, contact.ghlStatus, read.readAt, read.fieldsReadAt);
  const statements = [
    ...fieldStatements(database, found.fields, found.fieldsReadAt, now),
    ...(same ? [database.prepare(`INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json) SELECT ?, ?, 'players.import_email', ?, json_object('contactId', ?,
      'status', (SELECT status FROM player_contacts WHERE contact_id = ?), 'outcome', 'refreshed') WHERE ${same.sql}`).bind(crypto.randomUUID(), actor.id, actor.id, id, id, ...same.binds)] : []),
    write,
    database.prepare(`INSERT INTO player_pause (id, contact_id, reason, started_at, actor_user_id) SELECT lower(hex(randomblob(16))), contact_id, 'Imported (email)', ?, ? FROM player_contacts
      WHERE contact_id = ? AND added_by = ? AND status = 'paused' ON CONFLICT (contact_id) WHERE resumed_at IS NULL DO NOTHING`).bind(now, actor.id, id, applyId),
    database.prepare(`UPDATE player_pause SET resumed_at = ?, resumed_by_user_id = ? WHERE resumed_at IS NULL AND contact_id IN (${ours} AND status <> 'paused')`).bind(now, actor.id, id, applyId),
    ...(held ? [] : [database.prepare(`INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json) SELECT ?1, ?2, 'players.import_email', ?2, json_object('contactId', ?3,
      'status', (SELECT status FROM player_contacts WHERE contact_id = ?3), 'outcome', CASE WHEN EXISTS (SELECT 1 FROM player_contacts WHERE contact_id = ?3 AND added_by = ?4) THEN 'added' ELSE 'already_added' END)`)
      .bind(crypto.randomUUID(), actor.id, id, applyId)]),
    // Issue #297: a contact added Active, Paused or Completed gets its permanent player number.
    assignMissingNumbers(database, actor.id, now),
    database.prepare("SELECT status, added_by FROM player_contacts WHERE contact_id = ?").bind(id),
  ];
  let after: { status: PlayerStatus; added_by: string } | undefined;
  try {
    const results = await database.batch(statements);
    after = (results.at(-1)?.results as { status: PlayerStatus; added_by: string }[])[0];
    if (!after || (held && !results[statements.indexOf(write)].results.length)) return undefined;
  }
  catch {
    console.error(JSON.stringify({ event: "player_import_email_failed" }));
    throw new ImportError("The player could not be written, so nothing was changed. Try again.", 500);
  }
  const status = after.status, label = statusLabels[status];
  const outcome: EmailApplyResult["outcome"] = held ? "refreshed" : after.added_by === applyId ? "added" : "already_added";
  const message = outcome === "added" ? `${contact.name} was added to ${label}.`
    : outcome === "already_added" ? `${contact.name} was already added by someone else just now. Status kept as ${label}.`
    : input.status ? `Already a player: refreshed, status kept as ${label}.` : `${contact.name} was refreshed. Status kept as ${label}.`;
  return { contactId: id, name: contact.name, outcome, status, message };
}
