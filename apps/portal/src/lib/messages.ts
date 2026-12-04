import { can } from "./permissions";
import { isStage, stageName } from "./player-stage";
import { windowLabel } from "./pathway";

/**
 * Issue #266: messaging inside the portal, pure. Direct messages between a player and the FXP team, and one-way announcements from an admin to a group of players
 * (owner decision, 25 Nov 2026). No player-to-player chat; parents see nothing.
 * - Who: a player reads and writes only their own thread; admins and staff (every hub) read every thread and reply as "FXP team" (their name kept for the team).
 *   Closers have no inbox (Senior Developer: admin and staff only). Only admins post announcements.
 * - Text only, 1 to 2,000 characters.
 */
export const MESSAGE_MAX = 2000;
export const TEAM_NAME = "FXP team";
export const PLAYER_MESSAGES_HREF = "/player/messages";
export const STAFF_MESSAGES_HREF = "/messages";
export const staffThreadHref = (accountId: string) => `${STAFF_MESSAGES_HREF}/${encodeURIComponent(accountId)}`;
/** The unread "new message" email waits this long, and goes at most once an hour per thread. */
export const EMAIL_AFTER_MS = 15 * 60_000;
export const EMAIL_EVERY_MS = 60 * 60_000;

export type Viewer = { id: string; role: string; status: string; mustChangePassword?: boolean | number | null; name?: string | null };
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
/** "All live players", "Players for January 2027", "Players at stage 2: Actively being presented". */
export function audienceLabel(kind: string, value: string | null): string {
  if (kind === "window" && value) return `Players for ${windowLabel(value)}`;
  const stage = Number(value);
  if (kind === "stage" && isStage(stage)) return `Players at stage ${stage}: ${stageName(stage)}`;
  return "All live players";
}

/** The in-app notices. Titles carry no message text. */
export const playerNoticeTitle = () => `New message from the ${TEAM_NAME}`;
export const staffNoticeTitle = (playerName: string) => `New message from ${playerName.trim() || "a player"}`;
export const ANNOUNCEMENT_NOTICE_TITLE = "New announcement from the FXP team";

/** "24 Nov, 10:02" in the zone (the browser's once the page is on screen; UTC before, so the server and the first client render agree). */
export function messageTime(at: string, zone = "UTC"): string {
  const time = Date.parse(at);
  if (Number.isNaN(time)) return "";
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(time));
  } catch { return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(time)); }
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
/** The close code the chat room sends a player removed from a group: the client stops reconnecting. */
export const SOCKET_CLOSE_REMOVED = 4003;
