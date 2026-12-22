"use client";
import { useEffect, useState } from "react";
import { NavLink } from "./nav-link";
import { Alert, buttonClass, Card, CardHeader, FactGrid, ReviewSections, StatusBadge } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { longDateTime } from "@/lib/dates";
import { REGISTRATION_LABEL, REGISTRATION_TONE } from "@/lib/closers";
import type { CloserPlayerDetail } from "@/lib/closers";
import { PAYMENT_LINK_STATE_LABEL } from "@/lib/payment-link";
import { formatMinor } from "@/lib/payments";
import { OnboardingSteps } from "@/components/onboarding-steps";
import { journeyProgress } from "@/lib/onboarding-progress";
import { PaymentLinkButton } from "@/components/payment-link-button";
import { PaymentsCard } from "@/components/payments-card";
import { usePageFocus } from "@/hooks/use-page-focus";

const when = (iso: string) => longDateTime(iso);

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
  if (!detail) return <div className="admin-grid"><Alert tone="error" title="Player not loaded">{error || "Try again in a moment."}</Alert></div>;
  const name = detail.groups[0]?.rows.slice(0, 2).map(row => row.value).filter(Boolean).join(" ") || "Player";
  return (
    <div className="admin-grid">
      <h1 className="sr-only">{name}</h1>
      <OnboardingSteps progress={journeyProgress({ status: detail.status, link: detail.paymentLink.latest?.state ?? null, cv: detail.cvStatus, ...(detail.cvRevisionBy ? { cvRevisionBy: detail.cvRevisionBy } : {}), video: detail.videoStatus })} />
      <Card>
        <div className="approval-head"><StatusBadge tone={REGISTRATION_TONE[detail.status]} icon={detail.status === "approved" ? "check-circle" : undefined}>{REGISTRATION_LABEL[detail.status]}</StatusBadge></div>
        {detail.decisionReason && <Alert tone={detail.status === "rejected" ? "error" : "warning"} title={detail.status === "rejected" ? "On hold" : "Changes requested"}>{detail.decisionReason}</Alert>}
        {detail.status === "awaiting_payment" && <Alert tone="info" title="Waiting for payment receipt">Send the payment link. It goes to Approvals once the receipt is in.</Alert>}
        {detail.canResubmit && <p><NavLink className={buttonClass()} href={`/onboarding?from=${detail.id}`}>Edit and resubmit</NavLink></p>}
        {detail.paymentLink.latest && <p className="muted">Payment link: {PAYMENT_LINK_STATE_LABEL[detail.paymentLink.latest.state]}{detail.paymentLink.latest.sentAt ? ` · sent ${when(detail.paymentLink.latest.sentAt)}` : ""}{detail.paymentLink.latest.state === "sent" ? ` · expires ${when(detail.paymentLink.latest.expiresAt)}` : ""}{detail.paymentLink.latest.paymentUrl ? " · includes a Pay now link" : ""}</p>}
        {detail.paymentLink.canSend && (
          <div className="approval-actions">
            <PaymentLinkButton id={detail.id} playerName={name} resend={detail.paymentLink.latest !== null} initialUrl={detail.paymentLink.latest?.paymentUrl ?? ""} variant={detail.status === "awaiting_payment" ? "primary" : "secondary"} onSent={() => setReload(value => value + 1)} />
          </div>
        )}
      </Card>
      <Card>
        <h2 className="section-title">Registration summary</h2>
        <ReviewSections variant="flat" sections={detail.groups.map(group => ({ title: group.title, rows: group.rows }))} />
      </Card>
      {detail.plan ? <PlanPaymentsCard id={detail.id} plan={detail.plan} currency={detail.currency} /> : <PaymentsCard id={detail.id} />}
      <p className="muted">Invoice status is not tracked yet.</p>
    </div>
  );
}

/**
 * Issue #718: the Payments card of a new-flow registration (plan 0108). Its money is in the payment plan, not the old ledger the full Payments card reads, so this shows the plan's
 * price, what was paid and what is left, and links to the payment plan, where payments are recorded and checked.
 */
export function PlanPaymentsCard({ id, plan, currency }: { id: string; plan: NonNullable<CloserPlayerDetail["plan"]>; currency: string }) {
  const money = (minor: number) => formatMinor(minor, currency);
  return (
    <Card>
      <CardHeader title="Payments" />
      <FactGrid variant="stats" aria-label="Payment summary" fields={[
        { label: "Total price", value: money(plan.priceMinor), figure: true },
        { label: "Paid", value: money(plan.verifiedMinor), figure: true },
        { label: "Remaining", value: money(plan.remainingMinor), figure: true },
      ]} />
      <p className="muted">Payments are recorded and checked on the <NavLink className="link" href={`/approvals/${encodeURIComponent(id)}`}>payment plan</NavLink>.</p>
    </Card>
  );
}
