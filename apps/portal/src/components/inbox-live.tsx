"use client";
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import type { ChatEvent } from "@fxp/portal-chat/protocol";
import { createInboxHub } from "@/lib/inbox-live";
import type { InboxHub, InboxListener } from "@/lib/inbox-live";
import { useChatSocket } from "./chat-socket";

/** Issue #533: the light count read behind a "changed" event or a read: `{ unread }` from GET /api/chat/unread. Null on any failure. */
export const UNREAD_URL = "/api/chat/unread";
async function fetchUnread(): Promise<number | null> {
  const response = await fetch(UNREAD_URL, { cache: "no-store" }).catch(() => null);
  if (!response?.ok) return null;
  const unread = (await response.json().catch(() => null) as { unread?: unknown } | null)?.unread;
  return typeof unread === "number" ? unread : null;
}

const InboxContext = createContext<InboxHub | null>(null);

/**
 * Issue #533: the page's one inbox socket (messages_v2 on), in the layout around the shell. The Messages badge (`useInboxUnread`) and the staff list (`useInboxEvents`) share
 * it, so a thread page opens two sockets (inbox and the conversation), not three. Off (`live` false): no socket, and the badge keeps the server's count.
 */
export function InboxLiveProvider({ live, unread, children }: { live: boolean; /** The server's count at render. */ unread: number; children: ReactNode }) {
  const [hub] = useState(() => createInboxHub({ initialUnread: unread, fetchCount: fetchUnread }));
  // A server render (a navigation that re-renders the layout, an action's own refresh) brings a fresh count: take it.
  useEffect(() => { hub.setUnread(unread); }, [hub, unread]);
  useChatSocket(live ? "inbox" : null, event => hub.emit(event));
  return <InboxContext.Provider value={live ? hub : null}>{children}</InboxContext.Provider>;
}

/** The live Messages count: the shared socket's when there is one, else the server's `fallback`. */
export function useInboxUnread(fallback: number): number {
  const hub = useContext(InboxContext);
  const live = useSyncExternalStore(hub?.watchUnread ?? noWatch, () => hub?.unread() ?? fallback, () => fallback);
  return hub ? live : fallback;
}
const noWatch = () => () => undefined;

/**
 * Inbox events for a component (the staff list, the player's list). Uses the page's shared socket; without a provider (none in the tree) and with `enabled`, it opens its own.
 * Return `true` from the listener when it reads the count itself (so the hub makes no request for a "changed" event). Answers the hub, for `setUnread` and `refreshCount`.
 */
export function useInboxEvents(enabled: boolean, listener: InboxListener): InboxHub | null {
  const hub = useContext(InboxContext), handler = useRef(listener);
  handler.current = listener;
  useEffect(() => (enabled && hub ? hub.subscribe(event => handler.current(event)) : undefined), [enabled, hub]);
  useChatSocket(enabled && !hub ? "inbox" : null, (event: ChatEvent) => { handler.current(event); });
  return hub;
}

/** After this page reads a conversation: the badge's light count read (with the shared socket), else `fallback` (messages_v2 off: the old server refresh). */
export function useAfterRead(fallback: () => void): () => void {
  const hub = useContext(InboxContext);
  return hub ? hub.refreshCount : fallback;
}
