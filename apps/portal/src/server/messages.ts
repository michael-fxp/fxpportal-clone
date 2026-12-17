import { actorIdOf, actorNameOf, actsAsGuardian, guardianOf } from "@/lib/portal-context";
import {
  ANNOUNCEMENT_NOTICE_TITLE, EMAIL_AFTER_MS, EMAIL_EVERY_MS, MESSAGE_ERRORS, PLAYER_MESSAGES_HREF, TEAM_NAME, audienceLabel, audienceValue, canAnnounce, canUseInbox, guardianNoticeTitle,
  isPlayer, isSupportContext, messageText, parseAudience, playerNoticeTitle, roleOfMessage, staffNoticeTitle, staffThreadHref,
} from "@/lib/messages";
import type { Audience, SenderRole, SupportContext, Viewer } from "@/lib/messages";
import { GATE_SQL } from "@/lib/payment-plan";
import { guardianThreadReadStatements, guardianThreadUnread } from "./guardian-reads";
import { emailButton, emailLogoUrl, emailParagraph, renderEmail } from "@/lib/email-layout";
import type { Mail } from "@/lib/approval-notice";
import { requireSameOrigin } from "./security";
import { PICKER_SEARCH_CAP, searchText } from "@/lib/search-term";
import { containsSql } from "./sql-text";
import { supportMessagingEnabled } from "./support-messaging";
import { ACCOUNT_ID, STAFF_INBOX, dmConversation, playerInbox } from "@fxp/portal-chat/protocol";
import type { Delivery } from "@fxp/portal-chat/protocol";
import type { Publisher } from "./chat";
import { clubCardData } from "@/lib/club-card";
import type { CardPlan } from "@/lib/club-card";
import { readCvAnswers } from "@/lib/cv-answers";
import { readAnswersRow } from "./cv-answers";

/**
 * Issue #266: messaging (migration 0067). Every read and write checks access here, on the server, from the session's account; never from the body.
 * - A player has one thread with the FXP team. A player reads only their own thread and the announcements stored for them; another player's thread is never addressable
 *   by a player (the player routes take no thread id). Staff routes take a player account id: a non-player or unknown account is 404.
 * - Admins and staff read every thread and reply as "FXP team" (name kept). Closers and parents are refused. Only admins post announcements.
 * - In-app notices: a staff message notifies the player; a player message notifies the active admins (the bell is for players, admins and highlight editors, #89 and plan 0094);
 *   every staff member sees the unread count on the Messages item. An announcement notifies each recipient once. Logs carry an event name only.
 * - Email: a staff message the player has not read after 15 minutes sends one email, at most one an hour per thread (`runMessageEmails`, called by the 15-minute cron).
 *   No email for player messages or announcements.
 * Issue #375: with the messages_v2 switch on, the routes get a `publish` and `groups`: after each write the new message goes live to the conversation's open sockets (the
 * player's view and the team's view separately, so a player never receives a staff name), and the unread counts include group chats. Off: nothing changes.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const iso = (ms: number) => new Date(ms).toISOString();

export type MessageDeps = { database: D1Database; now?: () => number; /** Issue #375: live delivery (messages_v2 on). */ publish?: Publisher; /** Issue #375: count group chats in the unread counts (messages_v2 on). */ groups?: boolean };
/** Publishes, building the deliveries only when there is a publisher. Never throws. */
async function publishWith(deps: MessageDeps, build: () => Promise<Delivery[]>) {
  if (!deps.publish) return;
  let deliveries: Delivery[];
  try { deliveries = await build(); } catch { log("chat_publish_failed"); return; }
  await deps.publish(deliveries);
}
const nowOf = (deps: MessageDeps) => (deps.now ?? Date.now)();

/* ---------- Reads ---------- */

export type ThreadMessage = { id: string; side: "player" | "staff"; /** Issue #604: who wrote it. A guardian's message has side "player" (it is the player's side of the thread). */ role: SenderRole;
  /** The player sees "FXP team" for staff; the team sees the staff member's name. */ sender: string; body: string; createdAt: string;
  /** Issue #420, the team's view: a team message the viewing staff member sent (their name is not shown on it). Issue #604, the player's and the guardian's view: a message the viewer wrote ("You"). */ mine?: boolean;
  /** Issue #438, the team's view only: the screen a player's message was sent from (a `SupportContext` key), else null. */ context?: string | null };
export type PlayerAnnouncement = { id: string; body: string; createdAt: string; read: boolean };
export type PlayerMessages = { messages: ThreadMessage[]; announcements: PlayerAnnouncement[]; unread: number;
  /** Issue #563: when the team last read the thread (the "Seen" receipt on the player's screen), or null. Read only. */ staffReadAt: string | null };
type MessageRow = { id: string; sender_side: "player" | "staff"; sender_role: string | null; sender_account_id: string | null; sender_name: string | null; body: string; created_at: string; context: string | null };
const THREAD_LIMIT = 500;

const threadRows = (database: D1Database, accountId: string) =>
  database.prepare(`SELECT * FROM (SELECT id, sender_side, sender_role, sender_account_id, sender_name, body, created_at, context, rowid AS r FROM messages WHERE player_account_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ${THREAD_LIMIT})
    ORDER BY created_at ASC, r ASC`).bind(accountId).all<MessageRow>().then(rows => rows.results);

/**
 * What the player or a guardian sees of a message. Staff are "FXP team"; the viewer's own are "You"; the other side is named: the player by their account name, a guardian by the
 * name stored on the message (kept after an unlink). `viewerId` is the signed-in account (a guardian's own, else the player's).
 */
function sharedMessage(row: MessageRow, thread: { playerId: string; playerName: string }, viewerId: string): ThreadMessage {
  const by = roleOfMessage(row.sender_side, row.sender_role);
  const mine = by === "player" ? viewerId === thread.playerId : by === "guardian" && !!row.sender_account_id && row.sender_account_id === viewerId;
  const sender = by === "staff" ? TEAM_NAME : mine ? "You" : by === "guardian" ? row.sender_name?.trim() || "Guardian" : thread.playerName;
  return { id: row.id, side: row.sender_side, role: by, sender, body: row.body, createdAt: row.created_at, mine };
}

/**
 * The player's own thread and announcements, newest announcement first. Only the session's account is read. Issue #604: `guardianId` (the guardian's own account, when one acts for
 * the player) reads the thread as that guardian: the same messages, "You" on their own, the guardian's unread count (the team's messages since they last read, no announcements: those
 * stay with the player) and no announcements.
 */
export async function playerMessages(database: D1Database, accountId: string, { groups = false, guardianId }: { groups?: boolean; guardianId?: string } = {}): Promise<PlayerMessages> {
  const [rows, announcements, unread, thread, player] = await Promise.all([
    threadRows(database, accountId),
    guardianId ? Promise.resolve([]) : database.prepare(`SELECT a.id, a.body, a.created_at, r.read_at FROM announcement_recipients r JOIN announcements a ON a.id = r.announcement_id WHERE r.account_id = ?
      ORDER BY a.created_at DESC LIMIT 50`).bind(accountId).all<{ id: string; body: string; created_at: string; read_at: string | null }>().then(result => result.results),
    playerUnread(database, accountId, { groups, guardianId }),
    database.prepare("SELECT staff_read_at FROM message_threads WHERE player_account_id = ?").bind(accountId).first<{ staff_read_at: string | null }>(),
    database.prepare("SELECT name FROM account WHERE id = ?").bind(accountId).first<{ name: string | null }>(),
  ]);
  const shared = { playerId: accountId, playerName: player?.name?.trim() || "Player" };
  return {
    messages: rows.map(row => sharedMessage(row, shared, guardianId ?? accountId)),
    announcements: announcements.map(row => ({ id: row.id, body: row.body, createdAt: row.created_at, read: !!row.read_at })),
    unread,
    staffReadAt: thread?.staff_read_at ?? null,
  };
}

/**
 * Issue #375: a player's unread group messages: messages from others, not deleted, after the member last read the group (or joined it: the history before is not unread),
 * in groups that are not archived.
 */
export const PLAYER_GROUP_UNREAD_SQL = `(SELECT COUNT(*) FROM message_group_members mm JOIN message_groups g ON g.id = mm.group_id AND g.archived_at IS NULL
  JOIN group_messages gm ON gm.group_id = mm.group_id AND gm.deleted_at IS NULL AND gm.created_at > COALESCE(mm.read_at, mm.added_at) AND COALESCE(gm.sender_account_id, '') <> mm.account_id
  WHERE mm.account_id = ?1)`;
/** Issue #375: the team's unread groups: a player wrote after the team last read the group. */
export const STAFF_GROUP_UNREAD_SQL = "(SELECT COUNT(*) FROM message_groups WHERE archived_at IS NULL AND last_player_message_at IS NOT NULL AND last_player_message_at > COALESCE(staff_read_at, ''))";

/**
 * The player's unread count: staff messages after the player last read the thread, and announcements not read yet; with `groups` (messages_v2), group messages too.
 * Issue #604: for a guardian (`guardianId`, their own account) it is the team's messages after the guardian last read the child's thread: their own read state, no announcements, no groups.
 */
export async function playerUnread(database: D1Database, accountId: string, { groups = false, guardianId }: { groups?: boolean; guardianId?: string } = {}): Promise<number> {
  if (guardianId) return guardianThreadUnread(database, guardianId, accountId);
  const row = await database.prepare(`SELECT
    (SELECT COUNT(*) FROM messages m JOIN message_threads t ON t.player_account_id = m.player_account_id
      WHERE m.player_account_id = ?1 AND m.sender_side = 'staff' AND m.created_at > COALESCE(t.player_read_at, '')) +
    (SELECT COUNT(*) FROM announcement_recipients WHERE account_id = ?1 AND read_at IS NULL)${groups ? ` + ${PLAYER_GROUP_UNREAD_SQL}` : ""} AS n`).bind(accountId).first<{ n: number }>();
  return row?.n ?? 0;
}

/** The team's unread count: threads whose newest player message came after the team last read them; with `groups` (messages_v2), unread groups too. */
export async function staffUnread(database: D1Database, { groups = false }: { groups?: boolean } = {}): Promise<number> {
  const row = await database.prepare(`SELECT (SELECT COUNT(*) FROM message_threads WHERE last_player_message_at IS NOT NULL AND last_player_message_at > COALESCE(staff_read_at, ''))${groups ? ` + ${STAFF_GROUP_UNREAD_SQL}` : ""} AS n`).first<{ n: number }>();
  return row?.n ?? 0;
}

/** The player behind an account id, for the staff thread: an existing player account, else null (404). */
export type ThreadPlayer = { accountId: string; name: string; contactId: string | null; active: boolean;
  /** Issue #438 (`support_messaging` on, `staffThread` only): the newest registration, so the team can open it when there is no player record to open. */ submissionId?: string | null };
const CONTACT_SQL = `COALESCE((SELECT contact_id FROM player_account_contacts WHERE account_id = a.id),
  (SELECT ghl_contact_id FROM onboarding_submissions WHERE player_account_id = a.id AND ghl_contact_id IS NOT NULL ORDER BY submitted_at DESC LIMIT 1))`;
/** A route segment can arrive still percent-encoded (`%40` for `@`); account ids never contain `%`. The account id, or "" when it cannot be one. */
export function routeAccountId(raw: string): string {
  let accountId = raw;
  try { if (raw.includes("%")) accountId = decodeURIComponent(raw); } catch { return ""; }
  return ACCOUNT_ID.test(accountId) ? accountId : "";
}
export async function threadPlayer(database: D1Database, raw: string): Promise<ThreadPlayer | null> {
  const accountId = routeAccountId(raw);
  if (!accountId) return null;
  const row = await database.prepare(`SELECT a.id, a.name, a.status, ${CONTACT_SQL} AS contact_id FROM account a WHERE a.id = ? AND a.role = 'player'`).bind(accountId)
    .first<{ id: string; name: string | null; status: string; contact_id: string | null }>();
  return row ? { accountId: row.id, name: row.name?.trim() || "Player", contactId: row.contact_id, active: row.status === "active" } : null;
}

/** Issue #420: the chat header's line under the player's name, from D1 only (no GHL call): null when the player has none. */
export type PlayerFacts = { position: string | null; country: string | null };
export type StaffThread = { player: ThreadPlayer & PlayerFacts; messages: ThreadMessage[]; /** Issue #420: when the player last read the thread (the read receipt), or null. */ playerReadAt: string | null };

const FACTS_PLAN_SQL = `SELECT p.playing_level, p.target_country, p.profile_json, NULL AS regions_json, NULL AS window1_level FROM onboarding_submissions s
  JOIN payment_plans p ON p.submission_id = s.id WHERE s.player_account_id = ? AND s.flow_version = 2 ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`;
/**
 * Issue #420: the player's position and country as the club card picks them (#232): the CV answers (submitted, else the draft), then the closer form's lead profile of the
 * newest registration. A read that fails leaves the field out; it never fails the thread.
 */
export async function playerFacts(database: D1Database, player: Pick<ThreadPlayer, "accountId" | "contactId">): Promise<PlayerFacts> {
  const [row, plan] = await Promise.all([
    player.contactId ? readAnswersRow(database, player.contactId).catch(() => null) : Promise.resolve(null),
    database.prepare(FACTS_PLAN_SQL).bind(player.accountId).first<CardPlan>().catch(() => null),
  ]);
  const card = clubCardData({ contactId: player.contactId ?? "", audience: "player", today: iso(Date.now()).slice(0, 10), answers: row ? readCvAnswers(row.submitted_answers ?? row.answers) : null, plan });
  return { position: card.position?.name || null, country: card.nationality?.name || null };
}

/**
 * A thread as the team sees it (the staff member's name on each staff message). Null: not a player account. Issue #420: `viewerId` marks the viewer's own team messages
 * (`mine`); with the player's position and country, and their read time.
 */
export async function staffThread(database: D1Database, accountId: string, viewerId?: string): Promise<StaffThread | null> {
  const player = await threadPlayer(database, accountId);
  if (!player) return null;
  const [rows, facts, read, messaging] = await Promise.all([
    threadRows(database, player.accountId),
    playerFacts(database, player),
    database.prepare("SELECT player_read_at FROM message_threads WHERE player_account_id = ?").bind(player.accountId).first<{ player_read_at: string | null }>(),
    supportMessagingEnabled(database),
  ]);
  // Issue #438: with `support_messaging` off the thread is as before: no registration, no screen a message came from.
  const submission = messaging ? await database.prepare("SELECT id FROM onboarding_submissions WHERE player_account_id = ? ORDER BY submitted_at DESC, rowid DESC LIMIT 1").bind(player.accountId).first<{ id: string }>() : null;
  return {
    player: { ...player, ...facts, ...(messaging ? { submissionId: submission?.id ?? null } : {}) }, playerReadAt: read?.player_read_at ?? null,
    messages: rows.map(row => {
      const by = roleOfMessage(row.sender_side, row.sender_role);
      return { id: row.id, side: row.sender_side, role: by, sender: by === "staff" ? row.sender_name?.trim() || TEAM_NAME : by === "guardian" ? row.sender_name?.trim() || "Guardian" : player.name, body: row.body,
        createdAt: row.created_at, mine: by === "staff" && !!viewerId && row.sender_account_id === viewerId, ...(messaging ? { context: row.context } : {}) };
    }),
  };
}

export type InboxRow = { accountId: string; name: string; preview: string; lastSide: "player" | "staff"; /** Issue #604: who wrote the newest message. */ lastRole: SenderRole; lastAt: string; unread: boolean; /** Issue #419: the player's messages since the team last read the thread. */ unreadCount: number;
  /** Issue #438 (`support_messaging` on): the payment gate still holds this player's pages (the layout's own rule, `playerGate`), so the team can put payment help first. Absent with it off. */ paymentPending?: boolean };
/** The team's inbox: unread threads first, then newest first. The preview is the newest message, cut to 120 characters. Issue #419: with each thread's unread count. */
export async function inbox(database: D1Database): Promise<InboxRow[]> {
  const messaging = await supportMessagingEnabled(database);
  const { results } = await database.prepare(`SELECT t.player_account_id AS id, a.name, t.last_message_at,
      (t.last_player_message_at IS NOT NULL AND t.last_player_message_at > COALESCE(t.staff_read_at, '')) AS unread,
      (SELECT COUNT(*) FROM messages m WHERE m.player_account_id = t.player_account_id AND m.sender_side = 'player' AND m.created_at > COALESCE(t.staff_read_at, '')) AS unread_count,
      (SELECT m.body FROM messages m WHERE m.player_account_id = t.player_account_id ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS body,
      (SELECT m.sender_side FROM messages m WHERE m.player_account_id = t.player_account_id ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS side,
      (SELECT m.sender_role FROM messages m WHERE m.player_account_id = t.player_account_id ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS role${messaging ? `,
      COALESCE((SELECT NOT ${GATE_SQL} FROM onboarding_submissions s WHERE s.player_account_id = t.player_account_id ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1), 0) AS pending` : ""}
    FROM message_threads t JOIN account a ON a.id = t.player_account_id ORDER BY unread DESC, t.last_message_at DESC LIMIT 200`)
    .all<{ id: string; name: string | null; last_message_at: string; unread: number; unread_count: number; body: string | null; side: "player" | "staff" | null; role: string | null; pending?: number }>();
  return results.map(row => {
    const text = (row.body ?? "").replace(/\s+/g, " ").trim();
    return { accountId: row.id, name: row.name?.trim() || "Player", preview: text.length > 120 ? `${text.slice(0, 119)}…` : text, lastSide: row.side ?? "player", lastRole: roleOfMessage(row.side ?? "player", row.role), lastAt: row.last_message_at, unread: !!row.unread, unreadCount: row.unread ? Math.max(1, row.unread_count) : 0, ...(messaging ? { paymentPending: !!row.pending } : {}) };
  });
}

/* ---------- Writes ---------- */

export type SendResult = { ok: true; message: ThreadMessage } | { ok: false; status: 400 | 404; error: string };

const ensureThread = (database: D1Database, accountId: string, at: string) =>
  database.prepare("INSERT INTO message_threads(player_account_id, created_at, last_message_at) VALUES (?, ?, ?) ON CONFLICT(player_account_id) DO NOTHING").bind(accountId, at, at);
const notice = (database: D1Database, accountId: string, kind: string, title: string, href: string, at: string) =>
  database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,NULL,?,?)").bind(crypto.randomUUID(), accountId, kind, title, href, at);

/** The player writes to the FXP team, in their own thread. The message, the thread's times and the admins' notices are one batch; the player has read their own thread. */
/**
 * Issue #605: when a guardian writes for the player, `actorId` and `actorName` are the guardian's own (the sender of the row); the thread is the player's.
 * Issue #604: the row says who wrote it (`sender_role` 'player' or 'guardian'). A guardian's message does not mark the thread read for the player (`player_read_at` is the player's
 * own, and the team's "Seen" receipt shows it); it is read for that guardian only (`guardian_reads`). The admins' bell notice names the guardian and the player.
 */
export async function sendPlayerMessage(deps: MessageDeps, player: { id: string; name?: string | null; actorId?: string; actorName?: string | null }, body: unknown): Promise<SendResult> {
  const text = messageText((body as { body?: unknown } | undefined)?.body);
  if (!text.ok) return { ok: false, status: 400, error: text.error };
  // Issue #438: the screen the message was sent from; a key we do not know is dropped, never stored.
  const sentFrom = (body as { context?: unknown } | undefined)?.context, context: SupportContext | null = isSupportContext(sentFrom) ? sentFrom : null;
  const database = deps.database, at = iso(nowOf(deps)), id = crypto.randomUUID(), name = player.name?.trim() || "a player";
  const guardian = actsAsGuardian(player), role: SenderRole = guardian ? "guardian" : "player", authorId = actorIdOf(player), authorName = actorNameOf(player);
  await database.batch([
    ensureThread(database, player.id, at),
    database.prepare("INSERT INTO messages(id, player_account_id, sender_side, sender_role, sender_account_id, sender_name, body, created_at, context) VALUES (?,?,'player',?,?,?,?,?,?)").bind(id, player.id, role, authorId, authorName, text.text, at, context),
    database.prepare(`UPDATE message_threads SET last_message_at = ?1, last_player_message_at = ?1${guardian ? "" : ", player_read_at = ?1"} WHERE player_account_id = ?2`).bind(at, player.id),
    ...(guardian ? guardianThreadReadStatements(database, authorId, player.id, at) : []),
    database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at)
      SELECT lower(hex(randomblob(16))), id, 'message', ?, NULL, ?, ? FROM account WHERE role = 'admin' AND status = 'active'`)
      .bind(guardian ? guardianNoticeTitle(authorName ?? "", name) : staffNoticeTitle(name), staffThreadHref(player.id), at),
  ]);
  // Issue #375: live. The player's side (the player and any guardian: each socket gets `mine` from the author, so the sender is named for the others) and the team's view; the team's
  // unread count. Issue #604: the event says who wrote it. No unread count goes to the player's side: only the team's messages are unread for them.
  const event = { type: "message" as const, id, side: "player" as const, role, body: text.text, createdAt: at };
  const sender = guardian ? authorName?.trim() || "Guardian" : player.name?.trim() || "Player";
  await publishWith(deps, async () => [
    { conversation: dmConversation(player.id), events: [{ to: "player", author: authorId, event: { ...event, sender } }, { to: "staff", author: authorId, event: { ...event, sender, ...(context ? { context } : {}) } }] },
    { conversation: STAFF_INBOX, events: [{ to: "staff", event: { type: "unread", count: await staffUnread(database, { groups: deps.groups }) } }] },
  ]);
  return { ok: true, message: { id, side: "player", role, sender: "You", body: text.text, createdAt: at, mine: true } };
}

/** A staff member replies as the FXP team. Refused for an account that is not an active player (404). The team has read the thread; the player gets a notice. */
export async function sendStaffMessage(deps: MessageDeps, staff: { id: string; name?: string | null }, accountId: string, body: unknown): Promise<SendResult> {
  const player = await threadPlayer(deps.database, accountId);
  if (!player || !player.active) return { ok: false, status: 404, error: "This player was not found." };
  const text = messageText((body as { body?: unknown } | undefined)?.body);
  if (!text.ok) return { ok: false, status: 400, error: text.error };
  const database = deps.database, at = iso(nowOf(deps)), id = crypto.randomUUID(), name = staff.name?.trim() || TEAM_NAME;
  await database.batch([
    ensureThread(database, accountId, at),
    database.prepare("INSERT INTO messages(id, player_account_id, sender_side, sender_role, sender_account_id, sender_name, body, created_at) VALUES (?,?,'staff','staff',?,?,?,?)").bind(id, accountId, staff.id, name, text.text, at),
    database.prepare("UPDATE message_threads SET last_message_at = ?1, last_staff_message_at = ?1, staff_read_at = ?1 WHERE player_account_id = ?2").bind(at, accountId),
    notice(database, accountId, "message", playerNoticeTitle(), PLAYER_MESSAGES_HREF, at),
  ]);
  // Issue #375: live. The player sees "FXP team", the team sees the staff member's name; the player's badge gets their new count.
  // Issue #604: a linked guardian's count is their own, so the player's room reloads its badge from the server for the whole player side; the player's socket gets its count at once.
  const event = { type: "message" as const, id, side: "staff" as const, role: "staff" as const, body: text.text, createdAt: at };
  const linked = await database.prepare("SELECT 1 AS n FROM parent_links WHERE player_account_id = ?").bind(accountId).first().catch(() => null);
  await publishWith(deps, async () => [
    { conversation: dmConversation(accountId), events: [{ to: "player", author: staff.id, event: { ...event, sender: TEAM_NAME } }, { to: "staff", author: staff.id, event: { ...event, sender: name } }] },
    { conversation: playerInbox(accountId), events: [
      { to: `account:${accountId}`, event: { type: "unread", count: await playerUnread(database, accountId, { groups: deps.groups }) } },
      ...(linked ? [{ to: "player" as const, event: { type: "changed" as const } }] : []),
    ] },
    { conversation: STAFF_INBOX, events: [{ to: "staff", event: { type: "changed" } }] },
  ]);
  return { ok: true, message: { id, side: "staff", role: "staff", sender: name, body: text.text, createdAt: at, mine: true } };
}

/**
 * The player has read their thread and every announcement; their message notices are read too. Issue #375: `announcements` (the messages_v2 list page, where the thread
 * has its own page) reads the announcements and their notices only.
 */
export async function markPlayerRead(deps: MessageDeps, accountId: string, scope: "all" | "announcements" = "all") {
  const database = deps.database, at = iso(nowOf(deps));
  await database.batch([
    ...(scope === "all" ? [database.prepare("UPDATE message_threads SET player_read_at = ? WHERE player_account_id = ?").bind(at, accountId)] : []),
    database.prepare("UPDATE announcement_recipients SET read_at = ? WHERE account_id = ? AND read_at IS NULL").bind(at, accountId),
    database.prepare(`UPDATE notifications SET read_at = ? WHERE account_id = ? AND kind IN (${scope === "all" ? "'message', " : ""}'announcement') AND read_at IS NULL`).bind(at, accountId),
  ]);
  // Issue #420: the team's open thread reloads, so its read receipt turns to "Seen" live.
  if (scope === "all") await publishWith(deps, async () => [{ conversation: dmConversation(accountId), events: [{ to: "staff", event: { type: "changed" } }] }]);
}

/**
 * Issue #604: a guardian has read their child's thread (and the bell's message notices). Only the guardian's own read state changes: the player's `player_read_at` (the team's "Seen"
 * receipt, the unread email) and their notices stay as they are. A parent not linked to the child changes nothing.
 */
export async function markGuardianRead(deps: MessageDeps, guardianId: string, accountId: string) {
  await deps.database.batch(guardianThreadReadStatements(deps.database, guardianId, accountId, iso(nowOf(deps))));
}

/** The team has read a player's thread; the reader's own notices for it are read too. */
export async function markStaffRead(deps: MessageDeps, staff: { id: string }, accountId: string) {
  const database = deps.database, at = iso(nowOf(deps));
  await database.batch([
    database.prepare("UPDATE message_threads SET staff_read_at = ? WHERE player_account_id = ?").bind(at, accountId),
    database.prepare("UPDATE notifications SET read_at = ? WHERE account_id = ? AND kind = 'message' AND href = ? AND read_at IS NULL").bind(at, staff.id, staffThreadHref(accountId)),
  ]);
  // Issue #375: every staff member's badge follows the team's read.
  await publishWith(deps, async () => [{ conversation: STAFF_INBOX, events: [{ to: "staff", event: { type: "unread", count: await staffUnread(database, { groups: deps.groups }) } }] }]);
}

/* ---------- Announcements ---------- */

/** The newest submission's facts per player: live (a new-flow profile live, or an admin-set stage), window 1 of the plan and the stage. */
const LIVE_SQL = `(EXISTS (SELECT 1 FROM player_stages ps WHERE ps.account_id = a.id) OR (SELECT x.profile_live_at FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id
  LEFT JOIN payment_plan_extras x ON x.submission_id = s.id WHERE s.player_account_id = a.id AND s.flow_version = 2 ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1) IS NOT NULL)`;
const WINDOW_SQL = `(SELECT pw.window1 FROM onboarding_submissions s JOIN plan_pathway pw ON pw.submission_id = s.id WHERE s.player_account_id = a.id ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1)`;
const STAGE_SQL = "COALESCE((SELECT ps.stage FROM player_stages ps WHERE ps.account_id = a.id), 1)";
/** The recipients of a group, as SQL over `account a`, and its binds. Only active live players. */
export function audienceSql(audience: Audience): { sql: string; binds: unknown[] } {
  const base = `a.role = 'player' AND a.status = 'active' AND ${LIVE_SQL}`;
  if (audience.kind === "window") return { sql: `${base} AND ${WINDOW_SQL} = ?`, binds: [audience.window] };
  if (audience.kind === "stage") return { sql: `${base} AND ${STAGE_SQL} = ?`, binds: [audience.stage] };
  return { sql: base, binds: [] };
}

/** The groups an admin can pick, with how many players each reaches now. */
export type AudienceOptions = { live: number; windows: { value: string; count: number }[]; stages: { stage: number; count: number }[] };
export async function audienceOptions(database: D1Database): Promise<AudienceOptions> {
  const { sql } = audienceSql({ kind: "live" });
  const { results } = await database.prepare(`SELECT ${WINDOW_SQL} AS window1, ${STAGE_SQL} AS stage FROM account a WHERE ${sql}`).all<{ window1: string | null; stage: number }>();
  const windows = new Map<string, number>(), stages = new Map<number, number>();
  for (const row of results) {
    if (row.window1) windows.set(row.window1, (windows.get(row.window1) ?? 0) + 1);
    stages.set(row.stage, (stages.get(row.stage) ?? 0) + 1);
  }
  return {
    live: results.length,
    windows: [...windows].sort(([a], [b]) => a.localeCompare(b)).map(([value, count]) => ({ value, count })),
    stages: [1, 2, 3, 4, 5].map(stage => ({ stage, count: stages.get(stage) ?? 0 })),
  };
}

export type AnnounceResult = { ok: true; id: string; recipients: number } | { ok: false; status: 400 | 409; error: string };
/**
 * An admin posts an announcement. The group is resolved now: the recipients are stored with the announcement, each gets one in-app notice, and the count is kept,
 * all in one batch. A group with nobody in it is refused (409) and nothing is stored.
 */
export async function postAnnouncement(deps: MessageDeps, admin: { id: string; name?: string | null }, body: unknown): Promise<AnnounceResult> {
  const input = (body && typeof body === "object" ? body : {}) as { body?: unknown; audience?: unknown };
  const audience = parseAudience(input.audience);
  if (!audience) return { ok: false, status: 400, error: MESSAGE_ERRORS.audience };
  const text = messageText(input.body);
  if (!text.ok) return { ok: false, status: 400, error: text.error };
  const database = deps.database, group = audienceSql(audience);
  const count = (await database.prepare(`SELECT COUNT(*) AS n FROM account a WHERE ${group.sql}`).bind(...group.binds).first<{ n: number }>())?.n ?? 0;
  if (!count) return { ok: false, status: 409, error: MESSAGE_ERRORS.nobody };
  const id = crypto.randomUUID(), at = iso(nowOf(deps));
  await database.batch([
    database.prepare("INSERT INTO announcements(id, audience, audience_value, body, author_account_id, author_name, recipient_count, created_at) VALUES (?,?,?,?,?,?,0,?)")
      .bind(id, audience.kind, audienceValue(audience), text.text, admin.id, admin.name?.trim() || null, at),
    database.prepare(`INSERT INTO announcement_recipients(announcement_id, account_id) SELECT ?, a.id FROM account a WHERE ${group.sql}`).bind(id, ...group.binds),
    database.prepare("UPDATE announcements SET recipient_count = (SELECT COUNT(*) FROM announcement_recipients WHERE announcement_id = ?1) WHERE id = ?1").bind(id),
    database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at)
      SELECT lower(hex(randomblob(16))), r.account_id, 'announcement', ?, NULL, ?, ? FROM announcement_recipients r WHERE r.announcement_id = ?`).bind(ANNOUNCEMENT_NOTICE_TITLE, PLAYER_MESSAGES_HREF, at, id),
  ]);
  const stored = await database.prepare("SELECT recipient_count AS n FROM announcements WHERE id = ?").bind(id).first<{ n: number }>();
  return { ok: true, id, recipients: stored?.n ?? count };
}

/** Issue #419: the newest announcement (its text and time), for the Announcements row of the staff inbox; null before the first one. */
export async function latestAnnouncement(database: D1Database): Promise<{ body: string; createdAt: string } | null> {
  const row = await database.prepare("SELECT body, created_at FROM announcements ORDER BY created_at DESC LIMIT 1").first<{ body: string; created_at: string }>();
  return row ? { body: row.body, createdAt: row.created_at } : null;
}

export type AnnouncementRow = { id: string; body: string; audience: string; author: string; recipients: number; read: number; createdAt: string };
/** The announcements sent, newest first, with how many recipients have read each. */
export async function listAnnouncements(database: D1Database): Promise<AnnouncementRow[]> {
  const { results } = await database.prepare(`SELECT a.id, a.body, a.audience, a.audience_value, a.author_name, a.recipient_count, a.created_at,
    (SELECT COUNT(*) FROM announcement_recipients r WHERE r.announcement_id = a.id AND r.read_at IS NOT NULL) AS read_count
    FROM announcements a ORDER BY a.created_at DESC LIMIT 100`).all<{ id: string; body: string; audience: string; audience_value: string | null; author_name: string | null; recipient_count: number; read_count: number; created_at: string }>();
  return results.map(row => ({ id: row.id, body: row.body, audience: audienceLabel(row.audience, row.audience_value), author: row.author_name || "An admin", recipients: row.recipient_count, read: row.read_count, createdAt: row.created_at }));
}

/* ---------- The unread email ---------- */

export type MessageMailDeps = MessageDeps & { mailer?: (mail: Mail) => Promise<void>; baseUrl: string };
export const UNREAD_MAIL_SUBJECT = "You have a new message";
/** The email names no message text: the player signs in to read it. Issue #602 (R3.1 spec 6.10): the main layout, word for word. */
export function unreadMessageMail(input: { to: string; firstName: string; baseUrl: string }): Mail {
  const link = new URL(PLAYER_MESSAGES_HREF, input.baseUrl).href;
  const first = input.firstName.replace(/[\r\n\u2028\u2029]+/g, " ").trim();
  return { to: input.to, subject: UNREAD_MAIL_SUBJECT, ...renderEmail({ preheader: UNREAD_MAIL_SUBJECT, logoUrl: emailLogoUrl(link), label: "New message", headline: first ? `${first}, you have a new message.` : "You have a new message.",
    blocks: [emailParagraph("Our team sent you a message in your portal. Sign in to read it and reply."), emailButton(link, "Open messages")] }) };
}

/**
 * The scheduled email (every 15 minutes, with the payment jobs): for each thread whose newest staff message is at least 15 minutes old, not read by the player and not
 * emailed yet, one email, at most one an hour per thread. The thread is claimed first by a conditional update, so two runs at once send once; a failed send is logged
 * and not retried (a missed email is preferred to a duplicate). Without a mailer nothing is claimed.
 */
export async function runMessageEmails(deps: MessageMailDeps): Promise<{ messageEmails: number }> {
  if (!deps.mailer) return { messageEmails: 0 };
  const database = deps.database, nowMs = nowOf(deps), at = iso(nowMs), due = iso(nowMs - EMAIL_AFTER_MS), hourAgo = iso(nowMs - EMAIL_EVERY_MS);
  const { results } = await database.prepare(`SELECT t.player_account_id AS id, a.email, a.name FROM message_threads t JOIN account a ON a.id = t.player_account_id AND a.role = 'player' AND a.status = 'active'
    WHERE t.last_staff_message_at IS NOT NULL AND t.last_staff_message_at <= ?1 AND t.last_staff_message_at > COALESCE(t.player_read_at, '')
      AND t.last_staff_message_at > COALESCE(t.player_emailed_at, '') AND (t.player_emailed_at IS NULL OR t.player_emailed_at <= ?2) LIMIT 100`)
    .bind(due, hourAgo).all<{ id: string; email: string | null; name: string | null }>();
  let sent = 0;
  for (const row of results) {
    if (!row.email) continue;
    const claimed = await database.prepare(`UPDATE message_threads SET player_emailed_at = ?1 WHERE player_account_id = ?2 AND last_staff_message_at > COALESCE(player_read_at, '')
      AND (player_emailed_at IS NULL OR player_emailed_at <= ?3)`).bind(at, row.id, hourAgo).run();
    if (claimed.meta.changes !== 1) continue;
    try {
      await deps.mailer(unreadMessageMail({ to: row.email, firstName: row.name?.trim().split(/\s+/)[0] ?? "", baseUrl: deps.baseUrl }));
      sent++;
    } catch { log("message_email_failed"); }
  }
  return { messageEmails: sent };
}

/* ---------- Routes ---------- */

const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const denied = (user: Viewer | null | undefined) => !user || user.status !== "active" ? answer({ error: "Sign in required." }, 401) : answer({ error: "Not allowed." }, 403);
function sameOrigin(request: Request) { try { requireSameOrigin(request); return true; } catch { return false; } }
const guarded = async (event: string, error: string, run: () => Promise<Response>) => {
  try { return await run(); } catch { log(event); return answer({ error }, 500); }
};

/** GET and POST /api/player/messages: the player's own thread (POST `{ body }` sends). Players only. */
export async function playerMessagesRoute(request: Request, deps: MessageDeps, user: Viewer | null | undefined): Promise<Response> {
  if (request.method !== "GET" && !sameOrigin(request)) return answer({ error: "Not allowed." }, 403);
  if (!isPlayer(user)) return denied(user);
  if (request.method === "GET") return guarded("player_messages_failed", "Your messages could not be loaded. Try again.", async () => answer(await playerMessages(deps.database, user!.id, { groups: deps.groups, guardianId: guardianOf(user!) })));
  const body = await request.json().catch(() => undefined);
  return guarded("player_message_failed", "The message could not be sent. Try again.", async () => {
    const result = await sendPlayerMessage(deps, user!, body);
    return result.ok ? answer({ ok: true, message: result.message }) : answer({ error: result.error }, result.status);
  });
}

/** POST /api/player/messages/read: the player has read their thread and announcements. */
export async function playerReadRoute(request: Request, deps: MessageDeps, user: Viewer | null | undefined): Promise<Response> {
  if (!sameOrigin(request)) return answer({ error: "Not allowed." }, 403);
  if (!isPlayer(user)) return denied(user);
  // Issue #604: a guardian's read is their own (`guardian_reads`); the announcements stay with the player.
  if (actsAsGuardian(user!)) return guarded("player_messages_read_failed", "Could not mark as read.", async () => {
    if (new URL(request.url).searchParams.get("scope") !== "announcements") await markGuardianRead(deps, user!.actorId!, user!.id);
    return answer({ ok: true });
  });
  const scope = new URL(request.url).searchParams.get("scope") === "announcements" ? "announcements" : "all";
  return guarded("player_messages_read_failed", "Could not mark as read.", async () => { await markPlayerRead(deps, user!.id, scope); return answer({ ok: true }); });
}

/** GET /api/messages: the team's inbox. Admins and staff. */
export async function inboxRoute(request: Request, deps: MessageDeps, user: Viewer | null | undefined): Promise<Response> {
  if (!canUseInbox(user)) return denied(user);
  return guarded("messages_inbox_failed", "The inbox could not be loaded. Try again.", async () => answer({ threads: await inbox(deps.database), unread: await staffUnread(deps.database, { groups: deps.groups }) }));
}

/** Issue #419: an active player to start a thread with (New message), by name or email (2 characters at least, 20 at most). Read only; works with messages_v2 on or off. */
export type PlayerMatch = { accountId: string; name: string; email: string };
export async function searchPlayers(database: D1Database, query: string): Promise<PlayerMatch[]> {
  const text = searchText(query.replace(/\s+/g, " "), PICKER_SEARCH_CAP);
  if (text.length < 2) return [];
  const { results } = await database.prepare(`SELECT a.id, a.name, a.email FROM account a WHERE a.role = 'player' AND a.status = 'active' AND (${containsSql("a.name", "?1")} OR ${containsSql("a.email", "?1")})
    ORDER BY lower(a.name), a.id LIMIT 20`).bind(text).all<{ id: string; name: string | null; email: string | null }>();
  return results.map(row => ({ accountId: row.id, name: row.name?.trim() || "Player", email: row.email ?? "" }));
}

/** GET /api/messages/players?q=: active players for the New message picker. Admins and staff with the inbox. */
export async function playerSearchRoute(request: Request, deps: MessageDeps, user: Viewer | null | undefined): Promise<Response> {
  if (!canUseInbox(user)) return denied(user);
  return guarded("messages_player_search_failed", "Players could not be searched. Try again.", async () => answer({ players: await searchPlayers(deps.database, new URL(request.url).searchParams.get("q") ?? "") }));
}

const NOT_FOUND = () => answer({ error: "This player was not found." }, 404);
/**
 * A player addressing a thread by id (their own or another's) is refused like every staff API (403, the plan 0067 guard in player-access.test.ts): players have only their own
 * thread, at /api/player/messages, which takes no id. The page /messages/<id> is not found for a player.
 */
const threadDenied = (user: Viewer | null | undefined) => denied(user);

/** GET and POST /api/messages/<player account id>: a thread for the team (POST `{ body }` replies). Admins and staff; an unknown or non-player account is 404. */
export async function staffThreadRoute(request: Request, deps: MessageDeps, user: Viewer | null | undefined, rawAccountId: string): Promise<Response> {
  const accountId = routeAccountId(rawAccountId);
  if (request.method !== "GET" && !sameOrigin(request)) return answer({ error: "Not allowed." }, 403);
  if (!canUseInbox(user)) return threadDenied(user);
  if (request.method === "GET") return guarded("messages_thread_failed", "The thread could not be loaded. Try again.", async () => {
    const thread = await staffThread(deps.database, accountId, user!.id);
    return thread ? answer(thread) : NOT_FOUND();
  });
  const body = await request.json().catch(() => undefined);
  return guarded("messages_reply_failed", "The message could not be sent. Try again.", async () => {
    const result = await sendStaffMessage(deps, user!, accountId, body);
    return result.ok ? answer({ ok: true, message: result.message }) : answer({ error: result.error }, result.status);
  });
}

/** POST /api/messages/<player account id>/read: the team has read the thread. */
export async function staffReadRoute(request: Request, deps: MessageDeps, user: Viewer | null | undefined, rawAccountId: string): Promise<Response> {
  const accountId = routeAccountId(rawAccountId);
  if (!sameOrigin(request)) return answer({ error: "Not allowed." }, 403);
  if (!canUseInbox(user)) return threadDenied(user);
  return guarded("messages_staff_read_failed", "Could not mark as read.", async () => {
    if (!(await threadPlayer(deps.database, accountId))) return NOT_FOUND();
    await markStaffRead(deps, user!, accountId);
    return answer({ ok: true });
  });
}

/** GET and POST /api/messages/announcements: the list (admins and staff read) and a new announcement (admins only, `{ body, audience }`). */
export async function announcementsRoute(request: Request, deps: MessageDeps, user: Viewer | null | undefined): Promise<Response> {
  if (request.method !== "GET" && !sameOrigin(request)) return answer({ error: "Not allowed." }, 403);
  if (request.method === "GET") {
    if (!canUseInbox(user)) return denied(user);
    return guarded("announcements_failed", "Announcements could not be loaded. Try again.", async () => answer({ announcements: await listAnnouncements(deps.database) }));
  }
  if (!canAnnounce(user)) return denied(user);
  const body = await request.json().catch(() => undefined);
  return guarded("announcement_failed", "The announcement could not be sent. Try again.", async () => {
    const result = await postAnnouncement(deps, user!, body);
    return result.ok ? answer({ ok: true, id: result.id, recipients: result.recipients }) : answer({ error: result.error }, result.status);
  });
}
