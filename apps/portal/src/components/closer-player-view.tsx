"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Alert, Card, Icon, ReviewSections, StatusBadge } from "@fxp/design-system";
import type { StatusTone } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { REGISTRATION_LABEL, formatMoney } from "@/lib/closers";
import type { CloserPlayerDetail } from "@/lib/closers";
import type { ApprovalStatus } from "@/lib/player-approvals";
import { usePageFocus } from "@/hooks/use-page-focus";

const TONE: Record<ApprovalStatus, StatusTone> = { pending_review: "warning", approved: "success", changes_requested: "info", rejected: "danger" };
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** One player's read-only summary for the closer who submitted it, or any admin. Installments, invoices and onboarding progress are not tracked yet. */
export function CloserPlayerView({ id }: { id: string }) {
  const focusRevision = usePageFocus();
  const [detail, setDetail] = useState<CloserPlayerDetail | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      setLoading(true); setError("");
      try {
        const response = await fetch(`/api/closers/players/${encodeURIComponent(id)}`, { signal: controller.signal });
        if (!response.ok) throw new Error(await failureMessage(response, "This player could not be loaded."));
        const result = await response.json() as CloserPlayerDetail;
        if (!controller.signal.aborted) setDetail(result);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "This player could not be loaded.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [id, focusRevision]);

  if (loading && !detail) return <p className="muted" role="status">Loading player…</p>;
  if (!detail) return <div className="admin-grid"><Alert tone="error">{error || "This player could not be loaded."}</Alert><Link className="btn btn-outline btn-sm" href="/closers">Back to Closer Dashboard</Link></div>;
  const name = detail.groups[0]?.rows.slice(0, 2).map(row => row.value).filter(Boolean).join(" ") || "Player";
  return (
    <div className="admin-grid">
      <div className="page-title"><Link className="back-link" href="/closers"><Icon name="left" size={16} /> Back to Closer Dashboard</Link><p className="muted">Closer: {detail.closerName || "—"} · Submitted {when(detail.submittedAt)}</p><h1>{name}</h1></div>
      <Card>
        <div className="approval-head"><StatusBadge tone={TONE[detail.status]} icon={detail.status === "approved" ? "check-circle" : undefined}>{REGISTRATION_LABEL[detail.status]}</StatusBadge></div>
        {detail.decisionReason && <Alert tone={detail.status === "rejected" ? "error" : "info"}>{detail.status === "rejected" ? "Rejected" : "Changes requested"}: {detail.decisionReason}</Alert>}
        {detail.canResubmit && <p><Link className="btn" href={`/closers/onboarding?from=${detail.id}`}>Edit and resubmit</Link></p>}
      </Card>
      <Card>
        <h2 className="section-title">Registration summary</h2>
        <ReviewSections sections={detail.groups.map(group => ({ title: group.title, rows: group.rows }))} />
      </Card>
      <Card>
        <h2 className="section-title">Balance and follow-up</h2>
        <ReviewSections sections={[{ title: "Payments", rows: [
          { label: "Remaining balance", value: detail.remaining === null ? "Not known (price or amount paid missing)" : formatMoney(detail.remaining, detail.currency) ?? "" },
          { label: "Installment schedule", value: "Not tracked yet" }, { label: "Invoice status", value: "Not tracked yet" }, { label: "Onboarding progress", value: "Not tracked yet" },
        ] }]} />
      </Card>
    </div>
  );
}
