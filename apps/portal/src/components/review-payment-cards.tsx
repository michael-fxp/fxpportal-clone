"use client";
import { Alert, Button, FactGrid, LockedRates, PaymentRow, ReviewBlock, buttonClass } from "@fxp/design-system";
import type { PaymentFact, RecordField } from "@fxp/design-system";
import { longDate, longDay } from "@/lib/dates";
import { STAFF_NO_INVOICE_OFF, STAFF_NO_INVOICE_ON } from "@/lib/invoice";
import { countryName } from "@/lib/payment-plan";
import { rateLabel, when } from "@/lib/review-format";
import type { PlanReview } from "@/server/payment-flow";
import type { ReviewApi } from "./review-api";

/**
 * Issue #690: the quiet cards of the Payment group, each one `ReviewBlock` of label-over-value facts after the Stitch mockup: the plan terms with the locked rates, the invoices with the
 * Acceptance Letter, and the Welcome Pack sends. They show what happened; the only buttons are Retry invoice, Open PDF and Resend.
 */

/** Issue #656: the plan's terms. Issue #690: always open, the locked rates as one strip under the facts, "Terms accepted <day>" as the status. */
export function PlanTermsCard({ review }: { review: PlanReview }) {
  const { split } = review;
  const fields: RecordField[] = [
    { label: "Payment option", value: split?.schedule.length ? "Custom" : review.paymentOption === "split" ? (review.paidInFull ? "Split, player paid in full" : "Split") : "Full" },
    // Issue #174: the agreed price is the price (no standard price or saving); the Price Book list it came from, and whether the closer overrode it.
    ...(review.price !== review.amountDue ? [{ label: "Price", value: review.price, figure: true }] : []),
    ...(review.standardPrice !== review.price ? [{ label: "Full price", value: review.standardPrice, figure: true }] : []),
    ...(review.priceList ? [{ label: "Price list", value: `${review.priceList}${review.priceOverride ? " · custom amount, needs approval" : ""}` }] : []),
    ...(split?.schedule.length ? split.schedule.map(item => ({ label: `Instalment ${item.seq}`, value: `${item.amount} by ${longDate(item.dueOn)}`, figure: true }))
      : split ? [{ label: "First amount", value: split.first, figure: true }, { label: "Second amount", value: `${split.dueText}${review.duePickedBy ? ` (date picked by ${review.duePickedBy})` : ""}` }] : []),
    // Issue #185: the player's one reopen request and the reopen it led to.
    ...(review.reopenRequestedAt ? [{ label: "Reopen", value: `Reopen requested at ${when(review.reopenRequestedAt)}${review.reopenedAt ? `. Reopened at ${when(review.reopenedAt)} (player request)` : ""}` }] : []),
    { label: "Country", value: countryName(review.country) },
    { label: "Settlement currency", value: review.settlementCurrency },
    ...(review.payer.separate ? [{ label: "Payer", value: `${review.payer.name} · ${review.payer.email}` }] : []),
    // Issue #186: the date the plan became fully paid (stored as `club_outreach_started_at`). Issue #391 (R2): outreach starts once the CV and video are approved, so the row says "Fully paid".
    ...(review.clubOutreachStartedAt ? [{ label: "Fully paid", value: when(review.clubOutreachStartedAt) }] : []),
    { label: "Letter and account", value: when(review.activatedAt) },
    { label: "Terms accepted", value: review.termsAcceptedAt ? `${when(review.termsAcceptedAt)} (${review.termsVersion})${review.termsAcceptedBy ? ` by ${review.termsAcceptedBy}` : ""}` : "Not yet" },
  ];
  const rates = review.lockedRates.map(rate => ({ currency: rate.currency, value: rateLabel(rate.rate), fixed: rate.fixed }));
  const meta = review.ratesLockedAt ? `${when(review.ratesLockedAt)}${review.ratesSource === "airwallex" ? " · Airwallex" : ""}` : undefined;
  return (
    <ReviewBlock title="Plan Terms & Locked Rates" status={review.termsAcceptedAt ? { label: `Terms accepted ${longDay(review.termsAcceptedAt)}`, tone: "success" } : { label: "Terms not accepted yet" }}>
      <div className="fxp-stack">
        <FactGrid fields={fields} aria-label="Plan terms" />
        <LockedRates rates={rates} meta={meta} />
      </div>
    </ReviewBlock>
  );
}

const vatLine = (vat: PlanReview["vat"]) => `${vat.stateLabel}${vat.state === "potential" ? ` · ${vat.decisionLabel}${vat.decidedAt ? ` (${when(vat.decidedAt)})` : ""}` : ""}`;

/** Issue #656: the invoice details, the VAT state and each invoice. Issue #690: with the Acceptance Letter as first made and sent (issue #225), one card; "Open PDF" is its action. */
export function InvoicesLetterCard({ api, invoicing }: { api: ReviewApi; invoicing: boolean }) {
  const { review, busy, act, notice } = api, { vat, invoiceDetails } = review, waiting = vat.state === "potential" && !vat.decision;
  const fields: RecordField[] = [
    { label: "Invoice details", value: invoiceDetails ? `${invoiceDetails.legalName}, ${invoiceDetails.street}, ${invoiceDetails.postcode} ${invoiceDetails.city}, ${invoiceDetails.countryName}` : "Not sent yet. The player sees the invoice details screen after the payment.", hint: invoiceDetails?.email },
    { label: "VAT & billing status", value: `${invoicing ? "Invoicing on" : "Invoicing off"} · ${vatLine(vat)}`, hint: waiting ? "A Potential VAT offer. Its invoices wait for the VAT reviewer's tick in Approvals, VAT tab." : undefined },
  ];
  const facts = (invoice: PlanReview["invoices"][number]): PaymentFact[] => [
    { label: "Amount", value: invoice.amount, figure: true },
    { label: "Invoice", value: invoice.invoiceNumber ?? "No invoice number yet" },
    ...(invoice.vat === null ? [] : [{ label: "VAT", value: invoice.vat ? "With VAT" : "No VAT" }]),
    ...(invoice.issuedAt ? [{ label: "Issued", value: when(invoice.issuedAt) }] : []),
    ...(invoice.emailedAt ? [{ label: "Emailed", value: when(invoice.emailedAt) }] : []),
  ];
  const letter = review.letterStored ? `/api/approvals/${encodeURIComponent(review.id)}/letter` : null;
  return (
    <ReviewBlock title="Invoices & Letter" status={{ label: vatLine(vat), tone: waiting ? "warning" : "neutral" }} notice={notice("invoice")}
      actions={letter ? <a className={buttonClass({ variant: "secondary", size: "small" })} href={letter} target="_blank" rel="noopener"><span>Open PDF</span></a> : undefined}>
      <div className="fxp-stack">
        <FactGrid fields={fields} columns={2} aria-label="Invoice details and VAT" />
        {review.invoices.length === 0 && <p className="muted">{invoicing ? STAFF_NO_INVOICE_ON : STAFF_NO_INVOICE_OFF}</p>}
        {review.invoices.map(invoice => (
          <PaymentRow key={invoice.paymentId} title={invoice.seq === 1 ? "First payment" : "Second payment"} meta={invoice.error ? `Last error: ${invoice.error}` : undefined} method={invoice.statusLabel} facts={facts(invoice)}
            actions={review.reviewer && (invoice.pdf || invoice.canRetry) ? <>
              {invoice.pdf && <Button variant="secondary" size="small" type="button" onClick={() => window.open(`/api/approvals/${encodeURIComponent(review.id)}/invoices/${encodeURIComponent(invoice.paymentId)}`, "_blank", "noopener")}>Open invoice PDF</Button>}
              {invoice.canRetry && <Button variant="secondary" size="small" type="button" disabled={busy} onClick={() => void act({ action: "retry_invoice", paymentId: invoice.paymentId }, "Invoice retried.", "invoice")}>Retry invoice</Button>}
            </> : undefined} />
        ))}
        {letter && <p className="muted">Acceptance Letter{review.letterRef ? <> <span className="fxp-figure">{review.letterRef}</span></> : ""}, as first made and sent.</p>}
      </div>
    </ReviewBlock>
  );
}

/** Issue #307: the Welcome Pack sends, the warning when one went without it, and Resend (admins, after Funds received). Issue #690: one card with the latest send as its status. */
export function WelcomePackCard({ api, onResend }: { api: ReviewApi; onResend: (recipient: "player" | "parent") => void }) {
  const { review, busy, notice } = api, pack = review.welcomePack, last = pack.sends.at(-1);
  if (!pack.sends.length && !pack.canResend) return null;
  const status = pack.missing ? { label: "Not attached", tone: "warning" as const } : last ? last.status === "attached" ? { label: `Attached${last.versionLabel ? ` · version ${last.versionLabel}` : ""}`, tone: "success" as const } : { label: "Not attached", tone: "warning" as const } : { label: "Not sent yet" };
  return (
    <ReviewBlock title="Welcome Pack" status={status} notice={notice("welcomePack")}
      actions={pack.canResend ? <>
        <Button variant="secondary" size="small" type="button" disabled={busy} onClick={() => onResend("player")}>Resend Welcome Pack to the player</Button>
        {pack.parent && <Button variant="secondary" size="small" type="button" disabled={busy} onClick={() => onResend("parent")}>Resend Welcome Pack to the parent</Button>}
      </> : undefined}>
      <div className="fxp-stack">
        {pack.missing && <Alert tone="warning" title="Welcome Pack not attached">{pack.noVersion ? "No Welcome Pack is uploaded, so the welcome email went without it. Upload a version in Settings, then resend it." : "The welcome email went without the Welcome Pack. Resend it below."}</Alert>}
        {!pack.sends.length && !pack.missing && <p className="muted">No Welcome Pack has been sent to this player yet.</p>}
        {pack.sends.map((send, index) => (
          <PaymentRow key={index} title={`${send.recipient === "parent" ? "Parent" : "Player"} · ${send.kind === "resend" ? "resend" : send.kind === "parent_invite" ? "parent invite" : "welcome"}`}
            meta={when(send.sentAt)} method={send.status === "attached" ? `Attached${send.versionLabel ? ` (version ${send.versionLabel})` : ""}` : "Not attached"} />
        ))}
      </div>
    </ReviewBlock>
  );
}
