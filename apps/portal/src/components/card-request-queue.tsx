"use client";
import Link from "next/link";
import { useCallback } from "react";
import { Card, Dropdown, FormField, RecordDataTable, StatusBadge } from "@fxp/design-system";
import type { DataTableColumn } from "@fxp/design-system";
import { useLocalTable } from "@/hooks/use-local-table";
import type { CardQueueRow } from "@/server/payment-flow";

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";
const TARGET_MS = 12 * 60 * 60 * 1000;
const late = (row: CardQueueRow, now: number) => !row.firstActionAt && now - Date.parse(row.requestedAt) > TARGET_MS;
const FILTERS = [{ value: "", label: "All requests" }, { value: "card_requested", label: "Card requested" }, { value: "card_link_sent", label: "Card link sent" }, { value: "late", label: "Over 12 hours" }];

/**
 * The Card requests tab of Approvals (plan 0108, plan 2; UI refresh): every open request, oldest first, with search, a status filter and paging like the Players table.
 * A request not acted on within the 12-hour target is flagged Over 12 hours. Each name opens /approvals/[id].
 */
export function CardRequestQueue({ rows, now }: { rows: readonly CardQueueRow[]; now: number }) {
  const text = useCallback((row: CardQueueRow) => `${row.playerName} ${row.playerEmail} ${row.reasonLabel} ${row.statusLabel}`, []);
  const matches = useCallback((row: CardQueueRow, filter: string) => filter === "late" ? late(row, now) : row.status === filter, [now]);
  const table = useLocalTable(rows, { text, matches });
  const columns: DataTableColumn<CardQueueRow>[] = [
    { key: "player", header: "Player", render: row => <><Link className="player-name-link" href={`/approvals/${encodeURIComponent(row.id)}`}>{row.playerName || row.playerEmail}</Link>{row.playerName && <><br /><span className="muted approval-email">{row.playerEmail}</span></>}</> },
    { key: "status", header: "Status", render: row => <span className="approval-status"><StatusBadge tone="info">{row.statusLabel}</StatusBadge>{late(row, now) && <StatusBadge tone="warning">Over 12 hours</StatusBadge>}</span> },
    { key: "reason", header: "Reason", render: row => row.reasonLabel },
    { key: "requested", header: "Requested", render: row => when(row.requestedAt) },
    { key: "first", header: "First action", render: row => row.firstActionAt ? when(row.firstActionAt) : <span className="muted">Not acted on yet</span> },
  ];
  return (
    <Card className="users-table-card">
      <RecordDataTable label="Card requests" columns={columns} rows={table.rows} rowKey={row => row.id}
        search={table.search} onSearchChange={table.onSearchChange} searchPlaceholder="Search name, email or reason"
        filters={<FormField label="Status"><Dropdown name="cardStatus" options={FILTERS} value={table.filter} onChange={table.setFilter} placeholder="All requests" /></FormField>}
        activeFilters={table.filter ? 1 : 0} filterLabel="Filter"
        page={table.page} pages={table.pages} total={table.total} onPageChange={table.onPageChange} pageSize={table.pageSize} pageSizeOptions={table.pageSizes} onPageSizeChange={table.onPageSizeChange}
        recordNoun={["request", "requests"]} emptyMessage={table.search || table.filter ? "No card requests match. Clear the search or the filter." : "No open card requests. New requests show here, oldest first."} />
    </Card>
  );
}
