"use client";
import { useEffect, useRef, useState } from "react";
import { Alert, DatePicker, Dropdown, FormField, RecordDataTable, StatusBadge } from "@fxp/design-system";
import { ACTIVITY_TYPES, ACTIVITY_TYPE_LABEL, activityTime, filterQuery, PAGE_SIZES } from "@/lib/activity-log";
import type { ActivityFilters, ActivityPage, ActorOption, LogEntry } from "@/lib/activity-log";
import { failureMessage } from "@/lib/http";
import { SEARCH_CAP } from "@/lib/search-term";

const TYPE_OPTIONS = [{ value: "", label: "All types" }, ...ACTIVITY_TYPES.map(type => ({ value: type, label: ACTIVITY_TYPE_LABEL[type] }))];

/**
 * Issue #275: every player's activity (admins only), newest first. Filters: type, who did it, a date range (business time zone) and the player's name; paged on the
 * server. The filters are kept in the address, so a filtered view can be shared or reloaded. Read only.
 */
export function ActivityLogPage({ initial, filters: start, actors, zone }: { initial: ActivityPage; filters: ActivityFilters; actors: readonly ActorOption[]; zone: string }) {
  const [filters, setFilters] = useState<ActivityFilters>(start), [data, setData] = useState(initial);
  const [loading, setLoading] = useState(false), [error, setError] = useState("");
  const first = useRef(true), request = useRef(0);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const query = filterQuery(filters), id = ++request.current;
    window.history.replaceState(null, "", `/activity${query}`);
    setLoading(true); setError("");
    (async () => {
      try {
        const response = await fetch(`/api/activity${query}`, { cache: "no-store" });
        if (id !== request.current) return;
        if (!response.ok) { setError(await failureMessage(response, "The activity log could not be loaded. Try again.")); return; }
        setData(await response.json() as ActivityPage);
      } catch { if (id === request.current) setError("We could not reach the server. Try again."); }
      finally { if (id === request.current) setLoading(false); }
    })();
  }, [filters]);
  const change = (patch: Partial<ActivityFilters>) => setFilters(current => ({ ...current, page: 1, ...patch }));
  const active = [filters.type, filters.actor, filters.from, filters.to, filters.contactId].filter(Boolean).length;
  return (
    <div className="admin-grid">
      <h1>Activity</h1>
      <p className="muted">Everything recorded for every player, newest first. Times are in the business time zone ({zone}).</p>
      {error && <Alert tone="error">{error}</Alert>}
      <RecordDataTable<LogEntry> label="Activity log" rows={data.entries} rowKey={entry => entry.id} recordNoun={["event", "events"]} stackOnMobile loading={loading}
        searchMaxLength={SEARCH_CAP} search={filters.q ?? ""} onSearchChange={q => change({ q: q || undefined })} searchPlaceholder="Search by player name"
        filters={<div className="fxp-row">
          <FormField label="Type"><Dropdown name="type" options={TYPE_OPTIONS} value={filters.type ?? ""} onChange={value => change({ type: (value || undefined) as ActivityFilters["type"] })} /></FormField>
          <FormField label="Done by"><Dropdown name="actor" options={[{ value: "", label: "Anyone" }, ...actors]} value={filters.actor ?? ""} onChange={value => change({ actor: value || undefined })} /></FormField>
          <FormField label="From"><DatePicker name="from" value={filters.from ?? ""} max={filters.to} onChange={value => change({ from: value || undefined })} /></FormField>
          <FormField label="To"><DatePicker name="to" value={filters.to ?? ""} min={filters.from} onChange={value => change({ to: value || undefined })} /></FormField>
        </div>}
        activeFilters={active} filterLabel="Filter"
        page={data.page} pages={data.pages} total={data.total} onPageChange={page => setFilters(current => ({ ...current, page }))}
        pageSize={data.size} pageSizeOptions={PAGE_SIZES} onPageSizeChange={size => change({ size })}
        emptyMessage={active || filters.q ? "No activity matches. Clear the search or the filters." : "No activity yet."}
        columns={[
          { key: "when", header: "When", render: entry => <time dateTime={entry.at}>{activityTime(entry.at, zone)}</time> },
          { key: "player", header: "Player", render: entry => entry.contactId ? <a href={`/players/${encodeURIComponent(entry.contactId)}?tab=activity`}>{entry.playerName || "Unnamed player"}</a> : (entry.playerName || "Not linked yet") },
          { key: "type", header: "Type", render: entry => <StatusBadge>{ACTIVITY_TYPE_LABEL[entry.type]}</StatusBadge> },
          { key: "activity", header: "Activity", render: entry => entry.href ? <a href={entry.href}>{entry.title}</a> : entry.title },
          { key: "actor", header: "Done by", render: entry => entry.actor },
        ]} />
    </div>
  );
}
