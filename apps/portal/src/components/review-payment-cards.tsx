"use client";
import { useState } from "react";
import type { FormEvent } from "react";
import { Alert, Button, Dropdown, FactGrid, FormField, Input, LockedRates, Modal, ModalFooter, PaymentRow, ReviewBlock, buttonClass, useBusyAction } from "@fxp/design-system";
import type { PaymentFact, RecordField } from "@fxp/design-system";
import { longDate, longDay } from "@/lib/dates";
import { ADDRESS_LIMITS, EMPTY_BILLING, billingLine } from "@/lib/billing";
import type { BillingDetails } from "@/lib/billing";
import { STAFF_NO_INVOICE_OFF, STAFF_NO_INVOICE_ON } from "@/lib/invoice";
import { BILLING_COUNTRY_OPTIONS, countryName } from "@/lib/payment-plan";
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

/** Issue #686: what the Billing details row says before the payer sends the invoice details. */
export const BILLING_NONE = "None given. The payer types the address on the invoice details screen.";

/**
 * Issue #656: the invoice details, the VAT state and each invoice. Issue #690: with the Acceptance Letter as first made and sent (issue #225), one card; "Open PDF" is its action.
 * Issue #686 (O4): until the payer sends the invoice details, the closer's Billing details show here, and the closer who onboarded the player (or an admin) changes them with
 * "Edit billing details" (`onSaveBilling` answers the error, or null when saved).
 */
export function InvoicesLetterCard({ api, invoicing, onSaveBilling }: { api: ReviewApi; invoicing: boolean; onSaveBilling?: (billing: BillingDetails) => Promise<BillingSaveError | null> }) {
  const { review, busy, run, working, act, notice } = api, { vat, invoiceDetails } = review, waiting = vat.state === "potential" && !vat.decision;
  const [editingBilling, setEditingBilling] = useState(false);
  const fields: RecordField[] = [
    { label: "Invoice details", value: invoiceDetails ? `${invoiceDetails.legalName}, ${invoiceDetails.street}, ${invoiceDetails.postcode} ${invoiceDetails.city}, ${invoiceDetails.countryName}` : "Not sent yet. The player sees the invoice details screen after the payment.", hint: invoiceDetails?.email },
    ...(invoiceDetails ? [] : [{ label: "Billing details from the call", value: review.billing ? billingLine(review.billing, countryName) : BILLING_NONE, hint: review.canEditBilling ? "The payer confirms or changes them on the invoice details screen." : undefined }]),
    { label: "VAT & billing status", value: `${invoicing ? "Invoicing on" : "Invoicing off"} · ${vatLine(vat)}`, hint: waiting ? "A Potential VAT offer. Its invoices wait for the VAT reviewer's tick in Approvals, VAT tab." : undefined },
  ];
  const facts = (invoice: PlanReview["invoices"][number]): PaymentFact[] => [
    { label: "Amount", value: invoice.amount, figure: true },
    { label: "Invoice", value: invoice.invoiceNumber ?? "No invoice number yet" },
    ...(invoice.vat === null ? [] : [{ label: "VAT", value: invoice.vat ? "With VAT" : "No VAT" }]),
    ...(invoice.issuedAt ? [{ label: "Issued", value: when(invoice.issuedAt) }] : []),
    ...(invoice.emailedAt ? [{ label: "Emailed", value: when(invoice.emailedAt) }] : []),
  ];
  const letter = review.letterStored ? `/api/approvals/${encodeURIComponent(review.id)}/letter` : null, editBilling = review.canEditBilling && onSaveBilling;
  return (
    <ReviewBlock title="Invoices & Letter" status={{ label: vatLine(vat), tone: waiting ? "warning" : "neutral" }} notice={notice("invoice")}
      actions={letter || editBilling ? <>
        {editBilling && <Button variant="secondary" size="small" type="button" icon="edit" disabled={busy} onClick={() => setEditingBilling(true)}>Edit billing details</Button>}
        {letter && <a className={buttonClass({ variant: "secondary", size: "small" })} href={letter} target="_blank" rel="noopener"><span>Open PDF</span></a>}
      </> : undefined}>
      <div className="fxp-stack">
        <FactGrid fields={fields} columns={2} aria-label="Invoice details and VAT" />
        {review.invoices.length === 0 && <p className="muted">{invoicing ? STAFF_NO_INVOICE_ON : STAFF_NO_INVOICE_OFF}</p>}
        {review.invoices.map(invoice => (
          <PaymentRow key={invoice.paymentId} title={invoice.seq === 1 ? "First payment" : "Second payment"} meta={invoice.error ? `Last error: ${invoice.error}` : undefined} method={invoice.statusLabel} facts={facts(invoice)}
            actions={review.reviewer && (invoice.pdf || invoice.canRetry) ? <>
              {invoice.pdf && <Button variant="secondary" size="small" type="button" onClick={() => window.open(`/api/approvals/${encodeURIComponent(review.id)}/invoices/${encodeURIComponent(invoice.paymentId)}`, "_blank", "noopener")}>Open invoice PDF</Button>}
              {invoice.canRetry && <Button variant="secondary" size="small" type="button" busy={working(`invoice:${invoice.paymentId}`)} disabled={busy} onClick={() => void run(`invoice:${invoice.paymentId}`, () => act({ action: "retry_invoice", paymentId: invoice.paymentId }, "Invoice retried.", "invoice"))}>Retry invoice</Button>}
            </> : undefined} />
        ))}
        {letter && <p className="muted">Acceptance Letter{review.letterRef ? <> <span className="fxp-figure">{review.letterRef}</span></> : ""}, as first made and sent.</p>}
      </div>
      {editingBilling && editBilling && <BillingModal start={review.billing ?? EMPTY_BILLING} onSave={onSaveBilling} onClose={() => setEditingBilling(false)} />}
    </ReviewBlock>
  );
}

/** Issue #686: a refused save: the message for the alert, and the message of each field the server named. */
export type BillingSaveError = { error: string; fields?: Partial<Record<keyof BillingDetails, string>> };

/** Issue #686 (O4): the Edit billing details window. A failure shows under its buttons, and on each field it names; a save closes it (the card says "Saved"). */
function BillingModal({ start, onSave, onClose }: { start: BillingDetails; onSave: (billing: BillingDetails) => Promise<BillingSaveError | null>; onClose: () => void }) {
  const [values, setValues] = useState(start), [failed, setFailed] = useState<BillingSaveError | null>(null), action = useBusyAction();
  const set = (key: keyof BillingDetails) => (value: string) => setValues(current => ({ ...current, [key]: value }));
  const fieldError = (key: keyof BillingDetails) => failed?.fields?.[key];
  function submit(event: FormEvent) {
    event.preventDefault();
    void action.run(async () => {
      setFailed(null);
      const refused = await onSave(values);
      if (refused) setFailed(refused); else onClose();
    });
  }
  const text = (key: "street" | "city" | "postcode", label: string) => (
    <FormField label={label} error={fieldError(key)}>
      <Input name={`billing-${key}`} value={values[key]} maxLength={ADDRESS_LIMITS[key]} autoComplete="off" aria-invalid={fieldError(key) ? true : undefined} onChange={event => set(key)(event.target.value)} />
    </FormField>
  );
  return (
    <Modal open onClose={() => { if (!action.busy) onClose(); }} title="Edit billing details" size="md" fullOnNarrow
      description="The payer's address, if they gave it. Every field is optional. The payer confirms or changes it on the invoice details screen.">
      <form className="fxp-stack" noValidate aria-label="Edit billing details" onSubmit={submit}>
        {text("street", "Street address")}
        <div className="wizard-grid">
          {text("city", "City")}
          {text("postcode", "Postcode")}
        </div>
        <FormField label="Country" error={fieldError("country")}>
          <Dropdown name="billing-country" options={BILLING_COUNTRY_OPTIONS} value={values.country} aria-invalid={fieldError("country") ? true : undefined} onChange={set("country")} />
        </FormField>
        <ModalFooter>
          <Button type="button" variant="secondary" disabled={action.busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" busy={action.busy}>{action.busy ? "Saving…" : "Save billing details"}</Button>
        </ModalFooter>
        {failed && <Alert tone="error" title="Not saved">{failed.error}</Alert>}
      </form>
    </Modal>
  );
}

/** Issue #307: the Welcome Pack sends, the warning when one went without it, and Resend (admins, after Funds received). Issue #690: one card with the latest send as its status. */
export function WelcomePackCard({ api, onResend }: { api: ReviewApi; onResend: (recipient: "player" | "parent") => Promise<unknown> }) {
  const { review, busy, run, working, notice } = api, pack = review.welcomePack, last = pack.sends.at(-1);
  if (!pack.sends.length && !pack.canResend) return null;
  const status = pack.missing ? { label: "Not attached", tone: "warning" as const } : last ? last.status === "attached" ? { label: `Attached${last.versionLabel ? ` · version ${last.versionLabel}` : ""}`, tone: "success" as const } : { label: "Not attached", tone: "warning" as const } : { label: "Not sent yet" };
  return (
    <ReviewBlock title="Welcome Pack" status={status} notice={notice("welcomePack")}
      actions={pack.canResend ? <>
        <Button variant="secondary" size="small" type="button" busy={working("pack:player")} disabled={busy} onClick={() => void run("pack:player", () => onResend("player"))}>Resend Welcome Pack to the player</Button>
        {pack.parent && <Button variant="secondary" size="small" type="button" busy={working("pack:parent")} disabled={busy} onClick={() => void run("pack:parent", () => onResend("parent"))}>Resend Welcome Pack to the parent</Button>}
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
