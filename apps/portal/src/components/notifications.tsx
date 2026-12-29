"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { NavLink } from "./nav-link";
import { usePathname } from "next/navigation";
import { Alert, Button, NotificationBell, NotificationGroups, NotificationsEmpty, Tabs, useToast } from "@fxp/design-system";
import { alertText, detectNew, NO_SEEN, NoticeFeed, POLL_MS, type Seen } from "@/lib/notice-alerts";
import { useAfterIdle } from "@/hooks/use-after-idle";
import type { IconName, NotificationItem, ShellLink, StatusTone } from "@fxp/design-system";

type Notice = NotificationItem & { kind?: string };
type NoticeList = { unread: number; items: Notice[]; sound?: boolean };
const BELL_COUNT = 5;

/** Each notification kind's round stage mark, toned as the video board's StatusBadge for that stage (one place for bell and page). */
const NOTICE_LOOK: Record<string, { icon: IconName; tone: StatusTone }> = {
  video_files_missing: { icon: "warning", tone: "warning" },
  video_revision_requested: { icon: "arrow-u-turn-left", tone: "warning" },
  video_revision: { icon: "arrow-u-turn-left", tone: "warning" },
  video_ready: { icon: "eye", tone: "info" },
  video_final_check: { icon: "film", tone: "info" },
  too_few_clips: { icon: "video-camera", tone: "warning" },
  video_submitted: { icon: "upload", tone: "neutral" },
  video_done: { icon: "check-circle", tone: "success" },
  video_approved: { icon: "check-circle", tone: "success" },
  // Issue #266: messages and announcements.
  message: { icon: "messages", tone: "info" },
  announcement: { icon: "megaphone", tone: "info" },
};
export const noticeLook = (kind?: string) => NOTICE_LOOK[kind ?? ""] ?? { icon: "bell" as IconName, tone: "neutral" as StatusTone };
const withLook = (item: Notice): Notice => ({ ...item, ...noticeLook(item.kind) });
/** The items a page tab shows. */
export const noticesForTab = <T extends NotificationItem>(items: readonly T[], tab: NoticeTab) => (tab === "unread" ? items.filter(item => !item.readAt) : [...items]);
export type NoticeTab = "all" | "unread";

async function load(limit?: number): Promise<NoticeList> {
  const response = await fetch(`/api/notifications${limit ? `?limit=${limit}` : ""}`, { cache: "no-store" });
  if (!response.ok) throw new Error("Notifications could not be loaded. Try again.");
  const list = await response.json() as NoticeList;
  return { unread: list.unread, items: list.items.map(withLook), sound: list.sound !== false };
}
/** Fired once a mark-read request has been answered OK, so every list reloads (QA of PR #101: the page and the bell keep separate state). */
export const NOTICES_CHANGED = "fxp:notifications-changed";
/** Issue #139: fired by the Settings card once "Play a sound" is saved, with `{ sound }`. */
export const NOTICE_SOUND = "fxp:notification-sound";
export const NOTICE_SOUND_SRC = "/sounds/notification.mp3";
/** Resolves OK or not; rejects on a network failure. The change event goes out only after an OK answer. */
const markRead = async (body: { ids: string[] } | { all: true }) => {
  const response = await fetch("/api/notifications/read", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (response.ok) window.dispatchEvent(new Event(NOTICES_CHANGED));
  return response;
};
const markItemRead = async (id: string) => (await markRead({ ids: [id] }).catch(() => null))?.ok === true;

/** "Mark all as read" for the bell and the page: true once the server has answered OK. The read state then comes from the reload that follows (an item created after the write stays unread). */
const markAllRead = async () => (await markRead({ all: true }).catch(() => null))?.ok === true;
const MARK_PROBLEM = "Notifications could not be marked as read. Try again.";
const hidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";

/**
 * Issue #139: one notification list (the bell's or the page's) kept current.
 * - Triggers: the caller's (`reload`), the mark-read event and, with `poll`, every 30 s. While the tab is hidden no GET runs: triggers coalesce into one GET on return.
 * - Each GET has a sequence number; a response older than the newest applied one is dropped. A response that lands while the tab is hidden is not applied and queues the reload on return.
 * - Mark-read barrier: after an OK mark-read, every GET started before it is dropped and the next GET is the silent post-write one (`silent` to `onLoad`) until one applies;
 *   a failed silent GET retries after 5 s, 15 s, 30 s, then every 30 s.
 * - `sound`: each applied GET sets it, except one started before a Settings change (that event's value wins).
 * - Issue #537: the bell's poll starts after hydration, once the browser is idle (`useAfterIdle`).
 */
function useNoticeFeed({ limit, poll = false, onLoad, onError }: { limit?: number; poll?: boolean; onLoad?: (list: NoticeList, silent: boolean, sound: boolean) => void; onError?: (message: string) => void }) {
  const [list, setList] = useState<NoticeList | null>(null), [loading, setLoading] = useState(false);
  const callbacks = useRef({ onLoad, onError });
  callbacks.current = { onLoad, onError };
  const [feed] = useState(() => new NoticeFeed<NoticeList>({
    load: () => load(limit), hidden,
    apply: (next, silent, sound) => { setList(next); callbacks.current.onLoad?.(next, silent, sound); },
    fail: message => callbacks.current.onError?.(message), loading: setLoading,
  }));
  useEffect(() => {
    const changed = () => void feed.changed();
    const visible = () => void feed.visible();
    const sound = (event: Event) => { const value = (event as CustomEvent<{ sound?: unknown }>).detail?.sound; if (typeof value === "boolean") feed.setSound(value); };
    window.addEventListener(NOTICES_CHANGED, changed);
    window.addEventListener(NOTICE_SOUND, sound);
    document.addEventListener("visibilitychange", visible);
    const timer = poll ? setInterval(() => void feed.request(false), POLL_MS) : undefined;
    return () => {
      window.removeEventListener(NOTICES_CHANGED, changed); window.removeEventListener(NOTICE_SOUND, sound); document.removeEventListener("visibilitychange", visible);
      clearInterval(timer); feed.dispose();
    };
  }, [feed, poll]);
  const reload = useCallback((silent = false) => void feed.request(silent), [feed]);
  return { list, setList, loading, reload };
}

/** Plays the chime once; a blocked autoplay is ignored without a message. */
const playChime = () => { try { void new Audio(NOTICE_SOUND_SRC).play().catch(() => undefined); } catch { /* no audio here */ } };
const EMPTY: NoticeList = { unread: 0, items: [], sound: true };

/**
 * The top bar's bell (issues #89, #139): the latest five, reloaded on every page change, on open, after a mark-read and every 30 s while the tab is visible.
 * A new unread item since the bell mounted shows one `info` toast and plays the chime once (if "Play a sound" is on). Opening an unread one marks it read.
 */
export function NotificationsBell({ cardClassName }: { cardClassName?: string } = {}) {
  const pathname = usePathname(), [open, setOpen] = useState(false);
  const [marking, setMarking] = useState(false), [problem, setProblem] = useState("");
  const { toast } = useToast();
  const seen = useRef<Seen>(NO_SEEN);
  // Issue #537: the bell's first load and its 30-second poll wait for hydration and idle (not in the first-paint path).
  const ready = useAfterIdle();
  const feed = useNoticeFeed({ limit: BELL_COUNT, poll: ready, onLoad: (next, silent, sound) => {
    const result = detectNew(seen.current, next.items, silent);
    seen.current = result.seen;
    if (!result.fresh.length) return;
    toast(alertText(result.fresh), { tone: "info" });
    if (sound) playChime();
  } });
  const { reload, setList } = feed, list = feed.list ?? EMPTY;
  useEffect(() => { if (ready) reload(false); }, [pathname, reload, ready]);
  // Opening an unread item lowers the count at once; the reload after the mark-read answer confirms it. A failed mark-read reloads the server's state.
  const openItem = (item: NotificationItem) => {
    if (item.readAt) return;
    const now = new Date().toISOString();
    setList(current => current && { ...current, unread: Math.max(0, current.unread - 1), items: current.items.map(entry => (entry.id === item.id ? { ...entry, readAt: now } : entry)) });
    void markItemRead(item.id).then(ok => { if (!ok) reload(false); });
  };
  async function markAll() {
    setMarking(true); setProblem("");
    const ok = await markAllRead();
    setMarking(false);
    if (!ok) setProblem(MARK_PROBLEM);
  }
  return <NotificationBell unread={list.unread} items={list.items} open={open} loading={feed.loading} Link={NavLink as ShellLink} seeAllHref="/notifications" cardClassName={cardClassName}
    onOpenChange={next => { setOpen(next); if (next) { setProblem(""); reload(false); } }}
    onOpenItem={openItem} onMarkAll={() => void markAll()} markingAll={marking} problem={problem} />;
}

/** The notifications page (issue #89): the latest 50, newest first, under All / Unread tabs, with "Mark all as read". Reloads after mark-reads and on return to the tab (issue #139). */
export function NotificationsPage() {
  const [problem, setProblem] = useState(""), [busy, setBusy] = useState(false), [tab, setTab] = useState<NoticeTab>("all");
  const { list, reload } = useNoticeFeed({ onLoad: () => setProblem(""), onError: setProblem });
  useEffect(() => { reload(false); }, [reload]);
  async function markAll() {
    setBusy(true); setProblem("");
    const ok = await markAllRead();
    setBusy(false);
    if (!ok) setProblem(MARK_PROBLEM);
  }
  return <NotificationsView list={list} problem={problem} busy={busy} tab={tab} onTab={setTab} onMarkAll={() => void markAll()}
    onOpen={item => { if (!item.readAt) void markItemRead(item.id).then(ok => { if (!ok) reload(false); }); }} />;
}

/** The page's markup, split out so it can be tested without a browser. */
export function NotificationsView({ list, problem, busy = false, tab = "all", onTab, onMarkAll, onOpen, now }: { list: NoticeList | null; problem?: string; busy?: boolean; tab?: NoticeTab; onTab?: (tab: NoticeTab) => void; onMarkAll: () => void; onOpen?: (item: NotificationItem) => void; now?: Date }) {
  const unread = list?.unread ?? 0;
  return (
    <div className="fxp-notices-page">
      <div className="fxp-notices-page__head">
        <h1>Notifications</h1>
        <div className="fxp-notices-page__action">
          <Button variant="secondary" size="small" disabled={!list?.unread} loading={busy} onClick={onMarkAll}>Mark all as read</Button>
          {problem && <Alert tone="error">{problem}</Alert>}
        </div>
      </div>
      <Tabs id="notices" panelId="notices-panel" label="Notifications" variant="underline" active={tab} onChange={value => onTab?.(value as NoticeTab)}
        tabs={[{ value: "all", label: "All" }, { value: "unread", label: unread ? `Unread (${unread})` : "Unread" }]} />
      <div id="notices-panel" role="tabpanel" aria-labelledby={`notices-tab-${tab}`}>
        {list ? <NotificationGroups items={noticesForTab(list.items, tab)} Link={NavLink as ShellLink} onOpen={onOpen} now={now}
          empty={tab === "unread" ? <NotificationsEmpty title="No unread notifications" text={null} /> : <NotificationsEmpty />} />
          : !problem && <p role="status">Loading…</p>}
      </div>
    </div>
  );
}
