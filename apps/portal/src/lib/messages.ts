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
