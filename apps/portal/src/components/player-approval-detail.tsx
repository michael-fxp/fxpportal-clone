"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, Button, Card, ConfirmModal, DecisionHistory, FileThumbnail, Icon, Modal, ReasonModal, ReviewSections, StatusBadge } from "@fxp/design-system";
import type { DecisionItem, IconName, StatusTone } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { formatBytes } from "@/lib/onboarding";
import { DECISION_LABEL, REASON_MAX, approvalStatusLabel, receiptTypeLabel } from "@/lib/player-approvals";
import type { ApprovalFile, ApprovalStatus, Decision } from "@/lib/player-approvals";
import { submittedText } from "./player-approvals-page";

type Detail = {
  id: string; reference: string; status: ApprovalStatus; statusLabel: string; version: number; submittedAt: string; decidedAt: string | null; decisionReason: string | null;
  reviewer: string | null; linked: boolean; submittedBy: { name: string; email: string } | null; applicantName: string;
  groups: { title: string; rows: { label: string; value: string }[] }[];
  receipt: ApprovalFile | null; hasReceipt: boolean;
  repeats: { id: string; reference: string; status: ApprovalStatus; submittedAt: string }[];
  decisions: { id: string; decision: ApprovalStatus; fromStatus: string; reason: string | null; actorName: string; decidedAt: string }[];
  canDecide: boolean; canViewReceipt: boolean; approverConfigured: boolean;
};

const TONE: Record<ApprovalStatus, StatusTone> = { pending_review: "warning", approved: "success", changes_requested: "info", rejected: "danger" };
const ICON: Record<Decision, IconName> = { approve: "check-circle", request_changes: "edit", reject: "x-circle" };
/** What each decision is called once recorded, in the history. */
const RECORDED: Record<ApprovalStatus, string> = { pending_review: "Submitted", approved: "Approved", changes_requested: "Changes requested", rejected: "Rejected" };
const DONE: Record<Decision, string> = { approve: "Approved. The player was added to Player Portal Management.", request_changes: "Changes requested. The applicant can send a corrected form.", reject: "Rejected." };
const REASON: Record<Exclude<Decision, "approve">, { title: string; label: string; placeholder: string; confirm: string; tone: "brand" | "danger" }> = {
  request_changes: { title: "Request changes", label: "What should the applicant correct?", placeholder: "Say what is missing or unclear, so the applicant knows what to send again.", confirm: "Request changes", tone: "brand" },
  reject: { title: "Reject application", label: "Reason for rejecting", placeholder: "Why this application is being rejected.", confirm: "Reject", tone: "danger" },
};

/** One submission: review sections, the receipt, the decision buttons (approver only) and the decision history. */
export function PlayerApprovalDetail({ id }: { id: string }) {
  const [detail, setDetail] = useState<Detail | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState(""), [reload, setReload] = useState(0);
  const router = useRouter();
  const [dialog, setDialog] = useState<Decision | null>(null), [receiptOpen, setReceiptOpen] = useState(false), [busy, setBusy] = useState(false), [actionError, setActionError] = useState(""), [notice, setNotice] = useState("");
  // A stale view is kept apart from load errors: reloading the submission must not wipe the message.
  const [stale, setStale] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      setLoading(true); setError("");
      try {
        const response = await fetch(`/api/player-approvals/${encodeURIComponent(id)}`, { signal: controller.signal });
        if (!response.ok) throw new Error(await failureMessage(response, "This submission could not be loaded."));
        const result = await response.json() as Detail;
        if (!controller.signal.aborted) setDetail(result);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "This submission could not be loaded.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [id, reload]);

  function closeDialog() { setDialog(null); setActionError(""); }
  async function decide(decision: Decision, reason?: string) {
    if (!detail || busy) return;
    setBusy(true); setActionError(""); setNotice(""); setStale("");
    try {
      const response = await fetch(`/api/player-approvals/${encodeURIComponent(id)}/decision`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ decision, reason, version: detail.version }),
      });
      if (!response.ok) {
        const message = await failureMessage(response, "The decision could not be recorded.");
        // A stale view or a decision made elsewhere: close the dialog and show the current state.
        if (response.status === 409) { closeDialog(); setStale(message); setReload(value => value + 1); }
        else setActionError(message);
        return;
      }
      setDialog(null); setNotice(DONE[decision]); setReload(value => value + 1);
      router.refresh(); // The sidebar count of pending submissions comes from the layout.
    } catch {
      setActionError("The decision could not be recorded. Try again.");
    } finally { setBusy(false); }
  }

  if (loading && !detail) return <p className="muted" role="status">Loading submission…</p>;
  if (!detail) return <div className="admin-grid"><Alert tone="error">{error || "This submission could not be loaded."}</Alert><Link className="btn btn-outline btn-sm" href="/player-approvals">Back to Player Approvals</Link></div>;

  const pending = detail.status === "pending_review", receiptUrl = `/api/player-approvals/${encodeURIComponent(id)}/receipt`;
  const items: DecisionItem[] = [...detail.decisions].reverse().map(item => ({
    id: item.id, title: RECORDED[item.decision], tone: TONE[item.decision], reason: item.reason ?? undefined,
    meta: `${item.actorName} · ${submittedText(item.decidedAt)}`,
  }));
  return (
    <div className="admin-grid">
      <div className="page-title"><Link className="back-link" href="/player-approvals"><Icon name="left" size={16} /> Back to Player Approvals</Link><p className="muted">Player Approvals · {detail.reference} · Submitted {submittedText(detail.submittedAt)}{detail.submittedBy ? <> by {detail.submittedBy.name}</> : " via the public form"}</p><h1>{detail.applicantName}</h1></div>
      {!detail.approverConfigured && <Alert tone="error">No Player Approver is set, so nobody can approve, reject or request changes. An admin can designate one in User Details.</Alert>}
      {error && <Alert tone="error">{error}</Alert>}
      {stale && <Alert tone="error">{stale}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}
      <Card>
        <div className="approval-head">
          <StatusBadge tone={TONE[detail.status]} icon={detail.status === "approved" ? "check-circle" : undefined}>{detail.statusLabel}</StatusBadge>
          {detail.linked && <span className="muted">Linked to a Player Portal Management contact</span>}
        </div>
        {detail.repeats.length > 0 && (
          <Alert tone="info">This email has sent {detail.repeats.length === 1 ? "another submission" : `${detail.repeats.length} other submissions`}: {detail.repeats.map(item => `${item.reference} (${approvalStatusLabel(item.status)})`).join(", ")}. Each one is kept separately.</Alert>
        )}
        {pending && !detail.canDecide && <Alert tone="info">Only the Player Approver can record a decision. You can review the details below.</Alert>}
        {pending && detail.canDecide && (
          <div className="approval-actions">
            <Button type="button" onClick={() => setDialog("approve")}>Approve</Button>
            <Button type="button" variant="outline" onClick={() => setDialog("request_changes")}>Request changes</Button>
            <Button type="button" variant="danger" onClick={() => setDialog("reject")}>Reject</Button>
          </div>
        )}
      </Card>
      <Card>
        <h2 className="section-title">Application</h2>
        <ReviewSections sections={detail.groups.map(group => ({ title: group.title, rows: group.rows }))} />
      </Card>
      <Card>
        <h2 className="section-title">Payment receipt</h2>
        {!detail.hasReceipt && <p className="muted">No receipt on file.</p>}
        {detail.hasReceipt && !detail.canViewReceipt && <p className="muted">A receipt is on file. Admins can open it.</p>}
        {detail.receipt && detail.canViewReceipt && (
          <div className="approval-receipt">
            <FileThumbnail key={receiptUrl} src={receiptUrl} type={detail.receipt.type} label={`Payment receipt for ${detail.applicantName}`} onOpen={() => setReceiptOpen(true)} />
            <span>{receiptTypeLabel(detail.receipt.type)} receipt, {formatBytes(detail.receipt.size)}</span>
            <Button type="button" variant="outline" size="small" onClick={() => setReceiptOpen(true)}>
              <Icon name={detail.receipt.type === "application/pdf" ? "file-pdf" : "file-image"} size={16} /> Open receipt
            </Button>
          </div>
        )}
      </Card>
      <Card>
        <h2 className="section-title">Decision history</h2>
        <DecisionHistory items={items} emptyText="No decisions yet. Decisions are kept here once recorded." />
      </Card>
      {receiptOpen && detail.receipt && <Modal open size="xl" title="Payment receipt" onClose={() => setReceiptOpen(false)}
        description={`${receiptTypeLabel(detail.receipt.type)} receipt, ${formatBytes(detail.receipt.size)}`}
        footer={<a className="btn btn-outline" href={receiptUrl} target="_blank" rel="noopener noreferrer">Open in new tab</a>}>
        {detail.receipt.type === "application/pdf"
          ? <iframe className="approval-receipt__view" src={receiptUrl} title={`Payment receipt for ${detail.applicantName}`} />
          : <img className="approval-receipt__view" src={receiptUrl} alt={`Payment receipt for ${detail.applicantName}`} />}
      </Modal>}
      {dialog === "approve" && <ConfirmModal open title="Approve player" icon={ICON.approve} tone="success" confirmLabel="Approve" busy={busy} error={actionError}
        description={`Approve ${detail.applicantName}? They are added to Player Portal Management as a new contact tagged pro_pathway. This does not confirm payment, program status, profile or opportunity access.`}
        onConfirm={() => void decide("approve")} onClose={closeDialog} />}
      {(dialog === "request_changes" || dialog === "reject") && <ReasonModal open title={REASON[dialog].title} icon={ICON[dialog]} tone={REASON[dialog].tone} label={REASON[dialog].label}
        placeholder={REASON[dialog].placeholder} maxLength={REASON_MAX} confirmLabel={REASON[dialog].confirm} busy={busy} error={actionError}
        description={`${DECISION_LABEL[dialog]} for ${detail.applicantName}. The reason is kept in the decision history.`}
        onSubmit={reason => void decide(dialog, reason)} onClose={closeDialog} />}
    </div>
  );
}
