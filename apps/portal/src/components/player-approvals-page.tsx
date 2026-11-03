"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ActionMenu, Badge, Card, FileViewerModal, RecordDataTable, StatusBadge, Tabs } from "@fxp/design-system";
import type { ActionMenuItem, DataTableColumn, StatusTone } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { formatMoney } from "@/lib/closers";
import { paymentPlanLabel } from "@/lib/onboarding";
import { formatBytes } from "@/lib/receipt";
import { APPROVAL_VIEWS, approvalStatusLabel, receiptTypeLabel } from "@/lib/player-approvals";
import type { ApprovalRow, ApprovalStatus, PlayerApprover } from "@/lib/player-approvals";
import { usePageFocus } from "@/hooks/use-page-focus";
import { PlayerApproverStatus } from "./player-approver-status";

const PAGE_SIZES = [25, 50, 100] as const;
const TONE: Record<ApprovalStatus, StatusTone> = { awaiting_payment: "neutral", pending_review: "warning", approved: "success", changes_requested: "info", rejected: "danger" };
/** `approvers` is left out for a closer (plan 0053). */
type Listing = { rows: ApprovalRow[]; total: number; counts: Record<ApprovalStatus, number>; approvers?: PlayerApprover[] };
const EMPTY: Listing = { rows: [], total: 0, counts: { pending_review: 0, awaiting_payment: 0, approved: 0, changes_requested: 0, rejected: 0 } };

/** Date and time of a submission in the viewer's locale. */
export const submittedText = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

const dash = <span className="muted">—</span>;

/**
 * The items of a row's Action menu (plan 0042). The proof of payment opens the receipt viewer, for admins and for a closer's own rows (the row carries no receipt for anyone else); without a receipt the item stays, disabled.
 * A closer's row that was sent back and not replaced (`canResubmit`, plan 0053) adds Edit and resubmit, which opens the form with that submission's answers.
 */
export const rowMenuItems = (row: ApprovalRow, onDetails: (row: ApprovalRow) => void, onProof: (row: ApprovalRow) => void, onResubmit?: (row: ApprovalRow) => void): ActionMenuItem[] => [
  { label: "View details", onSelect: () => onDetails(row) },
  { label: "View proof of payment", onSelect: () => onProof(row), disabled: !row.receipt },
  ...(row.canResubmit && onResubmit ? [{ label: "Edit and resubmit", onSelect: () => onResubmit(row) }] : []),
];

/** The queue's columns (plan 0039; one Action menu per row since plan 0042). Money is shown as the rest of the portal shows it (`formatMoney`). */
export const approvalColumns = (onDetails: (row: ApprovalRow) => void, onProof: (row: ApprovalRow) => void, onResubmit?: (row: ApprovalRow) => void): DataTableColumn<ApprovalRow>[] => [
  { key: "name", header: "Player name", render: row => <><strong>{row.playerName}</strong><br /><span className="muted approval-email">{row.playerEmail}</span></> },
  { key: "program", header: "Program", render: row => row.program || dash },
  { key: "price", header: "Program price", render: row => formatMoney(row.totalPrice, row.currency) ?? dash },
  { key: "reported", header: "Amount reported", render: row => formatMoney(row.amountReported, row.currency) ?? dash },
  { key: "agreement", header: "Payment agreement", render: row => paymentPlanLabel(row.paymentPlan) || dash },
  { key: "submitted", header: "Submission date", render: row => submittedText(row.submittedAt) },
  { key: "status", header: "Status", render: row => <span className="approval-status"><StatusBadge tone={TONE[row.status]}>{approvalStatusLabel(row.status)}</StatusBadge>{row.repeatCount > 0 && <Badge muted>Repeat</Badge>}</span> },
  { key: "actions", header: "Action", render: row => <ActionMenu label={`Actions for ${row.playerName || row.playerEmail}`} items={rowMenuItems(row, onDetails, onProof, onResubmit)} /> },
];

/** Approvals queue: submissions by status, searchable and paged. Every row has an Action menu: its review page and its proof of payment. `readOnly` is a closer's view (plan 0053): their own submissions, no approver banner. */
export function PlayerApprovalsPage({ readOnly = false }: { readOnly?: boolean }) {
  const focusRevision = usePageFocus(), router = useRouter();
  const [view, setView] = useState<ApprovalStatus>("pending_review"), [page, setPage] = useState(1), [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const [search, setSearch] = useState(""), [q, setQ] = useState("");
  const [data, setData] = useState<Listing>(EMPTY), [loading, setLoading] = useState(true), [error, setError] = useState(""), [retry, setRetry] = useState(0);
  const [proof, setProof] = useState<ApprovalRow | null>(null);

  // Typing waits briefly so each keystroke is not a request.
  useEffect(() => { const timer = setTimeout(() => { setQ(search); setPage(1); }, 300); return () => clearTimeout(timer); }, [search]);
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      setLoading(true); setError("");
      try {
        const params = new URLSearchParams({ view, page: String(page), pageSize: String(pageSize) });
        if (q) params.set("q", q);
        const response = await fetch(`/api/approvals?${params}`, { signal: controller.signal });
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
      <div className="page-title"><p className="muted">{readOnly ? "Your submissions and where each one stands in approval" : "Onboarding submissions waiting for a decision"}</p><h1>Approvals</h1></div>
      {!readOnly && !loading && !error && data.approvers && <PlayerApproverStatus approvers={data.approvers} />}
      <Card className="users-table-card">
        <RecordDataTable label="Player approvals" toolbarStart={<Tabs tabs={tabs} active={view} onChange={value => { setView(value as ApprovalStatus); setPage(1); }} label="Approval status" id="approvals-tabs" />}
          columns={approvalColumns(row => router.push(`/approvals/${row.id}`), setProof, row => router.push(`/onboarding?from=${encodeURIComponent(row.id)}`))} rows={data.rows} rowKey={row => row.id}
          search={search} onSearchChange={setSearch} searchPlaceholder="Search name, email or program"
          page={page} pages={Math.max(1, Math.ceil(data.total / pageSize))} total={data.total} onPageChange={setPage}
          pageSize={pageSize} pageSizeOptions={PAGE_SIZES} onPageSizeChange={size => { setPageSize(size); setPage(1); }} recordNoun={["submission", "submissions"]}
          loading={loading} error={error} onRetry={() => setRetry(value => value + 1)} emptyMessage={q ? "No submissions match this search." : `No ${APPROVAL_VIEWS.find(item => item.value === view)?.label.toLowerCase()} submissions.`} />
      </Card>
      {proof?.receipt && <FileViewerModal key={proof.id} src={`/api/approvals/${encodeURIComponent(proof.id)}/receipt`} type={proof.receipt.type} label={`Payment receipt for ${proof.playerName}`} title="Payment receipt"
        description={`${receiptTypeLabel(proof.receipt.type)} receipt, ${formatBytes(proof.receipt.size)}`} onClose={() => setProof(null)} />}
    </div>
  );
}
