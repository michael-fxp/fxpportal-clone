"use client";
import { useMemo, useState } from "react";
import { NavLink } from "./nav-link";
import { Card, RecordDataTable, StatusBadge, Tabs } from "@fxp/design-system";
import type { DataTableColumn } from "@fxp/design-system";
import { CV_STATUS_LABEL, CV_STATUS_TONE, cvNeedsAdmin } from "@/lib/cv";
import type { CvQueueRow } from "@/lib/cv";
import { eventDate, relativeTime } from "@/lib/player-detail";
import { cvOpenedKey, markCvOpened, openPdfProps } from "@/lib/cv-opened";
import { WAITING_FOR_FUNDS } from "@/lib/invoice";
import { CV_UPDATE_REQUESTED } from "@/lib/live-self-service";

const PAGE_SIZES = [25, 50, 100] as const;
const VIEWS = [{ value: "needs", label: "Needs an admin" }, { value: "all", label: "All" }] as const;
const reviewHref = (row: CvQueueRow) => `/cv-review/${encodeURIComponent(row.contactId)}`;

/** The queue's columns. A `form_sent` row stays visible even though its form may never be filled: the portal gets no signal from GHL (plan 0075, Risks). */
export const cvQueueColumns = (now: number): DataTableColumn<CvQueueRow>[] => [
  { key: "name", header: "Player name", render: row => <NavLink className="player-name-link" href={reviewHref(row)}>{row.playerName || "Unnamed player"}</NavLink> },
  // Issue #490: a live player's open update request shows beside the status, which stays Approved. Issue #819: so does a CV that waits for funds.
  { key: "status", header: "Status", render: row => <span className="cv-queue__status"><StatusBadge tone={CV_STATUS_TONE[row.status]}>{CV_STATUS_LABEL[row.status]}</StatusBadge>{row.updateRequested && <StatusBadge tone="warning">{CV_UPDATE_REQUESTED}</StatusBadge>}{row.waitingForFunds && <StatusBadge tone="neutral">{WAITING_FOR_FUNDS}</StatusBadge>}</span> },
  { key: "source", header: "Source", render: row => (row.source === "own" ? "Own CV" : "CV form") },
  { key: "link", header: "CV review link", render: row => (row.reviewUrl ? <a className="player-link" href={row.reviewUrl} target="_blank" rel="noopener noreferrer">Open</a> : <span className="muted">—</span>) },
  { key: "ready", header: "Ready CV", render: row => (row.hasFile ? <a className="player-link" href={`/api/cv-review/${encodeURIComponent(row.contactId)}/file`} {...openPdfProps(() => markCvOpened(cvOpenedKey(row.contactId, row.updatedAt)))}>Open PDF</a> : <span className="muted">—</span>) },
  { key: "updated", header: "Last change", render: row => <span title={eventDate(row.updatedAt)}>{relativeTime(row.updatedAt, now)}</span> },
];

/** CV Review (plan 0075), admins only. The page's server part reads every row; the default view is the rows waiting on an admin, and a second view shows all. */
export function CvReviewPage({ rows, now }: { rows: readonly CvQueueRow[]; now: number }) {
  const [view, setView] = useState<"needs" | "all">("needs"), [search, setSearch] = useState(""), [page, setPage] = useState(1), [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const needs = useMemo(() => rows.filter(row => cvNeedsAdmin(row.status, row.portalFlow) || row.updateRequested), [rows]);
  const shown = (view === "needs" ? needs : rows).filter(row => row.playerName.toLowerCase().includes(search.trim().toLowerCase()));
  const pages = Math.max(1, Math.ceil(shown.length / pageSize)), current = Math.min(page, pages);
  const tabs = VIEWS.map(item => ({ value: item.value, label: `${item.label} (${item.value === "needs" ? needs.length : rows.length})` }));
  return (
    <div className="admin-grid">
      <h1 className="sr-only">CV Review</h1>
      <Card className="users-table-card">
        <RecordDataTable label="CV review queue" toolbarStart={<Tabs tabs={tabs} active={view} onChange={value => { setView(value as "needs" | "all"); setPage(1); }} label="CV review view" id="cv-review-tabs" />}
          columns={cvQueueColumns(now)} rows={shown.slice((current - 1) * pageSize, current * pageSize)} rowKey={row => row.contactId}
          search={search} onSearchChange={value => { setSearch(value); setPage(1); }} searchPlaceholder="Search player name"
          page={current} pages={pages} total={shown.length} onPageChange={setPage} pageSize={pageSize} pageSizeOptions={PAGE_SIZES} onPageSizeChange={size => { setPageSize(size); setPage(1); }} recordNoun={["CV", "CVs"]}
          stackOnMobile emptyMessage={search ? "No players match this search." : view === "needs" ? "No CVs are waiting on an admin." : "No player has started a CV yet."} />
      </Card>
    </div>
  );
}
