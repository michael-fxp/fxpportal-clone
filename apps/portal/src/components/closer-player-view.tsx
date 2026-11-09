"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Alert, buttonClass, Card, Icon, ReviewSections, StatusBadge } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { REGISTRATION_LABEL, REGISTRATION_TONE } from "@/lib/closers";
import type { CloserPlayerDetail } from "@/lib/closers";
import { PAYMENT_LINK_STATE_LABEL } from "@/lib/payment-link";
import { OnboardingSteps } from "@/components/onboarding-steps";
import { onboardingProgress } from "@/lib/onboarding-progress";
import { PaymentLinkButton } from "@/components/payment-link-button";
import { PaymentsCard } from "@/components/payments-card";
import { usePageFocus } from "@/hooks/use-page-focus";

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** One player's summary for the closer who submitted it, or any admin, with the Payments card (plan 0037). The onboarding progress steps sit under the title; invoices are not tracked yet. */
export function CloserPlayerView({ id }: { id: string }) {
  const focusRevision = usePageFocus();
  const [detail, setDetail] = useState<CloserPlayerDetail | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState(""), [reload, setReload] = useState(0);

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
  }, [id, focusRevision, reload]);

  if (loading && !detail) return <p className="muted" role="status">Loading player…</p>;
  if (!detail) return <div className="admin-grid"><Alert tone="error">{error || "This player could not be loaded."}</Alert><Link className={buttonClass({ variant: "secondary", size: "small" })} href="/closers/players">Back to My Players</Link></div>;
  const name = detail.groups[0]?.rows.slice(0, 2).map(row => row.value).filter(Boolean).join(" ") || "Player";
  return (
    <div className="admin-grid">
      <div className="page-title"><Link className="back-link" href="/closers/players"><Icon name="left" size={16} /> Back to My Players</Link><p className="muted">Closer: {detail.closerName || "—"} · Submitted {when(detail.submittedAt)}</p><h1>{name}</h1></div>
      <OnboardingSteps progress={onboardingProgress(detail.status, detail.paymentLink.latest?.state ?? null)} />
      <Card>
        <div className="approval-head"><StatusBadge tone={REGISTRATION_TONE[detail.status]} icon={detail.status === "approved" ? "check-circle" : undefined}>{REGISTRATION_LABEL[detail.status]}</StatusBadge></div>
        {detail.decisionReason && <Alert tone={detail.status === "rejected" ? "error" : "info"}>{detail.status === "rejected" ? "Rejected" : "Changes requested"}: {detail.decisionReason}</Alert>}
        {detail.status === "awaiting_payment" && <Alert tone="info">The player has not uploaded a payment receipt yet. Send them the payment link; the registration goes to Approvals once the receipt is in.</Alert>}
        {detail.canResubmit && <p><Link className={buttonClass()} href={`/onboarding?from=${detail.id}`}>Edit and resubmit</Link></p>}
        {detail.paymentLink.latest && <p className="muted">Payment link: {PAYMENT_LINK_STATE_LABEL[detail.paymentLink.latest.state]}{detail.paymentLink.latest.sentAt ? ` · sent ${when(detail.paymentLink.latest.sentAt)}` : ""}{detail.paymentLink.latest.state === "sent" ? ` · expires ${when(detail.paymentLink.latest.expiresAt)}` : ""}{detail.paymentLink.latest.paymentUrl ? " · includes a Pay now link" : ""}</p>}
        {detail.paymentLink.canSend && (
          <div className="approval-actions">
            <PaymentLinkButton id={detail.id} playerName={name} resend={detail.paymentLink.latest !== null} initialUrl={detail.paymentLink.latest?.paymentUrl ?? ""} variant={detail.status === "awaiting_payment" ? "primary" : "secondary"} onSent={() => setReload(value => value + 1)} />
          </div>
        )}
      </Card>
      <Card>
        <h2 className="section-title">Registration summary</h2>
        <ReviewSections sections={detail.groups.map(group => ({ title: group.title, rows: group.rows }))} />
      </Card>
      <PaymentsCard id={detail.id} />
      <p className="muted">Invoice status is not tracked yet.</p>
    </div>
  );
}
