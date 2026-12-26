import { can } from "./permissions";
import { isStage, stageName } from "./player-stage";
import { windowLabel } from "./pathway";
import type { SenderRole } from "@fxp/portal-chat/protocol";
export type { SenderRole };

/**
 * Issue #266: messaging inside the portal, pure. Direct messages between a player and the FXP team, and one-way announcements from an admin to a group of players
 * (owner decision, 25 Nov 2026). No player-to-player chat; parents see nothing.
 * - Who: a player reads and writes only their own thread; admins and staff (every hub) read every thread and reply as "FXP team" (their name kept for the team).
 *   Closers have no inbox (Senior Developer: admin and staff only). Only admins post announcements.
 * - Text only, 1 to 2,000 characters.
 */
export const MESSAGE_MAX = 2000;
export const TEAM_NAME = "FXP team";
/** Issue #563 (owner decision): the team's name on the player's screens only. Staff screens, notices and emails keep `TEAM_NAME`. */
export const PLAYER_TEAM_NAME = "FUTXPERFORM Team";
export const PLAYER_MESSAGES_HREF = "/player/messages";
export const STAFF_MESSAGES_HREF = "/messages";
export const staffThreadHref = (accountId: string) => `${STAFF_MESSAGES_HREF}/${encodeURIComponent(accountId)}`;
/** The unread "new message" email waits this long, and goes at most once an hour per thread. */
export const EMAIL_AFTER_MS = 15 * 60_000;
export const EMAIL_EVERY_MS = 60 * 60_000;

/** Issue #438: the screens that link to the player's thread (`lib/support-target.ts`), and the label the team sees ("Sent from: <label>"). A message stores the key (`messages.context`). */
export const SUPPORT_CONTEXT_LABEL = {
  "payment-trouble": "payment screen",
  released: "released offer screen",
  "contacts-card": "contacts card",
  "next-window": "next window button",
} as const;
export type SupportContext = keyof typeof SUPPORT_CONTEXT_LABEL;
export const isSupportContext = (value: unknown): value is SupportContext => typeof value === "string" && Object.hasOwn(SUPPORT_CONTEXT_LABEL, value);
/** "Sent from: payment screen" for a stored key; null for none or an unknown key. */
export const sentFromNote = (context: string | null | undefined): string | null => (isSupportContext(context) ? `Sent from: ${SUPPORT_CONTEXT_LABEL[context]}` : null);

/** `actorId` (issue #605): the guardian's own account when a guardian acts for this player; absent for anyone else. */
export type Viewer = { id: string; role: string; status: string; mustChangePassword?: boolean | number | null; name?: string | null; actorId?: string; actorName?: string };
/** Admins and staff read the inbox and reply. */
export const canUseInbox = (user: Viewer | null | undefined) => !!user && user.status === "active" && !user.mustChangePassword && can(user, "messages.inbox");
/** Only admins post announcements. */
export const canAnnounce = (user: Viewer | null | undefined) => !!user && user.status === "active" && !user.mustChangePassword && can(user, "messages.announce");
/** A player reads and writes their own thread. */
export const isPlayer = (user: Viewer | null | undefined) => !!user && user.status === "active" && !user.mustChangePassword && can(user, "player.self");

export const MESSAGE_ERRORS = {
  empty: "Write a message first.",
  long: `Keep the message to ${MESSAGE_MAX.toLocaleString("en-GB")} characters.`,
  audience: "Choose who gets the announcement.",
  nobody: "No player is in this group yet, so nothing was sent.",
} as const;

/** The message text: trimmed, refused when empty or over 2,000 characters. */
export function messageText(value: unknown): { ok: true; text: string } | { ok: false; error: string } {
  const text = typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim() : "";
  if (!text) return { ok: false, error: MESSAGE_ERRORS.empty };
  if (text.length > MESSAGE_MAX) return { ok: false, error: MESSAGE_ERRORS.long };
  return { ok: true, text };
}

/** An announcement's group: every live player, the players of one window (window 1 of the plan, YYYY-01 or YYYY-07) or the players at one stage. */
export type Audience = { kind: "live" } | { kind: "window"; window: string } | { kind: "stage"; stage: 1 | 2 | 3 | 4 | 5 };
const WINDOW_KEY = /^\d{4}-(01|07)$/;
export function parseAudience(value: unknown): Audience | null {
  const input = (value && typeof value === "object" ? value : {}) as { kind?: unknown; window?: unknown; stage?: unknown };
  if (input.kind === "live") return { kind: "live" };
  if (input.kind === "window" && typeof input.window === "string" && WINDOW_KEY.test(input.window)) return { kind: "window", window: input.window };
  if (input.kind === "stage" && isStage(input.stage)) return { kind: "stage", stage: input.stage };
  return null;
}
export const audienceValue = (audience: Audience) => audience.kind === "window" ? audience.window : audience.kind === "stage" ? String(audience.stage) : null;
/** "All live players", "Players for Early 2027 (Jan to Mar)", "Players at stage 2: Actively being presented". */
export function audienceLabel(kind: string, value: string | null): string {
  if (kind === "window" && value) return `Players for ${windowLabel(value)}`;
  const stage = Number(value);
  if (kind === "stage" && isStage(stage)) return `Players at stage ${stage}: ${stageName(stage)}`;
  return "All live players";
}

/** The in-app notices. Titles carry no message text. */
export const playerNoticeTitle = () => `New message from the ${TEAM_NAME}`;
export const staffNoticeTitle = (playerName: string) => `New message from ${playerName.trim() || "a player"}`;
/** Issue #604: a guardian wrote to the team in their child's thread: the bell names both. */
export const guardianNoticeTitle = (guardianName: string, playerName: string) => `New message from ${guardianName.trim() || "a guardian"}, guardian of ${playerName.trim() || "a player"}`;
export const ANNOUNCEMENT_NOTICE_TITLE = "New announcement from the FXP team";

/**
 * Issue #604: who wrote a stored 1:1 message. `sender_role` is NULL on every message from before migration 0121, which reads as its side ('player' is a Player), so old messages
 * show the Player badge with no repair.
 */
export const roleOfMessage = (side: "player" | "staff", stored: string | null | undefined): SenderRole => stored === "guardian" || stored === "player" || stored === "staff" ? stored : side;
/** Issue #604: the badge the team sees by the name of an incoming message (a Player's or a Guardian's); none on the team's own messages. */
export const SENDER_BADGES = { player: { label: "Player", tone: "neutral" }, guardian: { label: "Guardian", tone: "info" } } as const;
export const senderBadge = (by: SenderRole | undefined) => (by === "player" || by === "guardian" ? SENDER_BADGES[by] : undefined);

/** "24 Nov, 10:02" in the zone (the browser's once the page is on screen; UTC before, so the server and the first client render agree). */
export function messageTime(at: string, zone = "UTC"): string {
  const time = Date.parse(at);
  if (Number.isNaN(time)) return "";
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(time));
  } catch { return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(time)); }
}

/* ---------- Issue #420: the staff chat pane's times, day lines and read receipt ---------- */

const formatIn = (zone: string, options: Intl.DateTimeFormatOptions, locale = "en-GB") => {
  try { return new Intl.DateTimeFormat(locale, { timeZone: zone, ...options }); } catch { return new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options }); }
};
/** "10:02" in the zone: the clock time under a chat bubble (its day is on the day line above). "" for a bad time. */
export function messageClock(at: string, zone = "UTC"): string {
  const time = Date.parse(at);
  return Number.isNaN(time) ? "" : formatIn(zone, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(time));
}
/** The day (YYYY-MM-DD) a moment falls on in the zone, or "" for a bad time. */
export function dayIn(at: string | number, zone = "UTC"): string {
  const time = typeof at === "number" ? at : Date.parse(at);
  return Number.isNaN(time) ? "" : formatIn(zone, { year: "numeric", month: "2-digit", day: "2-digit" }, "en-CA").format(new Date(time));
}
/** A day line's label: "Today", "Yesterday", else "Dec 1, 2026". `day` and `today` are YYYY-MM-DD in the viewer's zone. */
export function dayLabel(day: string, today: string): string {
  if (day === today) return "Today";
  const yesterday = new Date(Date.parse(`${today}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  if (day === yesterday) return "Yesterday";
  const time = Date.parse(`${day}T12:00:00Z`);
  return Number.isNaN(time) ? day : new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(new Date(time));
}
/** The thread with a day line before the first message of each day (in the viewer's zone). */
export function withDayLines<T extends { dateTime: string }>(items: readonly T[], zone: string, now: number): (T | { divider: string; key: string; dateTime: string })[] {
  const today = dayIn(now, zone), out: (T | { divider: string; key: string; dateTime: string })[] = [];
  let last = "";
  for (const item of items) {
    const day = dayIn(item.dateTime, zone);
    if (day && day !== last) out.push({ divider: dayLabel(day, today), key: day, dateTime: day });
    if (day) last = day;
    out.push(item);
  }
  return out;
}
/**
 * The read receipt of a direct thread: under the newest team message only, "Seen" once the player's read time is at or after it, else "Sent". Null without a team message.
 * Answers the id of that message and whether it was seen.
 */
export function readReceipt(messages: readonly { id: string; side: "player" | "staff"; createdAt: string }[], playerReadAt: string | null): { id: string; seen: boolean } | null {
  const last = [...messages].reverse().find(message => message.side === "staff");
  if (!last) return null;
  const read = playerReadAt ? Date.parse(playerReadAt) : Number.NaN, sent = Date.parse(last.createdAt);
  return { id: last.id, seen: !Number.isNaN(read) && !Number.isNaN(sent) && read >= sent };
}

/** "Seen 11:45" today, "Seen 3 Dec, 11:45" on an earlier day: the receipt's time in the viewer's zone. */
export const seenTime = (at: string, zone: string, now: number) => (dayIn(at, zone) === dayIn(now, zone) ? messageClock(at, zone) : messageTime(at, zone));
type ChatMessage = { id: string; side: "player" | "staff"; /** Issue #604: absent reads as the side. */ role?: SenderRole; sender: string; body: string; createdAt: string; mine?: boolean; context?: string | null };
/**
 * Issue #420: a direct thread in the team's chat pane: the player's messages on the left, the team's on the right with the name only on another staff member's message, the
 * clock time under each (the day is on the day line), and the read receipt under the newest team message.
 */
export function staffChatItems(messages: readonly ChatMessage[], playerReadAt: string | null, zone: string, now: number) {
  const receipt = readReceipt(messages, playerReadAt);
  return withDayLines(messages.map(message => ({
    id: message.id, mine: message.side === "staff", sender: message.sender, body: message.body, time: messageClock(message.createdAt, zone), dateTime: message.createdAt,
    // Issue #604: an incoming message shows its sender's name and Player or Guardian badge; the team's own show no badge, and a name only for another staff member.
    showSender: message.side === "player" || !message.mine, badge: senderBadge(roleOfMessage(message.side, message.role)),
    ...(message.side === "player" && sentFromNote(message.context) ? { note: sentFromNote(message.context)! } : {}),
    ...(receipt?.id === message.id ? { receipt: receipt.seen && playerReadAt ? { seen: true, time: seenTime(playerReadAt, zone, now), dateTime: playerReadAt } : { seen: false } } : {}),
  })), zone, now);
}

/**
 * Issue #420: a group in the team's chat pane: the players' messages on the left with their names, the team's on the right (the name only on another staff member's), the
 * clock time under each and day lines. The team may delete any message; a deleted one keeps its row.
 */
export function staffGroupChatItems(messages: readonly (ChatMessage & { mine: boolean; deleted: boolean })[], zone: string, now: number) {
  return withDayLines(messages.map(message => ({
    id: message.id, mine: message.side === "staff", sender: message.sender, body: message.body, time: messageClock(message.createdAt, zone), dateTime: message.createdAt,
    deleted: message.deleted, canDelete: true, showSender: !message.mine,
  })), zone, now);
}

/* ---------- Issue #563: the player's Messages screens (times, the team's name, the thread with day lines and the read receipt) ---------- */

/** One plain space before AM/PM: some engines put a narrow or non-breaking space there. */
const plainSpaces = (text: string) => text.replace(/[\u202f\u00a0]/g, " ");
/** "Dec 15, 05:51 AM" in the zone (en-US, 12-hour): the player's screens. "" for a bad time. The team keeps `messageTime` ("15 Dec, 05:51"). */
export function playerMessageTime(at: string, zone = "UTC"): string {
  const time = Date.parse(at);
  return Number.isNaN(time) ? "" : plainSpaces(formatIn(zone, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }, "en-US").format(new Date(time)));
}
/** "05:51 AM" in the zone: the clock time over a bubble on the player's screens (its day is on the day line above). "" for a bad time. */
export function playerMessageClock(at: string, zone = "UTC"): string {
  const time = Date.parse(at);
  return Number.isNaN(time) ? "" : plainSpaces(formatIn(zone, { hour: "2-digit", minute: "2-digit", hour12: true }, "en-US").format(new Date(time)));
}
/** A list preview as the player sees it: a leading "FXP team: " becomes "FUTXPERFORM Team: ". */
export const playerPreview = (preview: string) => (preview.startsWith(`${TEAM_NAME}: `) ? `${PLAYER_TEAM_NAME}: ${preview.slice(TEAM_NAME.length + 2)}` : preview);

type PlayerChatMessage = { id: string; mine: boolean; sender: string; /** A team message: shown as "FUTXPERFORM Team". */ team: boolean; body: string; createdAt: string; deleted?: boolean; canDelete?: boolean };
/**
 * The read receipt on the player's screens: under the player's newest message (not deleted), "Seen" once the team has read the conversation at or after it (`staffReadAt`)
 * or has written after it, else "Sent". Null without a message of the player's.
 */
export function playerReceipt(messages: readonly PlayerChatMessage[], staffReadAt: string | null): { id: string; seen: boolean; at: string | null } | null {
  let index = messages.length - 1;
  while (index >= 0 && !(messages[index].mine && !messages[index].deleted)) index--;
  if (index < 0) return null;
  const last = messages[index], sent = Date.parse(last.createdAt), read = staffReadAt ? Date.parse(staffReadAt) : Number.NaN;
  if (!Number.isNaN(read) && !Number.isNaN(sent) && read >= sent) return { id: last.id, seen: true, at: staffReadAt };
  const reply = messages.slice(index + 1).find(message => message.team);
  return { id: last.id, seen: !!reply, at: reply?.createdAt ?? null };
}
/** "Seen 05:51 AM" today, "Seen Dec 3, 05:51 AM" on an earlier day (the player's format). */
const playerSeenTime = (at: string, zone: string, now: number) => (dayIn(at, zone) === dayIn(now, zone) ? playerMessageClock(at, zone) : playerMessageTime(at, zone));
/**
 * Issue #563: a conversation on the player's screens (the team thread or a group): the team as "FUTXPERFORM Team", the player's own messages as "You" on the right, day lines
 * before each day's first message with the clock time over each bubble, and the read receipt under the player's newest message.
 */
export function playerChatItems(messages: readonly PlayerChatMessage[], staffReadAt: string | null, zone: string, now: number) {
  const receipt = playerReceipt(messages, staffReadAt);
  return withDayLines(messages.map(message => ({
    id: message.id, mine: message.mine, sender: message.team ? PLAYER_TEAM_NAME : message.mine ? "You" : message.sender, body: message.body, dateTime: message.createdAt,
    time: playerMessageClock(message.createdAt, zone),
    ...(message.deleted ? { deleted: true } : {}), ...(message.canDelete ? { canDelete: true } : {}),
    ...(receipt?.id === message.id ? { receipt: receipt.seen && receipt.at ? { seen: true, time: playerSeenTime(receipt.at, zone, now), dateTime: receipt.at } : { seen: false } } : {}),
  })), zone, now);
}

/* ---------- Issue #375: group chats and live messages (behind the messages_v2 switch) ---------- */

/** The switch: portal_settings `messages_v2` = "on", or the env value MESSAGES_V2=on. Off: no socket, no groups, #266 as it was. */
export const MESSAGES_V2_SETTING = "messages_v2";
export const GROUP_MAX_MEMBERS = 200;
export const GROUP_NAME_MAX = 60;
export const DELETED_LABEL = "Message deleted";
export const PLAYER_TEAM_HREF = "/player/messages/team";
export const staffGroupHref = (groupId: string) => `${STAFF_MESSAGES_HREF}/groups/${encodeURIComponent(groupId)}`;
export const playerGroupHref = (groupId: string) => `${PLAYER_MESSAGES_HREF}/groups/${encodeURIComponent(groupId)}`;

/** Admins create, rename and archive groups and add or remove players. */
export const canManageGroups = (user: Viewer | null | undefined) => !!user && user.status === "active" && !user.mustChangePassword && can(user, "messages.groups");

export const GROUP_ERRORS = {
  name: `Give the group a name of 1 to ${GROUP_NAME_MAX} characters.`,
  full: `A group holds at most ${GROUP_MAX_MEMBERS} players.`,
  nobody: "Choose at least one active player.",
  archived: "This group is archived, so it is read only.",
  muted: "You are muted in this group, so you can read but not post.",
  notFound: "This group was not found.",
  messageNotFound: "This message was not found.",
  notYours: "You can delete only your own messages.",
} as const;

/** A group's name: trimmed, single spaced, 1 to 60 characters. */
export function groupName(value: unknown): { ok: true; name: string } | { ok: false; error: string } {
  const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return name && name.length <= GROUP_NAME_MAX ? { ok: true, name } : { ok: false, error: GROUP_ERRORS.name };
}

/**
 * The contact filter (follows #364: no WhatsApp on player screens). A player's group message that shares a way to reach them outside the portal is refused with the reason:
 * a phone number (7 or more digits, with or without spaces, dots, dashes or brackets, a + or 00 prefix), an email (also "name (at) site"), a link to WhatsApp, Instagram,
 * Telegram or Snapchat, or an @handle. Dates (2026-12-04, 04/12/2026), times, scores and years are not phone numbers. Staff messages and 1:1 threads are not checked.
 * Pure: the reason, or null when the text may be posted.
 */
export const CONTACT_REFUSALS = {
  phone: "Phone numbers cannot be shared in group chats. To reach the FXP team, use your own Messages thread.",
  email: "Email addresses cannot be shared in group chats. To reach the FXP team, use your own Messages thread.",
  link: "Links to WhatsApp, Instagram, Telegram or Snapchat cannot be shared in group chats.",
  handle: "Social media handles (such as @name) cannot be shared in group chats.",
} as const;
const SOCIAL_LINK = /(?:wa\.me|whatsapp\.com|chat\.whatsapp|api\.whatsapp|instagram\.com|instagr\.am|ig\.me|t\.me\/|telegram\.(?:me|org|dog)|snapchat\.com|snap\.com\/add)/i;
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}|[A-Z0-9._%+-]+\s*[([]\s*at\s*[)\]]\s*[A-Z0-9-]+/i;
const HANDLE = /(?:^|[^A-Za-z0-9_.@])@[A-Za-z0-9_](?:[A-Za-z0-9_.]{1,29})/;
const DATE_OR_TIME = /\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b|\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b|\b\d{1,2}:\d{2}(?::\d{2})?\b/g;
const PHONE_RUN = /(?:\+|\b00)?\d[\d\s().-]{5,}\d/g;
export type ContactKind = keyof typeof CONTACT_REFUSALS;
export function contactKind(text: string): ContactKind | null {
  if (SOCIAL_LINK.test(text)) return "link";
  if (EMAIL.test(text)) return "email";
  const withoutDates = text.replace(DATE_OR_TIME, " ");
  for (const run of withoutDates.match(PHONE_RUN) ?? []) if ((run.match(/\d/g) ?? []).length >= 7) return "phone";
  if (HANDLE.test(text)) return "handle";
  return null;
}
export const contactRefusal = (text: string): string | null => { const kind = contactKind(text); return kind ? CONTACT_REFUSALS[kind] : null; };

/** The first name of a full name ("Player" when blank). Players see other players by first name only. */
export const firstName = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || "Player";

/**
 * The sender of a group message as this viewer must see it. A player never gets a staff member's name: every staff message is "FXP team" (with the team badge); other
 * players by first name; their own as "You". Staff see the staff member's name (the #266 rule) and the player's full name.
 */
export type GroupSender = { side: "player" | "staff"; accountId: string | null; staffName: string | null; playerName: string | null };
export function senderLabel(viewer: { side: "player" | "staff"; accountId: string }, sender: GroupSender): { label: string; team: boolean } {
  if (sender.side === "staff") return viewer.side === "player" ? { label: TEAM_NAME, team: true } : { label: sender.staffName?.trim() || TEAM_NAME, team: false };
  if (viewer.side === "player") return { label: sender.accountId === viewer.accountId ? "You" : firstName(sender.playerName), team: false };
  return { label: sender.playerName?.trim() || "Player", team: false };
}

/** One bell notice per member per group until they read it (no message text in the title). */
export const groupNoticeTitle = (groupName: string) => `New messages in ${groupName}`;
export const groupAddedTitle = (groupName: string) => `You were added to the group ${groupName}`;

/** The socket's reconnect wait: 1 s, then doubling, at most 30 s. `previous` null: the first try after a drop. */
export const RECONNECT_MIN_MS = 1000, RECONNECT_MAX_MS = 30_000;
export const reconnectDelay = (previous: number | null) => previous === null ? RECONNECT_MIN_MS : Math.min(RECONNECT_MAX_MS, previous * 2);

/** Issue #527 (AC6): the 30-second reload runs whenever the live socket is not open, so a page keeps updating while portal-chat is down, refuses the socket or is not there. */
export const reloadsWithSocket = (socket: "off" | "connecting" | "open" | "closed") => socket !== "open";
/**
 * The loop behind the pages' `usePoll`: calls `load` every `every` ms and when the page becomes visible again, but only while `active()` and the page is visible.
 * `listen` subscribes to visibility changes and answers the unsubscribe. Answers stop. Plain timers, so the tests run it with mocked ones.
 */
export function startPoll(load: () => void, active: () => boolean, page: { visible: () => boolean; listen: (tick: () => void) => () => void }, every: number): () => void {
  const tick = () => { if (active() && page.visible()) load(); };
  const timer = setInterval(tick, every), unlisten = page.listen(tick);
  return () => { clearInterval(timer); unlisten(); };
}
/** The close code the chat room sends a player removed from a group: the client stops reconnecting. */
export const SOCKET_CLOSE_REMOVED = 4003;
