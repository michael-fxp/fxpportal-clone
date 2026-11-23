"use client";
import type { ReactNode } from "react";
import type { ShellLink } from "./app-shell";
import { Icon, type IconName } from "./icons";
import { cx } from "./internal";
import type { StatusTone } from "./status-badge";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

/** One in-app notification as the bell and the notifications page show it. `icon` and `tone` draw the round stage mark (tone as in StatusBadge). */
export type NotificationItem = { id: string; title: string; body?: string | null; href?: string | null; createdAt: string; readAt?: string | null; icon?: IconName; tone?: StatusTone };

const DAY = 86_400_000;
const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
/** Whole calendar days between `iso` and `now` in local time: 0 today, 1 yesterday. */
const daysAgo = (iso: string, now: Date) => Math.round((startOfDay(now) - startOfDay(new Date(iso))) / DAY);

/** "Just now", "5 min ago", "3 h ago", "Yesterday", then a short date ("Nov 3", with the year when it is not this year's). */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const date = new Date(iso), minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  if (daysAgo(iso, now) === 1) return "Yesterday";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
}
const fullDate = (iso: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "full", timeStyle: "short" });

export type NotificationDay = "Today" | "Yesterday" | "Earlier";
/** The items under the day headings Today, Yesterday and Earlier, in that order, keeping their own order; groups without items are left out. */
export function groupNotificationsByDay<T extends NotificationItem>(items: readonly T[], now: Date = new Date()): { day: NotificationDay; items: T[] }[] {
  const groups: { day: NotificationDay; items: T[] }[] = [{ day: "Today", items: [] }, { day: "Yesterday", items: [] }, { day: "Earlier", items: [] }];
  for (const item of items) groups[Math.min(2, Math.max(0, daysAgo(item.createdAt, now)))].items.push(item);
  return groups.filter(group => group.items.length);
}

/** The bell badge's text: the count, capped at "9+". */
export const notificationCount = (unread: number) => (unread > 9 ? "9+" : String(unread));
/** The bell button's accessible name. */
export const notificationBellLabel = (unread: number) => (unread > 0 ? `Notifications, ${unread} unread notification${unread === 1 ? "" : "s"}` : "Notifications");

/** An empty list: the bell-slash mark, a line and an optional muted line. */
export function NotificationsEmpty({ title = "You're all caught up", text = "Updates about highlight videos show up here." }: { title?: ReactNode; text?: ReactNode }) {
  return (
    <div className="fxp-notices__empty">
      <span className="fxp-notices__empty-icon" aria-hidden="true"><Icon name="bell-slash" size={20} /></span>
      <p className="fxp-notices__empty-title">{title}</p>
      {text && <p className="fxp-notices__empty-text">{text}</p>}
    </div>
  );
}

/** The list of notifications, newest first as given. An unread one carries `is-unread` and a hidden "Unread" word; opening one calls `onOpen` before its link is followed. `compact` keeps titles to one line and bodies to two (the bell). */
export function NotificationItems({ items, Link = "a", onOpen, empty, compact = false, now }: { items: readonly NotificationItem[]; Link?: ShellLink; onOpen?: (item: NotificationItem) => void; empty?: ReactNode; compact?: boolean; now?: Date }) {
  if (!items.length) return <>{empty ?? <NotificationsEmpty />}</>;
  return (
    <ul className={cx("fxp-notices", compact && "fxp-notices--compact")}>
      {items.map(item => {
        const unread = !item.readAt;
        const content = <>
          <span className={`fxp-notices__icon fxp-notices__icon--${item.tone ?? "neutral"}`} aria-hidden="true"><Icon name={item.icon ?? "bell"} size={16} /></span>
          <span className="fxp-notices__text">
            <span className="fxp-notices__title">{unread && <span className="sr-only">Unread: </span>}{item.title}</span>
            {item.body && <span className="fxp-notices__body">{item.body}</span>}
            <time dateTime={item.createdAt} title={fullDate(item.createdAt)}>{relativeTime(item.createdAt, now)}</time>
          </span>
        </>;
        return (
          <li key={item.id} className={cx("fxp-notices__item", unread && "is-unread")} data-notice-id={item.id}>
            {item.href ? <Link href={item.href} className="fxp-notices__link" onClick={() => onOpen?.(item)}>{content}</Link> : <div className="fxp-notices__link">{content}</div>}
          </li>
        );
      })}
    </ul>
  );
}

/** The items under Today / Yesterday / Earlier headings (the notifications page). */
export function NotificationGroups({ items, Link, onOpen, empty, now }: { items: readonly NotificationItem[]; Link?: ShellLink; onOpen?: (item: NotificationItem) => void; empty?: ReactNode; now?: Date }) {
  if (!items.length) return <>{empty ?? <NotificationsEmpty />}</>;
  return (
    <div className="fxp-notices-groups">
      {groupNotificationsByDay(items, now).map(group => (
        <section key={group.day} className="fxp-notices-group" aria-label={group.day}>
          <h2 className="fxp-notices-group__title">{group.day}</h2>
          <NotificationItems items={group.items} Link={Link} onOpen={onOpen} now={now} />
        </section>
      ))}
    </div>
  );
}

/** The bell of the top bar: an unread count badge (capped at 9+), and a card with "Mark all as read", the latest notifications and a "See all notifications" link. Open state is the caller's, so it can load on open. */
export function NotificationBell({ unread, items, open, onOpenChange, seeAllHref, Link = "a", onOpenItem, loading = false, onMarkAll, markingAll = false, problem, now, cardClassName }: {
  unread: number; items: readonly NotificationItem[]; open?: boolean; onOpenChange?: (open: boolean) => void; seeAllHref: string; Link?: ShellLink; onOpenItem?: (item: NotificationItem) => void; loading?: boolean;
  onMarkAll?: () => void; markingAll?: boolean; problem?: string; now?: Date;
  /** Extra class on the portaled card, e.g. `ds-player-menu` so it takes the player palette outside the shell. */
  cardClassName?: string;
}) {
  const label = notificationBellLabel(unread);
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button type="button" className="app-icon-button fxp-bell" aria-label={label} title={label}>
          <Icon name="bell" />
          {unread > 0 && <span className="fxp-bell__count" aria-hidden="true">{notificationCount(unread)}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent className={cx("fxp-bell__card", cardClassName)} align="end" sideOffset={6} collisionPadding={8} aria-label="Notifications">
        <div className="fxp-bell__head">
          <p className="fxp-bell__title">Notifications</p>
          {onMarkAll && <button type="button" className="fxp-bell__mark" disabled={!unread || markingAll} aria-busy={markingAll || undefined} onClick={onMarkAll}>Mark all as read</button>}
        </div>
        {problem && <p className="fxp-bell__problem" role="alert">{problem}</p>}
        <div className="fxp-bell__list">
          {loading && !items.length ? <p className="fxp-bell__loading" role="status">Loading…</p> : <NotificationItems items={items} Link={Link} compact now={now} onOpen={item => { onOpenItem?.(item); onOpenChange?.(false); }} />}
        </div>
        <Link href={seeAllHref} className="fxp-bell__all" onClick={() => onOpenChange?.(false)}>See all notifications</Link>
      </PopoverContent>
    </Popover>
  );
}
