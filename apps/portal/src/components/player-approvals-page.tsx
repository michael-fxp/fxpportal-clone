"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Badge, Card, RecordDataTable, StatusBadge, Tabs } from "@fxp/design-system";
import type { DataTableColumn, StatusTone } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { APPROVAL_VIEWS, approvalStatusLabel } from "@/lib/player-approvals";
import type { ApprovalRow, ApprovalStatus, PlayerApprover } from "@/lib/player-approvals";
import { usePageFocus } from "@/hooks/use-page-focus";
import { PlayerApproverStatus } from "./player-approver-status";

const PAGE_SIZES = [25, 50, 100] as const;
const TONE: Record<ApprovalStatus, StatusTone> = { pending_review: "warning", approved: "success", changes_requested: "info", rejected: "danger" };
type Listing = { rows: ApprovalRow[]; total: number; counts: Record<ApprovalStatus, number>; approvers: PlayerApprover[] };
const EMPTY: Listing = { rows: [], total: 0, counts: { pending_review: 0, approved: 0, changes_requested: 0, rejected: 0 }, approvers: [] };

/** Date and time of a submission in the viewer's locale. */
export const submittedText = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

const columns: DataTableColumn<ApprovalRow>[] = [
  { key: "name", header: "Player name", render: row => <strong>{row.playerName}</strong> },
  { key: "email", header: "Email", render: row => <span className="approval-email">{row.playerEmail}</span> },
  { key: "program", header: "Program", render: row => row.program || <span className="muted">—</span> },
  { key: "submitted", header: "Submitted", render: row => submittedText(row.submittedAt) },
  { key: "status", header: "Status", render: row => <span className="approval-status"><StatusBadge tone={TONE[row.status]}>{approvalStatusLabel(row.status)}</StatusBadge>{row.repeatCount > 0 && <Badge muted>Repeat</Badge>}</span> },
  { key: "view", header: "Action", render: row => <Link className="btn btn-outline btn-sm" href={`/player-approvals/${row.id}`} aria-label={`View ${row.playerName}`}>View</Link> },
];

/** Player Approvals queue: submissions by status, searchable and paged. Every row opens its review page. */
export function PlayerApprovalsPage() {
  const focusRevision = usePageFocus();
  const [view, setView] = useState<ApprovalStatus>("pending_review"), [page, setPage] = useState(1), [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const [search, setSearch] = useState(""), [q, setQ] = useState("");
  const [data, setData] = useState<Listing>(EMPTY), [loading, setLoading] = useState(true), [error, setError] = useState(""), [retry, setRetry] = useState(0);

  // Typing waits briefly so each keystroke is not a request.
  useEffect(() => { const timer = setTimeout(() => { setQ(search); setPage(1); }, 300); return () => clearTimeout(timer); }, [search]);
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      setLoading(true); setError("");
      try {
        const params = new URLSearchParams({ view, page: String(page), pageSize: String(pageSize) });
        if (q) params.set("q", q);
        const response = await fetch(`/api/player-approvals?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error(await failureMessage(response, "Applications could not be loaded."));
        const result = await response.json() as Listing;
        if (!controller.signal.aborted) setData(result);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Applications could not be loaded.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [view, page, pageSize, q, retry, focusRevision]);

  const tabs = APPROVAL_VIEWS.map(item => ({ value: item.value, label: `${item.label} (${data.counts[item.value]})` }));
  return (
    <div className="admin-grid">
      <div className="page-title"><p className="muted">Onboarding submissions waiting for a decision</p><h1>Player Approvals</h1></div>
      {!loading && !error && <PlayerApproverStatus approvers={data.approvers} />}
      <Card className="users-table-card">
        <RecordDataTable label="Player approvals" toolbarStart={<Tabs tabs={tabs} active={view} onChange={value => { setView(value as ApprovalStatus); setPage(1); }} label="Approval status" id="approvals-tabs" />}
          columns={columns} rows={data.rows} rowKey={row => row.id}
          search={search} onSearchChange={setSearch} searchPlaceholder="Search name, email or program"
          page={page} pages={Math.max(1, Math.ceil(data.total / pageSize))} total={data.total} onPageChange={setPage}
          pageSize={pageSize} pageSizeOptions={PAGE_SIZES} onPageSizeChange={size => { setPageSize(size); setPage(1); }} recordNoun={["submission", "submissions"]}
          loading={loading} error={error} onRetry={() => setRetry(value => value + 1)} emptyMessage={q ? "No submissions match this search." : `No ${APPROVAL_VIEWS.find(item => item.value === view)?.label.toLowerCase()} submissions.`} />
      </Card>
    </div>
  );
}
