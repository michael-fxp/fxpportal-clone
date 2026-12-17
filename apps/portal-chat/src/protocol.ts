/**
 * Issue #375: what the portal and the portal-chat Worker say to each other, and what a browser receives. Pure, shared by both apps (`@fxp/portal-chat/protocol`).
 * - A conversation is one Durable Object: `dm:<player account id>` (a player's thread with the FXP team), `group:<group id>`, or an inbox room for list and badge updates:
 *   `inbox:staff` (the team) and `inbox:<player account id>` (one player).
 * - The Durable Object stores no messages. The portal builds each event for its audience (a player view never carries a staff member's name), and the room delivers it as
 *   given to the sockets of that audience. `author` is never sent on: the room turns it into `mine` for each socket.
 */
/**
 * Account ids are not all UUIDs: seeded and imported accounts carry emails or prefixes (`local-player-name@example.test`). Letters, digits and `_ - . @ +` are allowed,
 * never `|` (the ticket separator), `:` or whitespace.
 */
export const ACCOUNT_ID = /^[A-Za-z0-9_.@+-]{1,128}$/;
export const CONVERSATION = /^(dm|group|inbox):[A-Za-z0-9_.@+-]{1,128}$/;
export type Side = "player" | "staff";
export const isSide = (value: unknown): value is Side => value === "player" || value === "staff";
/** Issue #604: who wrote a 1:1 message. A guardian is on the player's side of the room (`Side`), but the team sees the guardian's own name and badge. */
export type SenderRole = "player" | "guardian" | "staff";
export const isConversation = (value: unknown): value is string => typeof value === "string" && CONVERSATION.test(value);

export const dmConversation = (playerAccountId: string) => `dm:${playerAccountId}`;
export const groupConversation = (groupId: string) => `group:${groupId}`;
export const STAFF_INBOX = "inbox:staff";
export const playerInbox = (playerAccountId: string) => `inbox:${playerAccountId}`;

/** What a browser receives. `message`: a new message as this receiver must see it; `deleted`: a tombstone; `unread`: the receiver's new unread count; `changed`: reload the list or header. */
export type ChatMessageEvent = { type: "message"; id: string; side: Side; /** Issue #604: 1:1 thread messages only (groups are player-only). */ role?: SenderRole; sender: string; body: string; createdAt: string; mine?: boolean;
  /** Issue #438, the team's copy of a player message only: the screen it was sent from. */ context?: string };
export type ChatEvent =
  | ChatMessageEvent
  | { type: "deleted"; id: string }
  | { type: "unread"; count: number }
  | { type: "changed" };

/** Who in a room gets an event: everyone, one side, or one account. */
export type Audience = "all" | Side | `account:${string}`;
export type Envelope = { to: Audience; /** The sender's account id: each socket gets `mine` instead, never the id. */ author?: string; event: ChatEvent;
  /** Close the sockets it reaches after sending (a player removed from a group loses the live feed at once). */ close?: boolean };
/** The close code a removed member's socket gets: the client stops reconnecting. */
export const CLOSE_REMOVED = 4003;
export type Delivery = { conversation: string; events: Envelope[] };
export type PublishBody = { deliveries: Delivery[] };

/** The attachment each socket keeps through hibernation. */
export type SocketTag = { accountId: string; side: Side };

/** Whether a socket with this tag gets the envelope. */
export function reaches(to: Audience, tag: SocketTag): boolean {
  if (to === "all") return true;
  if (to === "player" || to === "staff") return tag.side === to;
  return to === `account:${tag.accountId}`;
}

/** The text sent to one socket: the event, with `mine` when the envelope names an author. */
export function frameFor(envelope: Envelope, tag: SocketTag): string {
  const event = envelope.author !== undefined && envelope.event.type === "message" ? { ...envelope.event, mine: envelope.author === tag.accountId } : envelope.event;
  return JSON.stringify(event);
}

/** A publish body, checked: at most 300 deliveries of at most 20 envelopes each. Null when the shape is wrong. */
export function parsePublish(value: unknown): PublishBody | null {
  const deliveries = (value as { deliveries?: unknown } | null)?.deliveries;
  if (!Array.isArray(deliveries) || deliveries.length > 300) return null;
  for (const delivery of deliveries) {
    const item = delivery as { conversation?: unknown; events?: unknown };
    if (!isConversation(item?.conversation) || !Array.isArray(item.events) || item.events.length > 20) return null;
    for (const envelope of item.events as { to?: unknown; event?: { type?: unknown } }[]) {
      const to = envelope?.to;
      if (!(to === "all" || isSide(to) || (typeof to === "string" && to.startsWith("account:") && ACCOUNT_ID.test(to.slice(8))))) return null;
      if (!["message", "deleted", "unread", "changed"].includes(String(envelope?.event?.type))) return null;
    }
  }
  return value as PublishBody;
}
