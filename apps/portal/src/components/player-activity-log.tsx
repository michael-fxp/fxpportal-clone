"use client";
import { useEffect, useState } from "react";
import { Alert, Button, Dropdown, FormField, Icon, Pagination, Skeleton, Timeline } from "@fxp/design-system";
import type { TimelineItem } from "@fxp/design-system";
import { ACTIVITY_TYPES, ACTIVITY_TYPE_LABEL, activityTime } from "@/lib/activity-log";
import { eventDate, relativeTime } from "@/lib/player-detail";
import type { ActivityEvent } from "@/lib/player-detail";
import { failureMessage } from "@/lib/http";

/*
 * Issue #538 (PRD #535, AC 7): the staff activity feed in its own module, so the Player Detail page loads its code (`next/dynamic`) and its events
 * (GET /api/players/<id>/activity) only when the Activity tab or the Recent Activity card opens.
 */

/** How many events one page of the staff Activity tab shows (issue #275). */
export const ACTIVITY_PAGE = 20;
const ACTIVITY_TYPE_OPTIONS = [{ value: "", label: "All types" }, ...ACTIVITY_TYPES.map(type => ({ value: type, label: ACTIVITY_TYPE_LABEL[type] }))];

/**
 * The staff Activity tab (issue #275): every source in one list, newest first, with the time (DD/MM/YYYY HH:mm in the business time zone), who did it and a link to the
 * related page; filtered by type and paged. A link back to this same player page is left out. The player's own view keeps the plain timeline.
 */
export function ActivityLog({ events, now, zone = "Asia/Manila", contactId, titled = true }: { events: readonly ActivityEvent[]; now: number; zone?: string; contactId: string; /** Issue #394: false inside the Activity section card, whose header is the title. */ titled?: boolean }) {
  const [type, setType] = useState(""), [page, setPage] = useState(1);
  const shown = type ? events.filter(event => event.type === type) : events;
  const pages = Math.max(1, Math.ceil(shown.length / ACTIVITY_PAGE)), current = Math.min(page, pages), self = `/players/${encodeURIComponent(contactId)}`;
  const items: TimelineItem[] = shown.slice((current - 1) * ACTIVITY_PAGE, current * ACTIVITY_PAGE).map(event => ({
    id: event.id, title: event.title, tone: event.tone, date: activityTime(event.at, zone), dateTime: event.at, time: relativeTime(event.at, now),
    ...(event.actor ? { actor: event.actor } : {}), ...(event.href && event.href !== self ? { href: event.href } : {}),
  }));
  const body = (
    <>
      <div className={titled ? "player-activity__head" : "player-activity__head player-activity__head--filter"}>
        {titled && <h2 id="player-activity-all" className="section-title">Activity</h2>}
        <FormField label="Type"><Dropdown name="activityType" options={ACTIVITY_TYPE_OPTIONS} value={type} onChange={value => { setType(value); setPage(1); }} /></FormField>
      </div>
      <Timeline items={items} label="All activity" empty={type ? "No activity of this type." : "No recent activity."} />
      {pages > 1 && <Pagination page={current} pages={pages} onPageChange={setPage} />}
    </>
  );
  return titled ? <section aria-labelledby="player-activity-all" className="player-activity">{body}</section> : <div className="player-activity">{body}</div>;
}

/** How many events the staff Recent Activity card shows. */
export const RECENT_EVENTS = 5;
const timeline = (events: readonly ActivityEvent[], now: number): TimelineItem[] => events.map(event => ({ id: event.id, title: event.title, tone: event.tone, date: eventDate(event.at), dateTime: event.at, time: relativeTime(event.at, now) }));

type Feed = { status: "loading" } | { status: "ready"; events: ActivityEvent[] } | { status: "failed"; message: string };

/** The events at `href` (GET /api/players/<id>/activity), fetched once when the part mounts (its tab or card opened). */
export function useActivityFeed(href: string): Feed {
  const [feed, setFeed] = useState<Feed>({ status: "loading" });
  useEffect(() => {
    let live = true;
    fetch(href, { headers: { accept: "application/json" } })
      .then(async response => {
        if (!response.ok) throw new Error(await failureMessage(response, "The activity could not be loaded. Try again."));
        return (await response.json() as { activity: ActivityEvent[] }).activity;
      })
      .then(events => { if (live) setFeed({ status: "ready", events }); }, (failure: unknown) => {
        if (live) setFeed({ status: "failed", message: failure instanceof Error ? failure.message : "The activity could not be loaded. Try again." });
      });
    return () => { live = false; };
  }, [href]);
  return feed;
}

/** The fitted placeholder of the activity list while it loads: the filter row and a few timeline lines. */
export const ACTIVITY_LOADING = <div className="player-activity" aria-busy="true"><Skeleton variant="line" height={40} width="16rem" label="Loading the activity" /><Skeleton variant="table-rows" rows={4} columns={1} rowHeight={52} /></div>;

/** The staff Activity tab with its events fetched on open (`href`). */
export function StaffActivity({ href, now, zone, contactId }: { href: string; now: number; zone?: string; contactId: string }) {
  const feed = useActivityFeed(href);
  if (feed.status === "loading") return ACTIVITY_LOADING;
  if (feed.status === "failed") return <Alert tone="error">{feed.message}</Alert>;
  return <ActivityLog events={feed.events} now={now} zone={zone} contactId={contactId} titled={false} />;
}

/** The staff Overview's Recent Activity card body with its events fetched on open (`href`): the latest events and View all (the Activity tab). */
export function StaffRecentActivity({ href, now, onViewAll }: { href: string; now: number; onViewAll: () => void }) {
  const feed = useActivityFeed(href);
  if (feed.status === "failed") return <Alert tone="error">{feed.message}</Alert>;
  const events = feed.status === "ready" ? feed.events : [];
  return (
    <>
      <div className="player-recent__bar">
        <span className="player-recent__label">Latest events</span>
        {events.length > 0 && <Button type="button" variant="clear" size="small" onClick={onViewAll}>View all <Icon name="arrow-right" size={16} /></Button>}
      </div>
      {feed.status === "loading" ? <Skeleton variant="table-rows" rows={RECENT_EVENTS} columns={1} rowHeight={52} label="Loading the latest events" />
        : <Timeline items={timeline(events.slice(0, RECENT_EVENTS), now)} label="Recent activity" />}
    </>
  );
}
