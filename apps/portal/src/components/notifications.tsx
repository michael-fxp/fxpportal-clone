"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Alert, Button, NotificationBell, NotificationGroups, NotificationsEmpty, Tabs } from "@fxp/design-system";
import type { IconName, NotificationItem, ShellLink, StatusTone } from "@fxp/design-system";

type Notice = NotificationItem & { kind?: string };
type NoticeList = { unread: number; items: Notice[] };
const BELL_COUNT = 5;

/** Each notification kind's round stage mark, toned as the video board's StatusBadge for that stage (one place for bell and page). */
const NOTICE_LOOK: Record<string, { icon: IconName; tone: StatusTone }> = {
  video_files_missing: { icon: "warning", tone: "warning" },
  video_revision_requested: { icon: "arrow-u-turn-left", tone: "warning" },
  video_revision: { icon: "arrow-u-turn-left", tone: "warning" },
  video_ready: { icon: "eye", tone: "info" },
  video_final_check: { icon: "film", tone: "info" },
  video_submitted: { icon: "upload", tone: "neutral" },
  video_done: { icon: "check-circle", tone: "success" },
  video_approved: { icon: "check-circle", tone: "success" },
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
  return { unread: list.unread, items: list.items.map(withLook) };
}
/** Fired once a mark-read request has been answered, so the bell reloads its count (QA of PR #101: the page and the bell keep separate state). */
export const NOTICES_CHANGED = "fxp:notifications-changed";
const markRead = async (body: { ids: string[] } | { all: true }) => {
  const response = await fetch("/api/notifications/read", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  window.dispatchEvent(new Event(NOTICES_CHANGED));
  return response;
};

/** "Mark all as read" for the bell and the page: true once the server has answered OK (the badge reloads either way). */
const markAllRead = async () => (await markRead({ all: true }).catch(() => null))?.ok === true;
const allRead = (list: NoticeList): NoticeList => { const now = new Date().toISOString(); return { unread: 0, items: list.items.map(item => ({ ...item, readAt: item.readAt ?? now })) }; };
const MARK_PROBLEM = "Notifications could not be marked as read. Try again.";

/** The top bar's bell (issue #89): the unread count on every page change, the latest five on open, and "Mark all as read". Opening an unread one marks it read. */
export function NotificationsBell() {
  const pathname = usePathname(), [list, setList] = useState<NoticeList>({ unread: 0, items: [] }), [open, setOpen] = useState(false), [loading, setLoading] = useState(false);
  const [marking, setMarking] = useState(false), [problem, setProblem] = useState("");
  const refresh = useCallback(() => { setLoading(true); load(BELL_COUNT).then(setList, () => undefined).finally(() => setLoading(false)); }, []);
  useEffect(() => { refresh(); }, [pathname, refresh]);
  useEffect(() => { window.addEventListener(NOTICES_CHANGED, refresh); return () => window.removeEventListener(NOTICES_CHANGED, refresh); }, [refresh]);
  // Opening an unread item lowers the count at once; the reload after the mark-read answer then confirms it (the navigation's own reload can arrive first).
  const openItem = (item: NotificationItem) => {
    if (item.readAt) return;
    const now = new Date().toISOString();
    setList(current => ({ unread: Math.max(0, current.unread - 1), items: current.items.map(entry => (entry.id === item.id ? { ...entry, readAt: now } : entry)) }));
    void markRead({ ids: [item.id] }).catch(() => undefined);
  };
  async function markAll() {
    setMarking(true); setProblem("");
    const ok = await markAllRead();
    setMarking(false);
    if (ok) setList(allRead); else setProblem(MARK_PROBLEM);
  }
  return <NotificationBell unread={list.unread} items={list.items} open={open} loading={loading} Link={Link as ShellLink} seeAllHref="/notifications"
    onOpenChange={next => { setOpen(next); if (next) { setProblem(""); refresh(); } }}
    onOpenItem={openItem} onMarkAll={() => void markAll()} markingAll={marking} problem={problem} />;
}

/** The notifications page (issue #89): the latest 50, newest first, under All / Unread tabs, with "Mark all as read". */
export function NotificationsPage() {
  const [list, setList] = useState<NoticeList | null>(null), [problem, setProblem] = useState(""), [busy, setBusy] = useState(false), [tab, setTab] = useState<NoticeTab>("all");
  useEffect(() => {
    const reload = () => { load().then(setList, error => setProblem((error as Error).message)); };
    reload();
    // The bell can mark items read while this page is open (sol-loop review of PR #101): reload when it does.
    window.addEventListener(NOTICES_CHANGED, reload);
    return () => window.removeEventListener(NOTICES_CHANGED, reload);
  }, []);
  async function markAll() {
    setBusy(true); setProblem("");
    const ok = await markAllRead();
    setBusy(false);
    if (!ok) { setProblem(MARK_PROBLEM); return; }
    setList(current => current && allRead(current));
  }
  return <NotificationsView list={list} problem={problem} busy={busy} tab={tab} onTab={setTab} onMarkAll={() => void markAll()}
    onOpen={item => { if (!item.readAt) void markRead({ ids: [item.id] }).catch(() => undefined); }} />;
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
        {list ? <NotificationGroups items={noticesForTab(list.items, tab)} Link={Link as ShellLink} onOpen={onOpen} now={now}
          empty={tab === "unread" ? <NotificationsEmpty title="No unread notifications" text={null} /> : <NotificationsEmpty />} />
          : !problem && <p role="status">Loading…</p>}
      </div>
    </div>
  );
}
