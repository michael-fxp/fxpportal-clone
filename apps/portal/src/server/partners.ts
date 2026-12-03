import { mapPlayer } from "@/lib/players";
import { PARTNER_NAME_MAX, PLAYER_PARTNERS_MAX, partnerCountriesSchema, partnerCreateSchema, partnerDiff, partnerLoginSchema, partnerUpdateSchema, playerPartnersSchema } from "@/lib/partners";
import type { Partner, PartnerImportReport, PartnerImportState, PartnerLogin, PartnerRef } from "@/lib/partners";
import { PARTNER_INVITE_HOURS, PARTNER_INVITE_INTRO, PARTNER_INVITE_PREHEADER, PARTNER_INVITE_SUBJECT } from "@/lib/partner-portal";
import { STAGING_EMAIL_MESSAGE, stagingEmailAllowed, mailRefusalMessage } from "@/lib/mail-guard";
import { can } from "@/lib/permissions";
import { INVITE_MESSAGES, issueInvitation } from "./player-invite";
import type { InviteDeps, InviteResult } from "./player-invite";
import { GhlError, readPlayerContacts } from "./ghl";
import type { GhlConfig } from "./ghl";
import { gate } from "./journey-admin";
import { storedPassword } from "./credentials";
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
/** Issue #268, slice B (migration 0081): the random reference of a new assignment, 32 lower-case hex characters. The only player identifier a partner sees. */
export const newAssignmentRef = () => [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, "0")).join("");
const body = (request: Request) => request.json().catch(() => undefined);

/** One audit row; audit_events is keyed by account, so the admin is actor and affected account and the subject goes in the metadata (as player-edit.ts). */
const audit = (database: D1Database, actorId: string, action: string, metadata: Record<string, unknown>, at: string) =>
  database.prepare("INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), actorId, action, actorId, JSON.stringify(metadata), at);

type PartnerRow = { id: string; name: string; account_id: string | null; archived_at: string | null; updated_at: string; players: number; countries: string | null; login_status: string | null; login_email: string | null; login_name: string | null };
const toPartner = (row: PartnerRow): Partner => ({
  id: row.id, name: row.name, archived: row.archived_at !== null, players: row.players, accountId: row.account_id, updatedAt: row.updated_at,
  countries: row.countries ? row.countries.split(",").sort() : [],
  login: row.account_id && row.login_status ? { status: row.login_status as PartnerLogin["status"], email: row.login_email ?? "", name: row.login_name ?? "" } : null,
});

/**
 * Every partner (active and archived) with its number of players, its countries (issue #268) and its login, by name. The Partners page, the pickers and the filter
 * read it. The login email is for admins (partners.manage) only.
 */
export async function listPartners(database: D1Database): Promise<Partner[]> {
  const { results } = await database.prepare(`SELECT p.id, p.name, p.account_id, p.archived_at, p.updated_at, (SELECT count(*) FROM player_partners pp WHERE pp.partner_id = p.id) AS players,
      (SELECT group_concat(country, ',') FROM partner_countries pc WHERE pc.partner_id = p.id) AS countries, a.status AS login_status, a.email AS login_email, a.name AS login_name
      FROM partners p LEFT JOIN account a ON a.id = p.account_id ORDER BY p.name, p.id`).all<PartnerRow>();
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
  return { id, name, archived: false, players: 0, accountId: null, updatedAt: at, countries: [], login: null };
}

/**
 * Renames a partner, or archives or restores it. Archiving keeps its players; it is only hidden from new assignments.
 * Issue #268: archiving a partner with a login also disables that login, revokes its open invitations and ends its sessions, in the same batch. Restoring the
 * partner does not enable the login again: an admin does that with Enable login (issue #398) or in Users.
 */
export async function updatePartner(deps: PartnerDeps, actorId: string, id: string, input: unknown): Promise<void> {
  if (!ID.test(id)) throw new PartnerError("Partner not found.", 404);
  const parsed = partnerUpdateSchema.safeParse(input);
  if (!parsed.success) throw new PartnerError(firstIssue(parsed.error.issues), 400);
  const current = await deps.database.prepare("SELECT name, archived_at, account_id FROM partners WHERE id = ?").bind(id).first<{ name: string; archived_at: string | null; account_id: string | null }>();
  if (!current) throw new PartnerError("Partner not found.", 404);
  const { name = current.name, archived = current.archived_at !== null } = parsed.data, at = stamp(deps);
  if (name !== current.name && await deps.database.prepare("SELECT 1 FROM partners WHERE name = ? COLLATE NOCASE AND id <> ?").bind(name, id).first()) throw new PartnerError("A partner with this name already exists.", 409);
  const archivedAt = archived ? (current.archived_at ?? at) : null;
  const changes: Record<string, unknown> = {};
  if (name !== current.name) changes.name = { from: current.name, to: name };
  if (archived !== (current.archived_at !== null)) changes.archived = archived;
  if (!Object.keys(changes).length) return;
  const login = current.account_id, disableLogin = changes.archived === true && login !== null;
  if (disableLogin) changes.loginDisabled = true;
  const { database } = deps;
  await database.batch([
    database.prepare("UPDATE partners SET name = ?, archived_at = ?, updated_at = ?, updated_by = ? WHERE id = ?").bind(name, archivedAt, at, actorId, id),
    ...(disableLogin ? [
      database.prepare("UPDATE account SET status = 'disabled', updatedAt = CURRENT_TIMESTAMP WHERE id = ? AND role = 'partner'").bind(login),
      database.prepare("UPDATE invitations SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND accepted_at IS NULL AND revoked_at IS NULL").bind(login),
      database.prepare("DELETE FROM auth_tokens WHERE account_id = ?").bind(login),
      database.prepare("DELETE FROM session WHERE userId = ?").bind(login),
    ] : []),
    audit(database, actorId, "partner.updated", { partnerId: id, ...changes }, at),
  ]);
}

/* ---------- Issue #268: partner logins and countries ---------- */

/** The partner invitation email, through the one player-invite mailer (staging guard, MAIL_CAPTURE, a printed link on a local run). A 7-day link to /accept-invite. */
const sendPartnerInvitation = (invite: InviteDeps, account: { id: string; email: string; name: string }) => issueInvitation(invite, account, {
  withPdf: false, hours: PARTNER_INVITE_HOURS, intro: PARTNER_INVITE_INTRO, subject: PARTNER_INVITE_SUBJECT, preheader: PARTNER_INVITE_PREHEADER,
  expiry: "This link works once and expires in 7 days. If it has expired, ask the FUTXPERFORM team for a new one.",
});

/** What the admin reads when the invitation email did not go. "not_sent" is a local run (the link is printed), so it counts as sent. */
function inviteFailure(invite: InviteDeps, result: InviteResult): PartnerError | null {
  if (result === "sent" || result === "not_sent") return null;
  if (result === "refused") return new PartnerError(mailRefusalMessage(invite.environment), 422);
  if (result === "not_configured") return new PartnerError(INVITE_MESSAGES.not_configured, 503);
  return new PartnerError(INVITE_MESSAGES.failed, 502);
}

/**
 * Makes a portal login for a partner and emails its set-password link (issue #268). One batch makes the `partner` account (invited, no password) and links it on
 * `partners.account_id`; both statements check the partner is active and has no login yet, so a second invite (or a race) adds nothing (409). When the email does
 * not go (refused by the staging guard, no mailer, a send failure), the account and its link are removed again, so a failure leaves no account. On success one
 * `partner.invited` audit row names the new account. The partner then accepts the invite at /accept-invite and lands on /partner.
 */
export async function invitePartnerLogin(deps: PartnerDeps, invite: InviteDeps, actorId: string, partnerId: string, input: unknown): Promise<{ accountId: string; result: InviteResult }> {
  if (!ID.test(partnerId)) throw new PartnerError("Partner not found.", 404);
  const parsed = partnerLoginSchema.safeParse(input);
  if (!parsed.success) throw new PartnerError(firstIssue(parsed.error.issues), 400);
  const { database } = deps, { name, email } = parsed.data;
  if (!stagingEmailAllowed(invite.environment, email)) throw new PartnerError(STAGING_EMAIL_MESSAGE, 400);
  const partner = await database.prepare("SELECT name, account_id, archived_at FROM partners WHERE id = ?").bind(partnerId).first<{ name: string; account_id: string | null; archived_at: string | null }>();
  if (!partner) throw new PartnerError("Partner not found.", 404);
  if (partner.archived_at) throw new PartnerError(`${partner.name} is archived. Restore it first.`, 409);
  if (partner.account_id) throw new PartnerError(`${partner.name} already has a login.`, 409);
  if (await database.prepare("SELECT 1 FROM account WHERE email = ? COLLATE NOCASE").bind(email).first()) throw new PartnerError("A login with this email already exists.", 409);
  const accountId = newId(deps), at = stamp(deps);
  const open = "EXISTS (SELECT 1 FROM partners WHERE id = ? AND account_id IS NULL AND archived_at IS NULL)";
  const [created] = await database.batch([
    database.prepare(`INSERT INTO account(id,name,email,emailVerified,role,status,password_reset_required,must_change_password) SELECT ?,?,?,0,'partner','invited',1,0 WHERE ${open}
      AND NOT EXISTS (SELECT 1 FROM account WHERE email = ? COLLATE NOCASE)`).bind(accountId, name, email, partnerId, email),
    database.prepare("UPDATE partners SET account_id = ?, updated_at = ?, updated_by = ? WHERE id = ? AND account_id IS NULL AND archived_at IS NULL AND EXISTS (SELECT 1 FROM account WHERE id = ?)")
      .bind(accountId, at, actorId, partnerId, accountId),
  ]);
  if (created.meta.changes !== 1) throw new PartnerError("This partner already has a login, or the email is in use.", 409);
  const account = { id: accountId, email, name };
  const result = await sendPartnerInvitation(invite, account).catch(() => "failed" as const);
  const failed = inviteFailure(invite, result);
  if (failed) {
    await database.batch([
      database.prepare("UPDATE partners SET account_id = NULL WHERE id = ? AND account_id = ?").bind(partnerId, accountId),
      database.prepare("DELETE FROM auth_tokens WHERE account_id = ?").bind(accountId),
      database.prepare("DELETE FROM invitations WHERE user_id = ?").bind(accountId),
      database.prepare("DELETE FROM session WHERE userId = ?").bind(accountId),
      database.prepare("DELETE FROM account WHERE id = ? AND role = 'partner' AND status = 'invited'").bind(accountId),
    ]).catch(() => log("partner_invite_cleanup_failed"));
    throw failed;
  }
  await database.batch([
    database.prepare("INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json, created_at) VALUES (?, ?, 'partner.invited', ?, ?, ?)")
      .bind(crypto.randomUUID(), actorId, accountId, JSON.stringify({ partnerId, partnerName: partner.name }), at),
  ]);
  return { accountId, result };
}

/**
 * Sends a partner login that is still invited a new set-password link (older links revoked). Used by the /partners row and by Resend invite in Users.
 * Returns the invite result; a login that is active or disabled is refused (409). One `invitation.resent` audit row names the account.
 */
export async function resendPartnerInvitation(database: D1Database, invite: InviteDeps, actorId: string, accountId: string): Promise<InviteResult> {
  const account = await database.prepare("SELECT id, role, status, name, email FROM account WHERE id = ?").bind(accountId).first<{ id: string; role: string; status: string; name: string; email: string }>();
  if (!account || !can(account, "partner.self")) throw new PartnerError("Login not found.", 404);
  if (account.status !== "invited") throw new PartnerError(INVITE_MESSAGES.not_eligible, 409);
  const result = await sendPartnerInvitation(invite, account);
  const failed = inviteFailure(invite, result);
  if (failed) throw failed;
  await database.prepare("INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json) VALUES (?, ?, 'invitation.resent', ?, '{}')").bind(crypto.randomUUID(), actorId, accountId).run();
  return result;
}

type PartnerLoginRow = { name: string; archived_at: string | null; account_id: string | null; status: string | null; email: string | null; login_name: string | null };
/** The partner and its login (account), for the disable and enable actions (issue #398). A partner with no login, or an account that is not a partner's, is 404. */
async function partnerWithLogin(database: D1Database, partnerId: string): Promise<PartnerLoginRow & { account_id: string; status: string; email: string; login_name: string }> {
  if (!ID.test(partnerId)) throw new PartnerError("Partner not found.", 404);
  const row = await database.prepare(`SELECT p.name, p.archived_at, p.account_id, a.status, a.email, a.name AS login_name FROM partners p LEFT JOIN account a ON a.id = p.account_id AND a.role = 'partner'
      WHERE p.id = ?`).bind(partnerId).first<PartnerLoginRow>();
  if (!row) throw new PartnerError("Partner not found.", 404);
  if (!row.account_id || !row.status || row.email === null) throw new PartnerError("This partner has no login yet.", 404);
  return { ...row, account_id: row.account_id, status: row.status, email: row.email, login_name: row.login_name ?? "" };
}

/**
 * Issue #398: Disable login. In one batch, the same statements as archiving a partner (`updatePartner`): the account becomes `disabled` (partner role only), its
 * open invitations are revoked, its auth tokens and its sessions are deleted, and one `partner.login_disabled` audit row names the account. The partner stays
 * (active or archived) and keeps its players. A login that is already disabled is 409.
 */
export async function disablePartnerLogin(deps: PartnerDeps, actorId: string, partnerId: string): Promise<void> {
  const { database } = deps, partner = await partnerWithLogin(database, partnerId), login = partner.account_id, at = stamp(deps);
  if (partner.status === "disabled") throw new PartnerError(`The login of ${partner.name} is already disabled.`, 409);
  const [changed] = await database.batch([
    database.prepare("UPDATE account SET status = 'disabled', updatedAt = CURRENT_TIMESTAMP WHERE id = ? AND role = 'partner' AND status <> 'disabled'").bind(login),
    database.prepare("UPDATE invitations SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND accepted_at IS NULL AND revoked_at IS NULL").bind(login),
    database.prepare("DELETE FROM auth_tokens WHERE account_id = ?").bind(login),
    database.prepare("DELETE FROM session WHERE userId = ?").bind(login),
    database.prepare("INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json, created_at) VALUES (?, ?, 'partner.login_disabled', ?, ?, ?)")
      .bind(crypto.randomUUID(), actorId, login, JSON.stringify({ partnerId, partnerName: partner.name }), at),
  ]);
  if (changed.meta.changes !== 1) log("partner_login_disable_raced");
}

/**
 * Issue #398: Enable login, for a disabled login of an active partner (an archived partner is 409: restore it first; any other state is 409).
 * A login that has a password becomes `active` again (the partner signs in with it). A login that never set one becomes `invited` with a new 7-day set-password
 * link (owner to confirm); when that email does not go, the login is disabled again, its new link revoked, and the failure is answered. One
 * `partner.login_enabled` audit row names the account and the new status.
 */
export async function enablePartnerLogin(deps: PartnerDeps, invite: () => Promise<InviteDeps>, actorId: string, partnerId: string): Promise<{ status: "active" | "invited"; result?: InviteResult }> {
  const { database } = deps, partner = await partnerWithLogin(database, partnerId), login = partner.account_id, at = stamp(deps);
  if (partner.archived_at) throw new PartnerError(`${partner.name} is archived. Restore it first.`, 409);
  if (partner.status !== "disabled") throw new PartnerError(`The login of ${partner.name} is not disabled.`, 409);
  const enabledAudit = (status: "active" | "invited") => database.prepare("INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json, created_at) VALUES (?, ?, 'partner.login_enabled', ?, ?, ?)")
    .bind(crypto.randomUUID(), actorId, login, JSON.stringify({ partnerId, partnerName: partner.name, status }), at);
  // Only a still-disabled partner login of a partner that is not archived changes, so a race with archive or a second enable changes nothing.
  const still = "id = ? AND role = 'partner' AND status = 'disabled' AND EXISTS (SELECT 1 FROM partners WHERE id = ? AND account_id = ? AND archived_at IS NULL)";
  if (await storedPassword(database, login)) {
    const [changed] = await database.batch([database.prepare(`UPDATE account SET status = 'active', updatedAt = CURRENT_TIMESTAMP WHERE ${still}`).bind(login, partnerId, login)]);
    if (changed.meta.changes !== 1) throw new PartnerError(`The login of ${partner.name} changed. Reload the page.`, 409);
    await enabledAudit("active").run();
    return { status: "active" };
  }
  const inviteDeps = await invite();
  if (!stagingEmailAllowed(inviteDeps.environment, partner.email)) throw new PartnerError(STAGING_EMAIL_MESSAGE, 400);
  const [changed] = await database.batch([database.prepare(`UPDATE account SET status = 'invited', updatedAt = CURRENT_TIMESTAMP WHERE ${still}`).bind(login, partnerId, login)]);
  if (changed.meta.changes !== 1) throw new PartnerError(`The login of ${partner.name} changed. Reload the page.`, 409);
  const result = await sendPartnerInvitation(inviteDeps, { id: login, email: partner.email, name: partner.login_name }).catch(() => "failed" as const);
  const failed = inviteFailure(inviteDeps, result);
  if (failed) {
    await database.batch([
      database.prepare("UPDATE account SET status = 'disabled', updatedAt = CURRENT_TIMESTAMP WHERE id = ? AND role = 'partner' AND status = 'invited'").bind(login),
      database.prepare("UPDATE invitations SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND accepted_at IS NULL AND revoked_at IS NULL").bind(login),
      database.prepare("DELETE FROM auth_tokens WHERE account_id = ?").bind(login),
    ]).catch(() => log("partner_enable_cleanup_failed"));
    throw failed;
  }
  await enabledAudit("invited").run();
  return { status: "invited", result };
}

/** Replaces a partner's countries (issue #268, migration 0080). Writes only the added and removed rows and one `partner.countries_set` audit row; no change, no write. */
export async function setPartnerCountries(deps: PartnerDeps, actorId: string, partnerId: string, input: unknown): Promise<string[]> {
  if (!ID.test(partnerId)) throw new PartnerError("Partner not found.", 404);
  const parsed = partnerCountriesSchema.safeParse(input);
  if (!parsed.success) throw new PartnerError(firstIssue(parsed.error.issues), 400);
  const { database } = deps;
  if (!(await database.prepare("SELECT 1 FROM partners WHERE id = ?").bind(partnerId).first())) throw new PartnerError("Partner not found.", 404);
  const before = (await database.prepare("SELECT country FROM partner_countries WHERE partner_id = ?").bind(partnerId).all<{ country: string }>()).results.map(row => row.country);
  const { added, removed } = partnerDiff(before, parsed.data.countries), at = stamp(deps);
  if (added.length || removed.length) {
    await database.batch([
      ...removed.map(country => database.prepare("DELETE FROM partner_countries WHERE partner_id = ? AND country = ?").bind(partnerId, country)),
      ...added.map(country => database.prepare("INSERT INTO partner_countries (partner_id, country, created_at, created_by) VALUES (?, ?, ?, ?)").bind(partnerId, country, at, actorId)),
      audit(database, actorId, "partner.countries_set", { partnerId, added: [...added].sort(), removed: [...removed].sort() }, at),
    ]);
  }
  return [...parsed.data.countries].sort();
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
      ...added.map(id => database.prepare("INSERT INTO player_partners (contact_id, partner_id, assigned_by, assigned_at, ref) VALUES (?, ?, ?, ?, ?)").bind(contactId, id, actorId, at, newAssignmentRef())),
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
      ...newLinks.map(link => database.prepare("INSERT INTO player_partners (contact_id, partner_id, assigned_by, assigned_at, ref) VALUES (?, ?, ?, ?, ?)").bind(link.contactId, link.partnerId, actorId, at, newAssignmentRef())),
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

/**
 * POST /api/partners/[id]/login: `{ action: "invite", name, email }` makes the partner's login and emails its link; `{ action: "resend" }` sends a new link.
 * Issue #398: `{ action: "disable" }` disables the login (sessions, tokens and open invitations end); `{ action: "enable" }` enables it again. Admins only (`gate`).
 */
export async function partnerLoginRoute(request: Request, deps: PartnerDeps, user: Actor, partnerId: string, invite: () => Promise<InviteDeps>): Promise<Response> {
  try {
    const denial = gate(request, user, "partners.manage");
    if (denial) return denial;
    const input = await body(request) as { action?: unknown } | undefined;
    const { action, ...rest } = input && typeof input === "object" ? input : {};
    if (action === "invite") {
      const { accountId, result } = await invitePartnerLogin(deps, await invite(), user!.id, partnerId, rest);
      return json({ accountId, status: result === "sent" ? "sent" : "not_sent" }, 201);
    }
    if (action === "resend") {
      if (!ID.test(partnerId)) return json({ error: "Partner not found." }, 404);
      const row = await deps.database.prepare("SELECT account_id FROM partners WHERE id = ?").bind(partnerId).first<{ account_id: string | null }>();
      if (!row?.account_id) return json({ error: "This partner has no login yet." }, 404);
      const result = await resendPartnerInvitation(deps.database, await invite(), user!.id, row.account_id);
      return json({ status: result === "sent" ? "sent" : "not_sent" });
    }
    if (action === "disable") {
      await disablePartnerLogin(deps, user!.id, partnerId);
      return json({ status: "disabled" });
    }
    if (action === "enable") {
      const { status, result } = await enablePartnerLogin(deps, invite, user!.id, partnerId);
      return json(status === "active" ? { status } : { status, invite: result === "sent" ? "sent" : "not_sent" });
    }
    return json({ error: "Unknown action." }, 400);
  } catch (error) { return failure(error, "partner_login_route_failed", "The login could not be saved. Try again."); }
}

/** PUT /api/partners/[id]/countries: `{ countries }` replaces the partner's countries. */
export async function partnerCountriesRoute(request: Request, deps: PartnerDeps, user: Actor, partnerId: string): Promise<Response> {
  try {
    const denial = gate(request, user, "partners.manage");
    if (denial) return denial;
    return json({ countries: await setPartnerCountries(deps, user!.id, partnerId, await body(request)) });
  } catch (error) { return failure(error, "partner_countries_route_failed", "The countries could not be saved. Try again."); }
}

/** Resend invite in Users for a partner login (issue #268): the partner invitation, not the staff one. Answers as the Users route does for a player. */
export async function partnerInvitationResend(database: D1Database, invite: InviteDeps, actorId: string, accountId: string): Promise<Response> {
  try { await resendPartnerInvitation(database, invite, actorId, accountId); return Response.json({ status: "resent" }); }
  catch (error) { return failure(error, "partner_invite_resend_failed", INVITE_MESSAGES.failed); }
}
