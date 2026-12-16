"use client";
import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import type { ChatEvent } from "@fxp/portal-chat/protocol";
import { createInboxHub } from "@/lib/inbox-live";
import type { InboxHub, InboxListener } from "@/lib/inbox-live";
import { useChatSocket } from "./chat-socket";
import { useStreamed } from "./streamed";
import type { Streamed } from "./streamed";

/** Issue #533: the light count read behind a "changed" event or a read: `{ unread }` from GET /api/chat/unread. Null on any failure. */
export const UNREAD_URL = "/api/chat/unread";
async function fetchUnread(): Promise<number | null> {
  const response = await fetch(UNREAD_URL, { cache: "no-store" }).catch(() => null);
  if (!response?.ok) return null;
  const unread = (await response.json().catch(() => null) as { unread?: unknown } | null)?.unread;
  return typeof unread === "number" ? unread : null;
}

/** Issue #537: the inbox facts the layout streams: whether messages_v2 is on (`live`: the socket) and the server's unread count. */
export type InboxState = { live: boolean; unread: number };
type InboxLive = { hub: InboxHub; live: boolean; pending: boolean };
const InboxContext = createContext<InboxLive | null>(null);

/**
 * Issue #533: the page's one inbox socket (messages_v2 on), in the layout around the shell. The Messages badge (`useInboxUnread`) and the staff list (`useInboxEvents`) share
 * it, so a thread page opens two sockets (inbox and the conversation), not three. Off (`live` false): no socket, and the badge keeps the server's count.
 * Issue #537: `inbox` streams (the shell paints first). Until it arrives the badge is a placeholder (`useInboxUnread` answers null) and no socket opens, neither this one nor a
 * page's own (`useInboxEvents` waits), so a slow count never opens a second inbox socket.
 */
export function InboxLiveProvider({ inbox, children }: { inbox: Streamed<InboxState>; children: ReactNode }) {
  const [hub] = useState(() => createInboxHub({ initialUnread: 0, fetchCount: fetchUnread }));
  const streamed = useStreamed(inbox), state = streamed.value, live = !!state?.live;
  // A server render (a navigation that re-renders the layout, an action's own refresh) brings a fresh count: take it.
  useEffect(() => { if (state) hub.setUnread(state.unread); }, [hub, state]);
  useChatSocket(live ? "inbox" : null, event => hub.emit(event));
  const value = useMemo(() => ({ hub, live, pending: streamed.pending }), [hub, live, streamed.pending]);
  return <InboxContext.Provider value={value}>{streamed.node}{children}</InboxContext.Provider>;
}

/** The Messages count: the shared socket's, else the server's. Null while the layout's count is still streaming (the badge shows a placeholder). 0 outside a provider. */
export function useInboxUnread(): number | null {
  const inbox = useContext(InboxContext);
  const count = useSyncExternalStore(inbox?.hub.watchUnread ?? noWatch, () => inbox?.hub.unread() ?? 0, () => inbox?.hub.unread() ?? 0);
  return inbox?.pending ? null : count;
}
const noWatch = () => () => undefined;

/**
 * Inbox events for a component (the staff list, the player's list). Uses the page's shared socket; without a provider (none in the tree), or with the provider's messages_v2
 * off, and with `enabled`, it opens its own. While the provider's state is still streaming it waits (no socket).
 * Return `true` from the listener when it reads the count itself (so the hub makes no request for a "changed" event). Answers the hub, for `setUnread` and `refreshCount`.
 */
export function useInboxEvents(enabled: boolean, listener: InboxListener): InboxHub | null {
  const inbox = useContext(InboxContext), handler = useRef(listener);
  handler.current = listener;
  const hub = inbox?.live ? inbox.hub : null, own = enabled && (!inbox || (!inbox.pending && !inbox.live));
  useEffect(() => (enabled && hub ? hub.subscribe(event => handler.current(event)) : undefined), [enabled, hub]);
  useChatSocket(own ? "inbox" : null, (event: ChatEvent) => { handler.current(event); });
  return hub;
}

/** After this page reads a conversation: the badge's light count read (with the shared socket), else `fallback` (messages_v2 off: the old server refresh). */
export function useAfterRead(fallback: () => void): () => void {
  const inbox = useContext(InboxContext);
  return inbox?.live ? inbox.hub.refreshCount : fallback;
}
