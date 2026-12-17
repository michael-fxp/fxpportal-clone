import {
  DELETED_LABEL, GROUP_ERRORS, GROUP_MAX_MEMBERS, MESSAGE_ERRORS, PLAYER_TEAM_HREF, TEAM_NAME, canManageGroups, canUseInbox, contactRefusal, firstName, groupAddedTitle, groupName,
  groupNoticeTitle, isPlayer, messageText, parseAudience, playerGroupHref, senderLabel, staffGroupHref,
} from "@/lib/messages";
import type { SenderRole, Viewer } from "@/lib/messages";
import { PORTAL_REFUSALS, actsAsGuardian } from "@/lib/portal-context";
import { directConversation } from "@/lib/inbox-rows";
import { emailButton, emailLogoUrl, emailParagraph, renderEmail } from "@/lib/email-layout";
import type { Mail } from "@/lib/approval-notice";
import { ACCOUNT_ID, STAFF_INBOX, dmConversation, groupConversation, isConversation, playerInbox } from "@fxp/portal-chat/protocol";
import type { Delivery, Envelope } from "@fxp/portal-chat/protocol";
import { signTicket } from "@fxp/portal-chat/signing";
import type { Publisher } from "./chat";
import { PLAYER_GROUP_UNREAD_SQL, audienceSql, inbox, playerUnread, staffUnread, threadPlayer } from "./messages";
import { requireSameOrigin } from "./security";
import { PICKER_SEARCH_CAP, searchText } from "@/lib/search-term";
import { containsSql } from "./sql-text";

/**
 * Issue #375: group chats and live messages, on top of #266 (migration 0095). Everything here runs only while the `messages_v2` switch is on; the routes answer 404 when it is off.
 * Every read and write checks access on the server from the session's account, never from the body:
 * - Admins (`messages.groups`) create, rename and archive groups and add or remove players (up to 200, active players only). Everyone with `messages.inbox` (admins and staff)
 *   reads every group, posts, deletes any message and mutes a player.
 * - A player reads and posts only in a group they are a member of; any other group id is 404 (as if it did not exist). A muted player reads but gets 403 on post. A player's
 *   message that shares contact details is refused (400, with the reason). Players see staff as "FXP team" and other players by first name.
 * - Deleting keeps the row (a tombstone): the body is cleared, `deleted_at` and `deleted_by` are set, and it shows "Message deleted".
 * - Notices: one bell notice per member per group until they read it (`notified_at`); being added is one notice. The guardian of a minor gets one email, the first time the
 *   minor is added to any group (`group_guardian_notices`). No other group email.
 * - D1 first, then publish (service binding CHAT): a failed publish only logs `chat_publish_failed`.
 * Logs carry an event name only.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const ID = /^[A-Za-z0-9_-]{1,64}$/;

const iso = (ms: number) => new Date(ms).toISOString();
const THREAD_LIMIT = 500;
/** D1 binds at most 100 values per statement: an id list is read in chunks. */
async function inChunks<T>(ids: readonly string[], read: (chunk: string[], marks: string) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let start = 0; start < ids.length; start += 90) { const chunk = ids.slice(start, start + 90); out.push(...await read(chunk, chunk.map(() => "?").join(","))); }
  return out;
}

export type GroupMailer = (mail: Mail) => Promise<void>;
export type GroupDeps = { database: D1Database; now?: () => number; publish?: Publisher; mailer?: GroupMailer; baseUrl?: string };
const nowOf = (deps: GroupDeps) => (deps.now ?? Date.now)();
async function publishWith(deps: GroupDeps, build: () => Promise<Delivery[]> | Delivery[]) {
  if (!deps.publish) return;
  let deliveries: Delivery[];
  try { deliveries = await build(); } catch { log("chat_publish_failed"); return; }
  await deps.publish(deliveries);
}

/* ---------- Who is reading ---------- */

/**
 * `guardian` (issue #605): a guardian acting for this player. The player's group chats are not theirs: only the 1:1 thread with the team is open to them.
 * Issue #604: `actorId` is then the guardian's own account id: their socket is theirs (`mine` follows it) and their unread count is their own.
 */
export type GroupViewer = { id: string; side: "player" | "staff"; name: string | null; manage: boolean; guardian?: boolean; actorId?: string };
/** The session's account as a group viewer: staff with the inbox, or an active player; else null (refused). */
export function groupViewer(user: Viewer | null | undefined): GroupViewer | null {
  if (canUseInbox(user)) return { id: user!.id, side: "staff", name: user!.name?.trim() || null, manage: canManageGroups(user) };
  if (isPlayer(user)) return { id: user!.id, side: "player", name: user!.name?.trim() || null, manage: false, ...(actsAsGuardian(user!) ? { guardian: true, actorId: user!.actorId } : {}) };
  return null;
}

type GroupRow = { id: string; name: string; created_at: string; archived_at: string | null; last_message_at: string | null; member_count: number; staff_read_at: string | null };
type MemberRow = { account_id: string; added_at: string; read_at: string | null; muted_at: string | null; notified_at: string | null };
export type GroupAccess = { group: GroupRow; member: MemberRow | null };

const GROUP_SQL = "SELECT g.id, g.name, g.created_at, g.archived_at, g.last_message_at, g.staff_read_at, (SELECT COUNT(*) FROM message_group_members m WHERE m.group_id = g.id) AS member_count FROM message_groups g";
/** The group as this viewer may see it: staff see every group; a player only a group they are an active member of. Null: not found (404), whatever the reason. */
export async function groupAccess(database: D1Database, groupId: string, viewer: GroupViewer): Promise<GroupAccess | null> {
  if (!ID.test(groupId)) return null;
  const group = await database.prepare(`${GROUP_SQL} WHERE g.id = ?`).bind(groupId).first<GroupRow>();
  if (!group) return null;
  if (viewer.side === "staff") return { group, member: null };
  const member = await database.prepare(`SELECT m.account_id, m.added_at, m.read_at, m.muted_at, m.notified_at FROM message_group_members m JOIN account a ON a.id = m.account_id
    WHERE m.group_id = ? AND m.account_id = ? AND a.role = 'player' AND a.status = 'active'`).bind(groupId, viewer.id).first<MemberRow>();
  return member ? { group, member } : null;
}

/* ---------- Reads ---------- */

export type GroupMessage = { id: string; side: "player" | "staff"; sender: string; team: boolean; body: string; createdAt: string; mine: boolean; deleted: boolean };
export type GroupInfo = { id: string; name: string; archived: boolean; memberCount: number; muted: boolean };
export type GroupThread = { group: GroupInfo; messages: GroupMessage[]; /** Issue #563: when the team last read the group (the "Seen" receipt on the player's screen), or null. Read only. */ staffReadAt: string | null };
type MessageRow = { id: string; sender_side: "player" | "staff"; sender_account_id: string | null; sender_name: string | null; player_name: string | null; body: string; created_at: string; deleted_at: string | null };

const MESSAGE_SQL = `SELECT gm.id, gm.sender_side, gm.sender_account_id, gm.sender_name, a.name AS player_name, gm.body, gm.created_at, gm.deleted_at
  FROM group_messages gm LEFT JOIN account a ON a.id = gm.sender_account_id`;
/** One stored message as this viewer must see it: a deleted message has no text; a player never gets a staff name. */
export function viewMessage(viewer: { id: string; side: "player" | "staff" }, row: MessageRow): GroupMessage {
  const label = senderLabel({ side: viewer.side, accountId: viewer.id }, { side: row.sender_side, accountId: row.sender_account_id, staffName: row.sender_name, playerName: row.player_name ?? row.sender_name });
  return { id: row.id, side: row.sender_side, sender: label.label, team: label.team, body: row.deleted_at ? "" : row.body, createdAt: row.created_at, mine: !!row.sender_account_id && row.sender_account_id === viewer.id, deleted: !!row.deleted_at };
}
const info = (access: GroupAccess): GroupInfo => ({ id: access.group.id, name: access.group.name, archived: !!access.group.archived_at, memberCount: access.group.member_count, muted: !!access.member?.muted_at });

/** The group's history, oldest first (the newest 500), as this viewer sees it. A player sees the whole history, from before they joined too. */
export async function groupThread(database: D1Database, access: GroupAccess, viewer: GroupViewer): Promise<GroupThread> {
  const { results } = await database.prepare(`SELECT * FROM (${MESSAGE_SQL.replace("SELECT gm.id", "SELECT gm.rowid AS r, gm.id")} WHERE gm.group_id = ? ORDER BY gm.created_at DESC, gm.rowid DESC LIMIT ${THREAD_LIMIT})
    ORDER BY created_at ASC, r ASC`).bind(access.group.id).all<MessageRow>();
  return { group: info(access), messages: results.map(row => viewMessage(viewer, row)), staffReadAt: access.group.staff_read_at ?? null };
}

export type GroupMemberRow = { accountId: string; name: string; email: string; muted: boolean; addedAt: string };
/** The members for the team's drawer, by name. */
export async function groupMembers(database: D1Database, groupId: string): Promise<GroupMemberRow[]> {
  const { results } = await database.prepare(`SELECT m.account_id, a.name, a.email, m.muted_at, m.added_at FROM message_group_members m JOIN account a ON a.id = m.account_id WHERE m.group_id = ?
    ORDER BY lower(a.name), a.id`).bind(groupId).all<{ account_id: string; name: string | null; email: string | null; muted_at: string | null; added_at: string }>();
  return results.map(row => ({ accountId: row.account_id, name: row.name?.trim() || "Player", email: row.email ?? "", muted: !!row.muted_at, addedAt: row.added_at }));
}

/** One row of the mixed list: a 1:1 thread or a group. Sorted unread first, then newest first. */
export type ConversationRow = { key: string; kind: "direct" | "group"; id: string; name: string; preview: string; lastAt: string; unread: boolean;
  /** Issue #419: the unread messages (for the team: the players' messages since the team last read it). */ unreadCount: number; memberCount?: number; archived?: boolean; href: string;
  /** Issue #604, a 1:1 thread in the team's list: who wrote the newest message. */ lastRole?: SenderRole;
  /** Issue #438: a player thread whose player the payment gate still holds (the staff inbox tags it "Payment pending"). */ paymentPending?: boolean };
const cut = (text: string) => { const flat = text.replace(/\s+/g, " ").trim(); return flat.length > 120 ? `${flat.slice(0, 119)}…` : flat; };
const sortRows = (rows: ConversationRow[]) => rows.sort((a, b) => Number(b.unread) - Number(a.unread) || b.lastAt.localeCompare(a.lastAt));
type GroupListRow = { id: string; name: string; created_at: string; archived_at: string | null; last_message_at: string | null; member_count: number; unread: number; unread_count?: number;
  last_side: "player" | "staff" | null; last_sender: string | null; last_staff_name: string | null; last_player_name: string | null; last_body: string | null; last_deleted: string | null };
const LAST = (field: string) => `(SELECT ${field} FROM group_messages gm LEFT JOIN account la ON la.id = gm.sender_account_id WHERE gm.group_id = g.id ORDER BY gm.created_at DESC, gm.rowid DESC LIMIT 1)`;
const LAST_FIELDS = `${LAST("gm.sender_side")} AS last_side, ${LAST("gm.sender_account_id")} AS last_sender, ${LAST("gm.sender_name")} AS last_staff_name, ${LAST("la.name")} AS last_player_name,
  ${LAST("gm.body")} AS last_body, ${LAST("gm.deleted_at")} AS last_deleted`;
function groupPreview(viewer: { id: string; side: "player" | "staff" }, row: GroupListRow): string {
  if (!row.last_side) return "No messages yet.";
  const label = senderLabel({ side: viewer.side, accountId: viewer.id }, { side: row.last_side, accountId: row.last_sender, staffName: row.last_staff_name, playerName: row.last_player_name ?? row.last_staff_name }).label;
  return cut(`${label}: ${row.last_deleted ? DELETED_LABEL : row.last_body ?? ""}`);
}

/** The team's list: every player thread (#266) and every group (archived ones only with `archived`, and then only those). */
export async function staffConversations(database: D1Database, viewer: GroupViewer, { archived = false }: { archived?: boolean } = {}): Promise<ConversationRow[]> {
  const [threads, groups] = await Promise.all([
    archived ? Promise.resolve([]) : inbox(database),
    database.prepare(`SELECT g.id, g.name, g.created_at, g.archived_at, g.last_message_at, (SELECT COUNT(*) FROM message_group_members m WHERE m.group_id = g.id) AS member_count,
      (g.last_player_message_at IS NOT NULL AND g.last_player_message_at > COALESCE(g.staff_read_at, '')) AS unread,
      (SELECT COUNT(*) FROM group_messages gm WHERE gm.group_id = g.id AND gm.sender_side = 'player' AND gm.created_at > COALESCE(g.staff_read_at, '')) AS unread_count, ${LAST_FIELDS}
      FROM message_groups g WHERE g.archived_at IS ${archived ? "NOT NULL" : "NULL"} ORDER BY COALESCE(g.last_message_at, g.created_at) DESC LIMIT 200`).all<GroupListRow>().then(result => result.results),
  ]);
  return sortRows([
    ...threads.map(directConversation),
    ...groups.map(row => ({ key: `group:${row.id}`, kind: "group" as const, id: row.id, name: row.name, preview: groupPreview(viewer, row), lastAt: row.last_message_at ?? row.created_at, unread: !!row.unread,
      unreadCount: row.unread ? Math.max(1, row.unread_count ?? 0) : 0, memberCount: row.member_count, archived: !!row.archived_at, href: staffGroupHref(row.id) })),
  ]);
}

/** A player's list: their thread with the FXP team (always there) and the groups they are in (not archived). */
export async function playerConversations(database: D1Database, viewer: GroupViewer): Promise<ConversationRow[]> {
  const [thread, groups] = await Promise.all([
    database.prepare(`SELECT t.last_message_at, (SELECT COUNT(*) FROM messages m WHERE m.player_account_id = t.player_account_id AND m.sender_side = 'staff' AND m.created_at > COALESCE(t.player_read_at, '')) AS unread,
      (SELECT m.body FROM messages m WHERE m.player_account_id = t.player_account_id ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS body,
      (SELECT m.sender_side FROM messages m WHERE m.player_account_id = t.player_account_id ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS side
      FROM message_threads t WHERE t.player_account_id = ?`).bind(viewer.id).first<{ last_message_at: string; unread: number; body: string | null; side: "player" | "staff" | null }>(),
    database.prepare(`SELECT g.id, g.name, g.created_at, g.archived_at, g.last_message_at, (SELECT COUNT(*) FROM message_group_members x WHERE x.group_id = g.id) AS member_count,
      (SELECT COUNT(*) FROM group_messages gm WHERE gm.group_id = g.id AND gm.deleted_at IS NULL AND gm.created_at > COALESCE(mm.read_at, mm.added_at) AND COALESCE(gm.sender_account_id, '') <> mm.account_id) AS unread,
      ${LAST_FIELDS}
      FROM message_group_members mm JOIN message_groups g ON g.id = mm.group_id WHERE mm.account_id = ? AND g.archived_at IS NULL LIMIT 200`).bind(viewer.id).all<GroupListRow>().then(result => result.results),
  ]);
  const team: ConversationRow = { key: "team", kind: "direct", id: viewer.id, name: TEAM_NAME, href: PLAYER_TEAM_HREF, unread: (thread?.unread ?? 0) > 0, unreadCount: thread?.unread ?? 0, lastAt: thread?.last_message_at ?? "",
    preview: thread?.body ? cut(`${thread.side === "staff" ? TEAM_NAME : "You"}: ${thread.body}`) : "Ask the team anything about your journey." };
  return sortRows([team, ...groups.map(row => ({ key: `group:${row.id}`, kind: "group" as const, id: row.id, name: row.name, preview: groupPreview(viewer, row), lastAt: row.last_message_at ?? row.created_at,
    unread: row.unread > 0, unreadCount: row.unread, memberCount: row.member_count, href: playerGroupHref(row.id) }))]);
}

/** Active players matching a name or email, for the member picker (20 at most), with whether each is in the group already. */
export type Candidate = { accountId: string; name: string; email: string; member: boolean };
export async function groupCandidates(database: D1Database, query: string, groupId?: string): Promise<Candidate[]> {
  const text = searchText(query.replace(/\s+/g, " "), PICKER_SEARCH_CAP);
  if (text.length < 2) return [];
  const { results } = await database.prepare(`SELECT a.id, a.name, a.email, EXISTS (SELECT 1 FROM message_group_members m WHERE m.group_id = ?1 AND m.account_id = a.id) AS member
    FROM account a WHERE a.role = 'player' AND a.status = 'active' AND (${containsSql("a.name", "?2")} OR ${containsSql("a.email", "?2")}) ORDER BY lower(a.name), a.id LIMIT 20`)
    .bind(groupId ?? "", text).all<{ id: string; name: string | null; email: string | null; member: number }>();
  return results.map(row => ({ accountId: row.id, name: row.name?.trim() || "Player", email: row.email ?? "", member: !!row.member }));
}

/* ---------- Writes ---------- */

export type Failure = { ok: false; status: 400 | 403 | 404 | 409; error: string };
const fail = (status: Failure["status"], error: string): Failure => ({ ok: false, status, error });
const notice = (database: D1Database, accountId: string, kind: string, title: string, href: string, at: string) =>
  database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,NULL,?,?)").bind(crypto.randomUUID(), accountId, kind, title, href, at);
const changed = (to: Envelope["to"] = "all"): Envelope => ({ to, event: { type: "changed" } });

/** An admin creates a group, optionally with its first players. */
export async function createGroup(deps: GroupDeps, admin: GroupViewer, body: unknown): Promise<{ ok: true; id: string; added: number } | Failure> {
  const input = (body && typeof body === "object" ? body : {}) as { name?: unknown; accountIds?: unknown; audience?: unknown };
  const name = groupName(input.name);
  if (!name.ok) return fail(400, name.error);
  const id = crypto.randomUUID(), at = iso(nowOf(deps));
  await deps.database.prepare("INSERT INTO message_groups(id, name, created_by, created_at) VALUES (?, ?, ?, ?)").bind(id, name.name, admin.id, at).run();
  let added = 0;
  if (input.accountIds !== undefined || input.audience !== undefined) {
    const result = await addMembers(deps, admin, id, { accountIds: input.accountIds, audience: input.audience });
    if (!result.ok) {
      // Players were asked for but none could be added: take the empty group back so the admin sees the error, not a group with nobody in it.
      await deps.database.prepare("DELETE FROM message_groups WHERE id = ?").bind(id).run();
      return result;
    }
    added = result.added;
  }
  await publishWith(deps, () => [{ conversation: STAFF_INBOX, events: [changed("staff")] }]);
  return { ok: true, id, added };
}

/** An admin renames a group (`name`) or archives or restores it (`archived`). */
export async function updateGroup(deps: GroupDeps, admin: GroupViewer, groupId: string, body: unknown): Promise<{ ok: true; group: GroupInfo } | Failure> {
  const access = await groupAccess(deps.database, groupId, admin);
  if (!access) return fail(404, GROUP_ERRORS.notFound);
  const input = (body && typeof body === "object" ? body : {}) as { name?: unknown; archived?: unknown };
  const statements: D1PreparedStatement[] = [], at = iso(nowOf(deps));
  if (input.name !== undefined) {
    const name = groupName(input.name);
    if (!name.ok) return fail(400, name.error);
    statements.push(deps.database.prepare("UPDATE message_groups SET name = ? WHERE id = ?").bind(name.name, groupId));
  }
  if (input.archived !== undefined) {
    if (typeof input.archived !== "boolean") return fail(400, "Say whether the group is archived.");
    statements.push(deps.database.prepare(`UPDATE message_groups SET archived_at = ${input.archived ? "COALESCE(archived_at, ?)" : "NULL"} WHERE id = ?`).bind(...(input.archived ? [at, groupId] : [groupId])));
  }
  if (!statements.length) return fail(400, "Nothing to change.");
  await deps.database.batch(statements);
  const fresh = (await groupAccess(deps.database, groupId, admin))!;
  await publishWith(deps, () => [{ conversation: groupConversation(groupId), events: [changed()] }, { conversation: STAFF_INBOX, events: [changed("staff")] }]);
  return { ok: true, group: info(fresh) };
}

/** Age in whole years on `now` from a YYYY-MM-DD date of birth; null when unreadable. */
export function ageOn(dateOfBirth: string | null | undefined, now: number): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateOfBirth ?? "");
  if (!match) return null;
  const today = new Date(now), [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  let age = today.getUTCFullYear() - year;
  if (today.getUTCMonth() + 1 < month || (today.getUTCMonth() + 1 === month && today.getUTCDate() < day)) age--;
  return age;
}

/**
 * Placeholder copy (open question 2: Christian drafts, Nicole reviews before production). Edit the strings here; nothing else depends on them.
 * The email names the group's existence only: no message text, no other member's name.
 */
export const GUARDIAN_MAIL_COPY = {
  subject: "Your child has joined a group chat in the FUTXPERFORM portal",
  lead: (player: string) => `${player} has been added to a group chat with other FUTXPERFORM players and our team in the player portal.`,
  rules: "Our team is in every group. Players cannot share phone numbers, emails or social media handles there, and the team can remove any message.",
  contact: "If you have a question, reply to this email or contact our team.",
} as const;
export function guardianGroupMail(input: { to: string; guardianName: string; playerFirstName: string; baseUrl: string }): Mail {
  const link = new URL("/login", input.baseUrl).href, guardian = input.guardianName.replace(/[\r\n\u2028\u2029]+/g, " ").trim().split(/\s+/)[0] ?? "";
  const player = input.playerFirstName.replace(/[\r\n\u2028\u2029]+/g, " ").trim() || "Your child";
  return { to: input.to, subject: GUARDIAN_MAIL_COPY.subject, ...renderEmail({ preheader: GUARDIAN_MAIL_COPY.subject, logoUrl: emailLogoUrl(link), label: "Group chat", headline: guardian ? `Hi ${guardian}.` : `${GUARDIAN_MAIL_COPY.subject}.`,
    blocks: [emailParagraph(GUARDIAN_MAIL_COPY.lead(player)), emailParagraph(GUARDIAN_MAIL_COPY.rules), emailParagraph(GUARDIAN_MAIL_COPY.contact), emailButton(link, "Open the portal")] }) };
}

/**
 * One guardian email per minor, ever: for each newly added player under 18 (or marked `guardian_required`) with a guardian on file and no notice yet, the notice row is
 * claimed first (so two adds at once send once), then the email goes. A failed send is logged and not retried. Without a mailer nothing is claimed.
 */
async function guardianNotices(deps: GroupDeps, accountIds: readonly string[]): Promise<number> {
  if (!deps.mailer || !deps.baseUrl || !accountIds.length) return 0;
  const database = deps.database, nowMs = nowOf(deps), at = iso(nowMs);
  const results = await inChunks(accountIds, (chunk, marks) => database.prepare(`SELECT p.user_id, p.date_of_birth, p.guardian_required, g.name AS guardian_name, g.email AS guardian_email, a.name AS player_name
    FROM player_profiles p JOIN guardian_contacts g ON g.player_profile_id = p.id JOIN account a ON a.id = p.user_id
    WHERE p.user_id IN (${marks}) AND NOT EXISTS (SELECT 1 FROM group_guardian_notices n WHERE n.account_id = p.user_id)`).bind(...chunk)
    .all<{ user_id: string; date_of_birth: string | null; guardian_required: number; guardian_name: string | null; guardian_email: string | null; player_name: string | null }>().then(rows => rows.results));
  let sent = 0;
  for (const row of results) {
    const age = ageOn(row.date_of_birth, nowMs);
    if (!row.guardian_email || !(row.guardian_required === 1 || (age !== null && age < 18))) continue;
    const claimed = await database.prepare("INSERT INTO group_guardian_notices(account_id, sent_at) VALUES (?, ?) ON CONFLICT(account_id) DO NOTHING").bind(row.user_id, at).run();
    if (claimed.meta.changes !== 1) continue;
    try { await deps.mailer(guardianGroupMail({ to: row.guardian_email, guardianName: row.guardian_name ?? "", playerFirstName: firstName(row.player_name), baseUrl: deps.baseUrl })); sent++; }
    catch { log("group_guardian_email_failed"); }
  }
  return sent;
}

/**
 * An admin adds players: one by one (`accountIds`, from the picker) or by a #266 group (`audience`: live, window or stage), resolved now and not synced after. Only active
 * player accounts; players already in the group are skipped. Going over 200 refuses the whole add (409). Each new member gets one notice and sees the full history at once.
 */
export async function addMembers(deps: GroupDeps, admin: GroupViewer, groupId: string, body: unknown): Promise<{ ok: true; added: number; guardianEmails: number } | Failure> {
  const database = deps.database, access = await groupAccess(database, groupId, admin);
  if (!access) return fail(404, GROUP_ERRORS.notFound);
  if (access.group.archived_at) return fail(409, GROUP_ERRORS.archived);
  const input = (body && typeof body === "object" ? body : {}) as { accountIds?: unknown; audience?: unknown };
  let candidates: string[] = [];
  if (Array.isArray(input.accountIds)) {
    const ids = [...new Set(input.accountIds.filter((id): id is string => typeof id === "string" && ACCOUNT_ID.test(id)))].slice(0, GROUP_MAX_MEMBERS + 1);
    candidates = (await inChunks(ids, (chunk, marks) => database.prepare(`SELECT id FROM account WHERE role = 'player' AND status = 'active' AND id IN (${marks})`).bind(...chunk).all<{ id: string }>().then(rows => rows.results))).map(row => row.id);
  } else if (input.audience !== undefined) {
    const audience = parseAudience(input.audience);
    if (!audience) return fail(400, MESSAGE_ERRORS.audience);
    const group = audienceSql(audience);
    candidates = (await database.prepare(`SELECT a.id FROM account a WHERE ${group.sql} LIMIT ${GROUP_MAX_MEMBERS + 1}`).bind(...group.binds).all<{ id: string }>()).results.map(row => row.id);
  }
  if (!candidates.length) return fail(400, GROUP_ERRORS.nobody);
  const existing = new Set((await database.prepare("SELECT account_id FROM message_group_members WHERE group_id = ?").bind(groupId).all<{ account_id: string }>()).results.map(row => row.account_id));
  const fresh = candidates.filter(id => !existing.has(id));
  if (existing.size + fresh.length > GROUP_MAX_MEMBERS) return fail(409, GROUP_ERRORS.full);
  if (!fresh.length) return { ok: true, added: 0, guardianEmails: 0 };
  const at = iso(nowOf(deps)), href = playerGroupHref(groupId), title = groupAddedTitle(access.group.name);
  await database.batch(fresh.flatMap(id => [
    database.prepare("INSERT INTO message_group_members(group_id, account_id, added_by, added_at) VALUES (?, ?, ?, ?) ON CONFLICT(group_id, account_id) DO NOTHING").bind(groupId, id, admin.id, at),
    notice(database, id, "group_added", title, href, at),
  ]));
  const guardianEmails = await guardianNotices(deps, fresh).catch(() => { log("group_guardian_notices_failed"); return 0; });
  await publishWith(deps, () => [
    { conversation: groupConversation(groupId), events: [changed()] },
    { conversation: STAFF_INBOX, events: [changed("staff")] },
    ...fresh.map(id => ({ conversation: playerInbox(id), events: [changed()] })),
  ]);
  return { ok: true, added: fresh.length, guardianEmails };
}

/** An admin removes a player: they lose all access at once, history included; their open socket is closed and their notices for the group go. */
export async function removeMember(deps: GroupDeps, admin: GroupViewer, groupId: string, accountId: string): Promise<{ ok: true } | Failure> {
  const database = deps.database;
  if (!(await groupAccess(database, groupId, admin)) || !ACCOUNT_ID.test(accountId)) return fail(404, GROUP_ERRORS.notFound);
  const removed = await database.prepare("DELETE FROM message_group_members WHERE group_id = ? AND account_id = ?").bind(groupId, accountId).run();
  if (removed.meta.changes !== 1) return fail(404, "This player is not in the group.");
  await database.prepare("DELETE FROM notifications WHERE account_id = ? AND href = ?").bind(accountId, playerGroupHref(groupId)).run();
  await publishWith(deps, () => [
    { conversation: groupConversation(groupId), events: [{ to: `account:${accountId}`, event: { type: "changed" }, close: true }, changed("staff")] },
    { conversation: playerInbox(accountId), events: [changed()] },
  ]);
  return { ok: true };
}

/** Staff mute or unmute a player: a muted player reads but cannot post. */
export async function setMuted(deps: GroupDeps, staff: GroupViewer, groupId: string, accountId: string, muted: unknown): Promise<{ ok: true } | Failure> {
  if (typeof muted !== "boolean") return fail(400, "Say whether the player is muted.");
  if (!(await groupAccess(deps.database, groupId, staff)) || !ACCOUNT_ID.test(accountId)) return fail(404, GROUP_ERRORS.notFound);
  const at = iso(nowOf(deps));
  const result = await deps.database.prepare(`UPDATE message_group_members SET muted_at = ${muted ? "COALESCE(muted_at, ?)" : "NULL"} WHERE group_id = ? AND account_id = ?`)
    .bind(...(muted ? [at, groupId, accountId] : [groupId, accountId])).run();
  if (result.meta.changes !== 1) return fail(404, "This player is not in the group.");
  await publishWith(deps, () => [{ conversation: groupConversation(groupId), events: [changed(`account:${accountId}`), changed("staff")] }]);
  return { ok: true };
}

/** The message as each side sees it, for the room. */
function messageEnvelopes(row: MessageRow): Envelope[] {
  const event = (viewerSide: "player" | "staff") => {
    const label = senderLabel({ side: viewerSide, accountId: "" }, { side: row.sender_side, accountId: row.sender_account_id, staffName: row.sender_name, playerName: row.player_name ?? row.sender_name }).label;
    return { type: "message" as const, id: row.id, side: row.sender_side, sender: label, body: row.body, createdAt: row.created_at };
  };
  const author = row.sender_account_id ?? undefined;
  return [{ to: "player", author, event: event("player") }, { to: "staff", author, event: event("staff") }];
}

/**
 * A member posts. Players: only in their own groups (404 otherwise), never muted (403), never contact details (400 with the reason). Archived: read only (409). One batch:
 * the message, the group's times, the sender's read time, and one bell notice for each other member who has none open for this group.
 */
export async function sendGroupMessage(deps: GroupDeps, viewer: GroupViewer, groupId: string, body: unknown): Promise<{ ok: true; message: GroupMessage } | Failure> {
  const database = deps.database, access = await groupAccess(database, groupId, viewer);
  if (!access) return fail(404, GROUP_ERRORS.notFound);
  if (access.group.archived_at) return fail(409, GROUP_ERRORS.archived);
  if (viewer.side === "player" && access.member?.muted_at) return fail(403, GROUP_ERRORS.muted);
  const text = messageText((body as { body?: unknown } | undefined)?.body);
  if (!text.ok) return fail(400, text.error);
  if (viewer.side === "player") { const refusal = contactRefusal(text.text); if (refusal) return fail(400, refusal); }
  const id = crypto.randomUUID(), at = iso(nowOf(deps)), href = playerGroupHref(groupId), name = viewer.name ?? (viewer.side === "staff" ? TEAM_NAME : null);
  await database.batch([
    database.prepare("INSERT INTO group_messages(id, group_id, sender_account_id, sender_side, sender_name, body, created_at) VALUES (?,?,?,?,?,?,?)").bind(id, groupId, viewer.id, viewer.side, name, text.text, at),
    viewer.side === "player"
      ? database.prepare("UPDATE message_groups SET last_message_at = ?1, last_player_message_at = ?1 WHERE id = ?2").bind(at, groupId)
      : database.prepare("UPDATE message_groups SET last_message_at = ?1, staff_read_at = ?1 WHERE id = ?2").bind(at, groupId),
    // A player who posts has read the group: their read time, and their open notices for it close.
    ...(viewer.side === "player" ? [database.prepare("UPDATE message_group_members SET read_at = ?, notified_at = NULL WHERE group_id = ? AND account_id = ?").bind(at, groupId, viewer.id),
      database.prepare("UPDATE notifications SET read_at = ? WHERE account_id = ? AND kind IN ('group_message', 'group_added') AND href = ? AND read_at IS NULL").bind(at, viewer.id, href)] : []),
    database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at)
      SELECT lower(hex(randomblob(16))), m.account_id, 'group_message', ?, NULL, ?, ? FROM message_group_members m JOIN account a ON a.id = m.account_id AND a.status = 'active'
      WHERE m.group_id = ? AND m.account_id <> ? AND m.notified_at IS NULL`).bind(groupNoticeTitle(access.group.name), href, at, groupId, viewer.id),
    database.prepare("UPDATE message_group_members SET notified_at = ? WHERE group_id = ? AND account_id <> ? AND notified_at IS NULL").bind(at, groupId, viewer.id),
  ]);
  const row: MessageRow = { id, sender_side: viewer.side, sender_account_id: viewer.id, sender_name: name, player_name: viewer.side === "player" ? viewer.name : null, body: text.text, created_at: at, deleted_at: null };
  await publishWith(deps, async () => [
    { conversation: groupConversation(groupId), events: messageEnvelopes(row) },
    { conversation: STAFF_INBOX, events: [viewer.side === "player" ? { to: "staff", event: { type: "unread", count: await staffUnread(database, { groups: true }) } } : changed("staff")] },
  ]);
  return { ok: true, message: viewMessage(viewer, row) };
}

/** Deletes a message, leaving a tombstone. The author deletes their own; staff delete any. A player cannot delete in an archived group. Deleting twice is fine. */
export async function deleteGroupMessage(deps: GroupDeps, viewer: GroupViewer, groupId: string, messageId: string): Promise<{ ok: true } | Failure> {
  const database = deps.database, access = await groupAccess(database, groupId, viewer);
  if (!access || !ID.test(messageId)) return fail(404, GROUP_ERRORS.notFound);
  const row = await database.prepare("SELECT sender_account_id, deleted_at FROM group_messages WHERE id = ? AND group_id = ?").bind(messageId, groupId).first<{ sender_account_id: string | null; deleted_at: string | null }>();
  if (!row) return fail(404, GROUP_ERRORS.messageNotFound);
  if (viewer.side === "player" && row.sender_account_id !== viewer.id) return fail(403, GROUP_ERRORS.notYours);
  if (viewer.side === "player" && access.group.archived_at) return fail(409, GROUP_ERRORS.archived);
  if (row.deleted_at) return { ok: true };
  await database.prepare("UPDATE group_messages SET body = '', deleted_at = ?, deleted_by = ? WHERE id = ? AND group_id = ? AND deleted_at IS NULL").bind(iso(nowOf(deps)), viewer.id, messageId, groupId).run();
  await publishWith(deps, () => [{ conversation: groupConversation(groupId), events: [{ to: "all", event: { type: "deleted", id: messageId } }] }]);
  return { ok: true };
}

/** The viewer has read the group: a player's read time (their bell notice for it closes, so the next message makes a new one); the team's one read time for the group. */
export async function markGroupRead(deps: GroupDeps, viewer: GroupViewer, groupId: string): Promise<{ ok: true } | Failure> {
  const database = deps.database, access = await groupAccess(database, groupId, viewer);
  if (!access) return fail(404, GROUP_ERRORS.notFound);
  const at = iso(nowOf(deps));
  if (viewer.side === "player") {
    await database.batch([
      database.prepare("UPDATE message_group_members SET read_at = ?, notified_at = NULL WHERE group_id = ? AND account_id = ?").bind(at, groupId, viewer.id),
      database.prepare("UPDATE notifications SET read_at = ? WHERE account_id = ? AND kind IN ('group_message', 'group_added') AND href = ? AND read_at IS NULL").bind(at, viewer.id, playerGroupHref(groupId)),
    ]);
    return { ok: true };
  }
  await database.prepare("UPDATE message_groups SET staff_read_at = ? WHERE id = ?").bind(at, groupId).run();
  await publishWith(deps, async () => [{ conversation: STAFF_INBOX, events: [{ to: "staff", event: { type: "unread", count: await staffUnread(database, { groups: true }) } }] }]);
  return { ok: true };
}

/** A player's unread group messages (for tests and the conversation list's badge). */
export async function playerGroupUnread(database: D1Database, accountId: string): Promise<number> {
  return (await database.prepare(`SELECT ${PLAYER_GROUP_UNREAD_SQL} AS n`).bind(accountId).first<{ n: number }>())?.n ?? 0;
}

/* ---------- The socket ticket ---------- */

/**
 * GET /api/chat/socket?c=<conversation>: who may listen to which room. `dm:<player>`: the player themselves, or staff (an existing player). `group:<id>`: a member, or staff.
 * `inbox`: the team's room for staff, the player's own room for a player. Anything else is 404. The answer is a short-lived signed ticket; the Worker's entry (worker.ts)
 * forwards the upgrade with it to the chat Worker, which refuses an unsigned or expired one. An upgrade that reaches this route (no Worker entry, as under `next dev`) is 503,
 * so the client keeps the 30-second reload.
 */
export async function socketTicket(database: D1Database, viewer: GroupViewer, requested: string): Promise<string | null> {
  if (requested === "inbox") return viewer.side === "staff" ? STAFF_INBOX : playerInbox(viewer.id);
  if (!isConversation(requested)) return null;
  const [kind, id] = requested.split(":") as ["dm" | "group" | "inbox", string];
  if (kind === "dm") {
    if (viewer.side === "player") return id === viewer.id ? dmConversation(id) : null;
    return await threadPlayer(database, id) ? dmConversation(id) : null;
  }
  if (kind === "group") return !viewer.guardian && await groupAccess(database, id, viewer) ? groupConversation(id) : null;
  return null;
}

/* ---------- Routes ---------- */

const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const denied = (user: Viewer | null | undefined) => !user || user.status !== "active" ? answer({ error: "Sign in required." }, 401) : answer({ error: "Not allowed." }, 403);
const OFF = () => answer({ error: "Not found." }, 404);
function sameOrigin(request: Request) { try { requireSameOrigin(request); return true; } catch { return false; } }
const result = (value: { ok: true } & Record<string, unknown> | Failure) => value.ok ? answer(value) : answer({ error: value.error }, value.status);
const guarded = async (event: string, error: string, run: () => Promise<Response>) => { try { return await run(); } catch { log(event); return answer({ error }, 500); } };

export type RouteDeps = GroupDeps & { /** messages_v2: off answers 404 (after the access checks, so a player or a signed-out caller is refused as for any staff route). */ enabled: boolean;
  /** The ticket key (CHAT_SIGNING_KEY, or the development key locally). Undefined: no socket. */ signingKey?: string };

/** Staff routes: an active admin or staff member with the inbox; `manage` also needs `messages.groups`. */
function staffGate(request: Request, deps: RouteDeps, user: Viewer | null | undefined, manage = false): GroupViewer | Response {
  if (request.method !== "GET" && !sameOrigin(request)) return answer({ error: "Not allowed." }, 403);
  const viewer = groupViewer(user);
  if (!viewer || viewer.side !== "staff" || (manage && !viewer.manage)) return denied(user);
  return deps.enabled ? viewer : OFF();
}
/** Player routes: an active player; the group is theirs or 404. */
function playerGate(request: Request, deps: RouteDeps, user: Viewer | null | undefined): GroupViewer | Response {
  if (request.method !== "GET" && !sameOrigin(request)) return answer({ error: "Not allowed." }, 403);
  const viewer = groupViewer(user);
  if (!viewer || viewer.side !== "player") return denied(user);
  // Issue #605: the player's group chats are not a guardian's (the API boundary refuses them first; this keeps the handler safe when called on its own).
  if (viewer.guardian) return answer({ error: PORTAL_REFUSALS.player_only }, 403);
  return deps.enabled ? viewer : OFF();
}

/** GET /api/chat/socket?c=: the signed ticket for one room (staff and players). */
export async function socketRoute(request: Request, deps: RouteDeps, user: Viewer | null | undefined): Promise<Response> {
  const viewer = groupViewer(user);
  if (!viewer) return denied(user);
  if (!deps.enabled) return OFF();
  return guarded("chat_socket_failed", "Live updates are not available. Try again.", async () => {
    const conversation = await socketTicket(deps.database, viewer, new URL(request.url).searchParams.get("c") ?? "");
    if (!conversation) return answer({ error: "Not found." }, 404);
    if (request.headers.get("upgrade")?.toLowerCase() === "websocket" || !deps.signingKey) return answer({ error: "Live updates are not available here. Messages reload every 30 seconds." }, 503);
    return answer({ conversation, ticket: await signTicket(deps.signingKey, { conversation, accountId: viewer.actorId ?? viewer.id, side: viewer.side }, nowOf(deps)) });
  });
}

/** GET /api/messages/conversations[?archived=1]: the team's mixed list. */
export async function staffConversationsRoute(request: Request, deps: RouteDeps, user: Viewer | null | undefined) {
  const viewer = staffGate(request, deps, user);
  if (viewer instanceof Response) return viewer;
  return guarded("messages_conversations_failed", "The conversations could not be loaded. Try again.", async () =>
    answer({ conversations: await staffConversations(deps.database, viewer, { archived: new URL(request.url).searchParams.get("archived") === "1" }), unread: await staffUnread(deps.database, { groups: true }) }));
}

/**
 * Issue #533: GET /api/chat/unread: the signed-in account's Messages badge count, `{ unread }` (the team's for staff, the player's own for a player; group chats included).
 * The light read behind a live "changed" event or a read, in place of a server refresh of the whole page. messages_v2 only.
 */
export async function unreadRoute(request: Request, deps: RouteDeps, user: Viewer | null | undefined) {
  const viewer = groupViewer(user);
  if (!viewer) return denied(user);
  if (!deps.enabled) return OFF();
  return guarded("messages_unread_failed", "The unread count could not be loaded. Try again.", async () =>
    answer({ unread: viewer.side === "staff" ? await staffUnread(deps.database, { groups: true }) : await playerUnread(deps.database, viewer.id, { groups: !viewer.guardian, guardianId: viewer.actorId }) }));
}

/** GET and POST /api/messages/groups: POST `{ name, accountIds? | audience? }` creates a group (admins with messages.groups). GET lists the active groups (staff). */
export async function groupsRoute(request: Request, deps: RouteDeps, user: Viewer | null | undefined) {
  const viewer = staffGate(request, deps, user, request.method !== "GET");
  if (viewer instanceof Response) return viewer;
  if (request.method === "GET") return guarded("message_groups_failed", "The groups could not be loaded. Try again.", async () => answer({ groups: (await staffConversations(deps.database, viewer)).filter(row => row.kind === "group") }));
  const body = await request.json().catch(() => undefined);
  return guarded("message_group_create_failed", "The group could not be created. Try again.", async () => result(await createGroup(deps, viewer, body)));
}

/** GET /api/messages/groups/candidates?q=&group=: active players for the picker (admins with messages.groups). */
export async function candidatesRoute(request: Request, deps: RouteDeps, user: Viewer | null | undefined) {
  const viewer = staffGate(request, deps, user, true);
  if (viewer instanceof Response) return viewer;
  const params = new URL(request.url).searchParams;
  return guarded("message_group_candidates_failed", "Players could not be searched. Try again.", async () => answer({ players: await groupCandidates(deps.database, params.get("q") ?? "", params.get("group") ?? undefined) }));
}

/** GET, POST and PATCH /api/messages/groups/<id>: the thread and members (staff), a message `{ body }` (staff), `{ name?, archived? }` (admins with messages.groups). */
export async function staffGroupRoute(request: Request, deps: RouteDeps, user: Viewer | null | undefined, groupId: string) {
  const viewer = staffGate(request, deps, user, request.method === "PATCH");
  if (viewer instanceof Response) return viewer;
  if (request.method === "GET") return guarded("message_group_failed", "The group could not be loaded. Try again.", async () => {
    const access = await groupAccess(deps.database, groupId, viewer);
    return access ? answer({ ...await groupThread(deps.database, access, viewer), members: await groupMembers(deps.database, groupId) }) : answer({ error: GROUP_ERRORS.notFound }, 404);
  });
  const body = await request.json().catch(() => undefined);
  if (request.method === "PATCH") return guarded("message_group_update_failed", "The group could not be changed. Try again.", async () => result(await updateGroup(deps, viewer, groupId, body)));
  return guarded("message_group_send_failed", "The message could not be sent. Try again.", async () => result(await sendGroupMessage(deps, viewer, groupId, body)));
}

/** POST, PATCH and DELETE /api/messages/groups/<id>/members: add `{ accountIds } | { audience }` and remove `?accountId=` (admins with messages.groups); mute `{ accountId, muted }` (staff). */
export async function membersRoute(request: Request, deps: RouteDeps, user: Viewer | null | undefined, groupId: string) {
  const viewer = staffGate(request, deps, user, request.method !== "PATCH");
  if (viewer instanceof Response) return viewer;
  if (request.method === "DELETE") return guarded("message_group_remove_failed", "The player could not be removed. Try again.", async () => result(await removeMember(deps, viewer, groupId, new URL(request.url).searchParams.get("accountId") ?? "")));
  const body = await request.json().catch(() => undefined) as { accountId?: unknown; muted?: unknown } | undefined;
  if (request.method === "PATCH") return guarded("message_group_mute_failed", "The player could not be muted. Try again.", async () => result(await setMuted(deps, viewer, groupId, typeof body?.accountId === "string" ? body.accountId : "", body?.muted)));
  return guarded("message_group_add_failed", "The players could not be added. Try again.", async () => result(await addMembers(deps, viewer, groupId, body)));
}

/** POST /api/messages/groups/<id>/read and /api/player/messages/groups/<id>/read. */
export async function groupReadRoute(request: Request, deps: RouteDeps, user: Viewer | null | undefined, groupId: string, side: "player" | "staff") {
  const viewer = side === "staff" ? staffGate(request, deps, user) : playerGate(request, deps, user);
  if (viewer instanceof Response) return viewer;
  return guarded("message_group_read_failed", "Could not mark as read.", async () => result(await markGroupRead(deps, viewer, groupId)));
}

/** DELETE /api/messages/groups/<id>/messages/<message> (staff: any) and /api/player/messages/groups/<id>/messages/<message> (players: their own). */
export async function deleteMessageRoute(request: Request, deps: RouteDeps, user: Viewer | null | undefined, groupId: string, messageId: string, side: "player" | "staff") {
  const viewer = side === "staff" ? staffGate(request, deps, user) : playerGate(request, deps, user);
  if (viewer instanceof Response) return viewer;
  return guarded("message_group_delete_failed", "The message could not be deleted. Try again.", async () => result(await deleteGroupMessage(deps, viewer, groupId, messageId)));
}

/** GET /api/player/messages/conversations: the player's mixed list and unread count. */
export async function playerConversationsRoute(request: Request, deps: RouteDeps, user: Viewer | null | undefined) {
  const viewer = playerGate(request, deps, user);
  if (viewer instanceof Response) return viewer;
  return guarded("player_conversations_failed", "Your conversations could not be loaded. Try again.", async () => answer({ conversations: await playerConversations(deps.database, viewer) }));
}

/** GET and POST /api/player/messages/groups/<id>: a member's group thread and a new message `{ body }`. Any group the player is not in is 404. */
export async function playerGroupRoute(request: Request, deps: RouteDeps, user: Viewer | null | undefined, groupId: string) {
  const viewer = playerGate(request, deps, user);
  if (viewer instanceof Response) return viewer;
  if (request.method === "GET") return guarded("player_group_failed", "The group could not be loaded. Try again.", async () => {
    const access = await groupAccess(deps.database, groupId, viewer);
    return access ? answer(await groupThread(deps.database, access, viewer)) : answer({ error: GROUP_ERRORS.notFound }, 404);
  });
  const body = await request.json().catch(() => undefined);
  return guarded("player_group_send_failed", "The message could not be sent. Try again.", async () => result(await sendGroupMessage(deps, viewer, groupId, body)));
}
