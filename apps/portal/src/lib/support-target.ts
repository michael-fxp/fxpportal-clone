import { EMAIL_SUPPORT_ADDRESS } from "./email-layout";
import { PLAYER_MESSAGES_HREF, PLAYER_TEAM_HREF, isSupportContext } from "./messages";
import type { SupportContext } from "./messages";

/**
 * Issue #438 (epic #606): where every "contact us" entry point for a player goes. One pure answer, so no caller builds a support `mailto:` of its own.
 * - Setting `support_messaging` on: a signed-in player reaches the team in their Portal Messages thread (`/player/messages/team`), payment gate or not. The link carries the screen
 *   it came from (`?from=<context>`): the composer prefills one editable sentence and the sent message stores the key for the team ("Sent from: payment screen").
 * - Setting off (today's behaviour, issue #364): before funds are confirmed, the onboarding email; after, the "Speak to the team" button opens the player's Messages and the contacts
 *   card says "Email onboarding@futxperform.com".
 * - A viewer who is not a player (signed out, staff, a parent) always gets the onboarding email: the sign-in help, the privacy page and the club card contact stay on email.
 * The email footer is not decided here (R3.1 spec 3.2 keeps "Questions about the portal? onboarding@futxperform.com").
 */
export const SUPPORT_MESSAGING_SETTING = "support_messaging";

/** The one editable sentence the composer starts with, so the team knows what the player needs without being told. The next window button starts a message with the player's details instead (`nextWindowDraft`). */
export const SUPPORT_PREFILL: Record<Exclude<SupportContext, "next-window">, string> = {
  "payment-trouble": "I'm having trouble paying and need help.",
  released: "My offer was released and I'd like to talk about my place.",
  "contacts-card": "I have a question about the portal.",
};
/** The context in a `?from=` value (a string or the first of several), or null when it is not one of the keys. */
export const supportContextOf = (value: string | readonly string[] | undefined | null): SupportContext | null => {
  const first = Array.isArray(value) ? value[0] : value;
  return isSupportContext(first) ? first : null;
};

/**
 * How the composer of the team thread starts, from the `?from=` screen. Issue #794: `draft` is the next window message of a completed player (null for anyone else), and it works with
 * `support_messaging` on or off; every other screen needs the setting on.
 */
export function threadStart(from: SupportContext | null, support: boolean, draft: string | null): { context: SupportContext | null; prefill: string } {
  if (from === "next-window") return draft ? { context: from, prefill: draft } : { context: null, prefill: "" };
  return support && from ? { context: from, prefill: SUPPORT_PREFILL[from] } : { context: null, prefill: "" };
}

/**
 * Where the team thread page sends the player, or null when it shows: with messages_v2 (`live`) and `support_messaging` both off the thread is on the Messages tab. Issue #794: the next
 * window button's `?from=` goes with it, so that page starts the same message.
 */
export const teamThreadSends = (live: boolean, support: boolean, from: SupportContext | null): string | null =>
  live || support ? null : from === "next-window" ? `${PLAYER_MESSAGES_HREF}?from=${from}` : PLAYER_MESSAGES_HREF;

export type SupportViewer = "signed-out" | "player" | "parent" | "staff";
/** `gated`: the payment gate holds the pages. `released`: the offer expired (also gated). `before-funds`: not gated, funds not confirmed yet. `funds-confirmed`. */
export type SupportPayment = "gated" | "released" | "before-funds" | "funds-confirmed";
export type SupportTarget =
  | { kind: "thread"; href: string; context: SupportContext | null }
  | { kind: "email"; address: string; href: string };

const EMAIL_TARGET: SupportTarget = { kind: "email", address: EMAIL_SUPPORT_ADDRESS, href: `mailto:${EMAIL_SUPPORT_ADDRESS}` };

export function supportTarget(viewer: SupportViewer, payment: SupportPayment, setting: boolean, context: SupportContext | null = null): SupportTarget {
  if (viewer !== "player") return EMAIL_TARGET;
  if (setting) return { kind: "thread", href: context ? `${PLAYER_TEAM_HREF}?from=${context}` : PLAYER_TEAM_HREF, context };
  // Setting off: "Speak to the team" after funds opened Messages (issue #309, #364); the contacts card still said "Email" there.
  return payment === "funds-confirmed" && context !== "contacts-card" ? { kind: "thread", href: PLAYER_MESSAGES_HREF, context: null } : EMAIL_TARGET;
}

/** The only player page the payment gate lets through, and only with the setting on: the player's own team thread. Groups, announcements and every other page stay held. */
const bare = (pathname: string) => pathname.replace(/\/+$/, "");
export const gateAllows = (pathname: string, setting: boolean): boolean => setting && bare(pathname) === PLAYER_TEAM_HREF;
/** Where a held player goes from the Messages list (where the reply emails and notices point): their team thread. Null for every other page. */
export const gateSends = (pathname: string, setting: boolean): string | null => (setting && bare(pathname) === PLAYER_MESSAGES_HREF ? PLAYER_TEAM_HREF : null);
