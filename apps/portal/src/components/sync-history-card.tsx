"use client";
import { useEffect, useState } from "react";
import { Card, CardHeader, RecordDataTable, StatusBadge, Tooltip } from "@fxp/design-system";
import type { DataTableColumn, StatusTone } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { SYNC_HISTORY_PAGE_SIZES, syncErrorLabels, syncErrorText, syncHistoryTriggerLabels, syncStatusLabels } from "@/lib/player-sync";
import type { SyncRun, SyncRunPage, SyncStatus } from "@/lib/player-sync";

/**
 * The import page's "Sync history" card (plan 0083): every `ghl_sync_runs` row, newest first, paged on the server. The same `RecordDataTable` and pagination as
 * Players, with its loading, error and empty states. Read only; it shows on staging too (no personal data in the rows).
 */
const STATUS_TONES: Record<SyncStatus, StatusTone> = { done: "success", failed: "danger", skipped: "warning" };
const dash = <span className="muted">—</span>;
/** A run's start in Manila time, 12-hour with the zone: "10 Nov 2026, 2:30 AM PHT". */
export const manilaTime = (iso: string) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const day = date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Manila" });
  const time = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Manila" });
  return `${day}, ${time} PHT`;
};

export const syncHistoryColumns: DataTableColumn<SyncRun>[] = [
  { key: "started", header: "Started", render: run => <time dateTime={run.startedAt}>{manilaTime(run.startedAt)}</time> },
  { key: "trigger", header: "Trigger", render: run => syncHistoryTriggerLabels[run.trigger] },
  { key: "status", header: "Status", render: run => <StatusBadge tone={STATUS_TONES[run.status]}>{syncStatusLabels[run.status]}</StatusBadge> },
  { key: "seen", header: "Seen", render: run => run.seen },
  { key: "added", header: "Added", render: run => run.added },
  { key: "skipped", header: "Not in a list", render: run => run.skipped },
  // A few words in the cell, the full sentence on hover or focus.
  { key: "error", header: "Error", render: run => run.error ? <Tooltip content={syncErrorText[run.error]}><span tabIndex={0}>{syncErrorLabels[run.error]}</span></Tooltip> : dash },
];

type TableProps = { data: SyncRunPage; loading: boolean; error: string; onRetry: () => void; onPageChange: (page: number) => void; onPageSizeChange: (size: number) => void };

/** The table alone, driven by props (rendered in tests without a browser). */
export function SyncHistoryTable({ data, loading, error, onRetry, onPageChange, onPageSizeChange }: TableProps) {
  return (
    <RecordDataTable label="Sync history" columns={syncHistoryColumns} rows={data.rows} rowKey={run => run.id}
      page={data.page} pages={Math.max(1, Math.ceil(data.total / data.pageSize))} total={data.total} onPageChange={onPageChange}
      pageSize={data.pageSize} pageSizeOptions={SYNC_HISTORY_PAGE_SIZES} onPageSizeChange={onPageSizeChange} recordNoun={["run", "runs"]}
      loading={loading} error={error} onRetry={onRetry} emptyMessage="No sync has run yet." />
  );
}

export function SyncHistoryCard() {
  const [page, setPage] = useState(1), [pageSize, setPageSize] = useState<number>(SYNC_HISTORY_PAGE_SIZES[0]);
  const [data, setData] = useState<SyncRunPage>({ rows: [], total: 0, page: 1, pageSize: SYNC_HISTORY_PAGE_SIZES[0] });
  const [loading, setLoading] = useState(true), [error, setError] = useState(""), [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      setLoading(true); setError("");
      try {
        const response = await fetch(`/api/players/import/sync-runs?${new URLSearchParams({ page: String(page), pageSize: String(pageSize) })}`, { signal: controller.signal });
        if (!response.ok) throw new Error(await failureMessage(response, "The sync history could not be loaded."));
        const result = await response.json() as SyncRunPage;
        if (!controller.signal.aborted) setData(result);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "The sync history could not be loaded.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [page, pageSize, retry]);

  return (
    <Card className="users-table-card">
      <CardHeader title="Sync history" />
      <SyncHistoryTable data={{ ...data, page, pageSize }} loading={loading} error={error} onRetry={() => setRetry(value => value + 1)}
        onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1); }} />
    </Card>
  );
}
