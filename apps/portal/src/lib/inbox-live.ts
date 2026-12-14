import type { ChatEvent } from "@fxp/portal-chat/protocol";
import { BROWSER_TIMERS } from "./chat-socket-loop";
import type { Timers } from "./chat-socket-loop";

/**
 * Issue #533: one inbox socket per page, shared by the layout's Messages badge and the staff list. Pure, so the tests drive it with fake timers.
 * - An "unread" event carries the new count: the badge takes it at once, with no request.
 * - A "changed" event (a staff reply, a group change) may change the count, so the count is read again with one light JSON request (`fetchCount`, GET /api/chat/unread),
 *   coalesced over `delay` ms. A listener that answers `true` reads the count itself (the staff list's conversations answer carries it) and no request is made.
 * - `refreshCount` (after a read) schedules the same light read; an "unread" event that arrives first cancels it.
 * No event and no read calls `router.refresh()`: a full server render per message was the refresh storm of #533.
 */
export type InboxListener = (event: ChatEvent) => boolean | void;
export type InboxHub = {
  emit: (event: ChatEvent) => void;
  subscribe: (listener: InboxListener) => () => void;
  unread: () => number;
  setUnread: (count: number) => void;
  watchUnread: (listener: () => void) => () => void;
  refreshCount: () => void;
  stop: () => void;
};
export const INBOX_COUNT_DELAY_MS = 1000;

export function createInboxHub({ initialUnread, fetchCount, delay = INBOX_COUNT_DELAY_MS, timers = BROWSER_TIMERS }: {
  initialUnread: number; /** The light count read; null on any failure (the badge keeps its number). */ fetchCount: () => Promise<number | null>; delay?: number;
  timers?: Pick<Timers, "set" | "clear">;
}): InboxHub {
  const listeners = new Set<InboxListener>(), watchers = new Set<() => void>();
  let count = Math.max(0, initialUnread), pending: unknown = undefined, stopped = false;
  const setUnread = (next: number) => {
    const value = Number.isFinite(next) ? Math.max(0, Math.trunc(next)) : count;
    if (value === count) return;
    count = value;
    for (const watcher of watchers) watcher();
  };
  const cancel = () => { if (pending !== undefined) { timers.clear(pending as never); pending = undefined; } };
  const refreshCount = () => {
    if (stopped || pending !== undefined) return;
    pending = timers.set(() => { pending = undefined; void fetchCount().then(value => { if (!stopped && value !== null) setUnread(value); }, () => undefined); }, delay);
  };
  return {
    emit(event) {
      if (event.type === "unread") { cancel(); setUnread(event.count); }
      let claimed = false;
      for (const listener of [...listeners]) { try { if (listener(event) === true) claimed = true; } catch { /* one listener's failure is not the others' */ } }
      if (event.type === "changed" && !claimed) refreshCount();
    },
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    unread: () => count,
    setUnread,
    watchUnread(watcher) { watchers.add(watcher); return () => { watchers.delete(watcher); }; },
    refreshCount,
    stop() { stopped = true; cancel(); listeners.clear(); watchers.clear(); },
  };
}

/**
 * The Messages item's badge from the live count: the same groups, with that one item's badge replaced (0 removes it). Other items are untouched.
 * Issue #537: `unread` null (the count is still streaming): the item gets the badge placeholder (`badgeLoading`) instead.
 */
export function withMessagesBadge<G extends { items: readonly { href?: string; badge?: unknown; badgeLoading?: boolean }[] }>(groups: readonly G[], href: string, unread: number | null): G[] {
  return groups.map(group => group.items.some(item => item.href === href)
    ? { ...group, items: group.items.map(item => {
      if (item.href !== href) return item;
      if (unread === null) return { ...item, badge: undefined, badgeLoading: true };
      const rest = { ...item, badge: unread > 0 ? unread : undefined };
      delete rest.badgeLoading;
      return rest;
    }) }
    : group);
}
