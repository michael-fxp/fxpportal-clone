"use client";
import { useState } from "react";
import { Alert, Button, ButtonGroup, ButtonGroupItem, Card, DatePicker, DetailHeader, Dropdown, FormField, Input, ReceiptSlip, StatusBadge, TextareaField, buttonClass } from "@fxp/design-system";
import type { StatusTone } from "@fxp/design-system";
import { PAYMENT_METHODS, countryName } from "@/lib/payment-plan";
import type { PlanReview } from "@/server/payment-flow";

const TONE: Record<string, StatusTone> = { awaiting_payment: "neutral", proof_uploaded: "warning", card_requested: "info", card_link_sent: "info", funds_received: "success", rejected: "neutral" };
const when = (iso: string | null) => iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "Not yet";

/**
 * A new-flow registration at /approvals/[id] (plan 0108): the setup, the split approval, the proofs (Proof checked, Reject proof), Record payment and Funds received, the evidence log
 * and its export. Actions show only for a funds reviewer (Head of Ops, Lore); the server checks the permission on every request. Each action answers the updated review.
 */
export function PaymentPlanReview({ initial }: { initial: PlanReview }) {
  const [review, setReview] = useState(initial), [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null), [busy, setBusy] = useState(false);
  const [invoiceUrl, setInvoiceUrl] = useState(""), [cardReason, setCardReason] = useState("");
  const [expiry, setExpiry] = useState(""), [second, setSecond] = useState({ amount: "", receivedOn: "" });
  const [reason, setReason] = useState(""), [method, setMethod] = useState(initial.status === "card_link_sent" ? "card" : "bank_transfer"), [amount, setAmount] = useState(""), [receivedOn, setReceivedOn] = useState(""), [order, setOrder] = useState("");
  const { reviewer } = review;
  async function act(body: Record<string, unknown>, done: string) {
    setBusy(true); setMessage(null);
    try {
      const response = await fetch(`/api/approvals/${encodeURIComponent(review.id)}/plan`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({})) as { review?: PlanReview; error?: string };
      if (response.ok && data.review) { setReview(data.review); setMessage({ tone: "info", text: done }); setReason(""); setCardReason(""); if (data.review.status === "card_link_sent") setMethod("card"); }
      else setMessage({ tone: "error", text: data.error || "The change could not be saved. Try again." });
    } catch { setMessage({ tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(false); }
  }
  const rejectable = review.payments.some(payment => payment.uploadedAt && !payment.rejectedAt && !payment.recordedAt);
  // Review round 2, item 2: a recorded part can be voided (a mistyped amount): the first payment only before Funds received, the second at Funds received.
  const voidable = (payment: PlanReview["payments"][number]) => !!payment.recordedAt && !payment.rejectedAt
    && (payment.seq === 1 ? ["proof_uploaded", "card_link_sent"].includes(review.status) : review.status === "funds_received");
  const anyVoidable = review.payments.some(voidable);
  async function newExpiry() {
    setBusy(true); setMessage(null);
    try {
      const response = await fetch(`/api/approvals/${encodeURIComponent(review.id)}/expiry`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ offerExpiresOn: expiry }) });
      const data = await response.json().catch(() => ({})) as { offerExpiresOn?: string; error?: string };
      if (response.ok && data.offerExpiresOn) { setReview({ ...review, offerExpiresOn: data.offerExpiresOn }); setExpiry(""); setMessage({ tone: "info", text: "New expiry date saved. The player's payment screen is open until then." }); }
      else setMessage({ tone: "error", text: data.error || "The new date could not be saved. Try again." });
    } catch { setMessage({ tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(false); }
  }
  const setup = [
    { label: "Package", value: review.package }, { label: "Window(s)", value: review.windows }, { label: "Payment option", value: review.paymentOption === "split" ? "Split" : "Pay in full" },
    { label: "Bank transfer price", value: review.price, figure: true }, { label: "Standard price", value: review.standardPrice, figure: true }, { label: "Saving", value: review.saving, figure: true },
    ...(review.split ? [{ label: "First amount", value: review.split.first, figure: true }, { label: "Second amount", value: review.split.dueText }] : []),
    { label: "Offer expiry", value: review.offerExpiresOn }, { label: "Country", value: countryName(review.country) }, { label: "Settlement currency", value: review.settlementCurrency },
    { label: "Rate fixed", value: review.fxCurrency ? `${review.fxRate} ${review.fxCurrency} per EUR` : "EUR" }, { label: "Reference", value: review.reference, figure: true },
    { label: "Payer", value: `${review.payer.name} · ${review.payer.email} · ${review.payer.whatsapp}` },
    { label: "Letter and account", value: when(review.activatedAt) }, { label: "Terms accepted", value: review.termsAcceptedAt ? `${when(review.termsAcceptedAt)} (${review.termsVersion})` : "Not yet" },
  ];
  return (
    <div className="admin-grid">
      <DetailHeader title={review.playerName || review.playerEmail} meta={[review.playerEmail]} badges={<StatusBadge tone={TONE[review.status] ?? "neutral"}>{review.statusLabel}</StatusBadge>} />
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {!reviewer && <Alert tone="info">Only the Head of Ops or Lore (funds reviewers) can check proofs, record payments and tick Funds received.</Alert>}
      {review.activationFailedAt && (
        <Alert tone="warning" title="Setup not sent">
          The account, letter or set-password email could not be sent after several tries ({when(review.activationFailedAt)}). Check the email address and the mail service, then use Retry setup emails on the registration.
          {reviewer && <><br /><Button variant="secondary" disabled={busy} onClick={() => void act({ action: "retry_activation" }, "Setup emails retried. Steps already sent are not repeated; the scheduled job keeps trying the rest.")}>Retry setup emails</Button></>}
        </Alert>
      )}
      {review.welcomeFailedAt && (
        <Alert tone="warning" title="Welcome not sent">
          The You&apos;re in email, the Welcome Pack or the WhatsApp request could not be sent after several tries ({when(review.welcomeFailedAt)}). Check the email address, the mail service and the Welcome Pack service, then use Retry welcome on the registration.
          {reviewer && <><br /><Button variant="secondary" disabled={busy} onClick={() => void act({ action: "retry_welcome" }, "Welcome retried. Steps already sent are not repeated; the scheduled job keeps trying the rest.")}>Retry welcome</Button></>}
        </Alert>
      )}
      <Card><ReceiptSlip title="Payment plan" details={setup} total={{ label: "Amount due now", value: review.amountDue, note: review.amountStillDue ? `${review.amountStillDue} still due` : undefined }} /></Card>
      {review.canSetExpiry && (
        <Card>
          <h2>Offer expiry</h2>
          <p className="muted">The offer is open until the end of {review.offerExpiresOn}. After that the payment screen shows Offer expired. Set a new date to open it again.</p>
          <form className="fxp-stack" aria-label="New expiry date" onSubmit={event => { event.preventDefault(); void newExpiry(); }}>
            <FormField label="New expiry date"><DatePicker name="offerExpiresOn" value={expiry} onChange={setExpiry} /></FormField>
            <Button type="submit" variant="secondary" disabled={busy || !expiry}>Set new expiry date</Button>
          </form>
        </Card>
      )}
      {review.second && (
        <Card>
          <h2>Second payment</h2>
          <p>{review.second.amount} due {review.second.dueOn ?? "28 days after the first funds"}{review.second.recorded ? " · recorded" : ""}</p>
          {review.second.stillDue && <Alert tone="warning" title="Short transfer">{review.second.stillDue} of the second payment is still due. Reminders and flags go on until it is recorded in full.</Alert>}
          {review.second.overdueAt && <Alert tone={review.second.overdueClearedAt ? "info" : "warning"} title={review.second.overdueClearedAt ? "Overdue flag cleared" : "Payment overdue"}>
            Flagged {when(review.second.overdueAt)}{review.second.overdueClearedAt ? `, cleared ${when(review.second.overdueClearedAt)}` : ". It clears when you record the second payment."}
          </Alert>}
          {reviewer && !review.second.recorded && (
            <form className="fxp-stack" aria-label="Record second payment" onSubmit={event => { event.preventDefault(); void act({ action: "record_payment", seq: 2, method: "bank_transfer", amount: second.amount, receivedOn: second.receivedOn }, "Second payment recorded."); }}>
              <p className="muted">Bank transfer only. Check the bank for the reference {review.reference} first. The status stays Funds received.</p>
              <div className="wizard-grid">
                <FormField label="Amount received (EUR)"><Input name="secondAmount" inputMode="decimal" value={second.amount} onChange={event => setSecond({ ...second, amount: event.target.value })} /></FormField>
                <FormField label="Date received"><DatePicker name="secondReceivedOn" value={second.receivedOn} onChange={value => setSecond({ ...second, receivedOn: value })} /></FormField>
              </div>
              <Button type="submit" variant="secondary" disabled={busy}>Record second payment</Button>
            </form>
          )}
        </Card>
      )}
      {review.split?.custom && (
        <Card>
          <h2>Split approval</h2>
          {review.split.approvedAt ? <p>Approved {when(review.split.approvedAt)}.</p> : review.split.declinedAt ? <p>Declined {when(review.split.declinedAt)}: {review.split.declineReason}</p> : (
            <>
              <p className="muted">The amounts or the due date are not the default. The letter, the account and the set-password link go out only after approval.</p>
              {reviewer && <>
                <FormField label="Reason (for a decline)"><TextareaField bare rows={2} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></FormField>
                <ButtonGroup label="Split approval">
                  <ButtonGroupItem disabled={busy} onClick={() => void act({ action: "approve_split" }, "Split approved. The letter and the set-password link are on their way.")}>Approve split</ButtonGroupItem>
                  <ButtonGroupItem disabled={busy || !reason.trim()} onClick={() => void act({ action: "decline_split", reason }, "Split declined. The registration is on hold.")}>Decline</ButtonGroupItem>
                </ButtonGroup>
              </>}
            </>
          )}
        </Card>
      )}
      {review.card && (
        <Card>
          <h2>Card request</h2>
          <p>{review.card.reasonLabel}{review.card.otherText ? `: ${review.card.otherText}` : ""} · requested {when(review.card.requestedAt)}</p>
          <p className="muted">Ticked: Program Terms and card price {review.card.tickTerms ? "yes" : "no"} · cardholder {review.card.tickCardholder ? "yes" : "no"}{review.paidInFullCard ? " · switched to pay in full at the standard price" : ""}</p>
          {review.card.firstActionAt && <p className="muted">First action {when(review.card.firstActionAt)}{review.card.action ? ` · last: ${review.card.action.replaceAll("_", " ")}` : ""}</p>}
          {review.card.declineReason && <p>Declined: {review.card.declineReason}</p>}
          {review.card.invoiceUrl && <p>Shopify invoice sent {when(review.card.invoiceSentAt)}: <a href={review.card.invoiceUrl} target="_blank" rel="noopener noreferrer">open the invoice</a>{review.card.invoiceCancelledAt ? ` · cancelled ${when(review.card.invoiceCancelledAt)}` : ""}</p>}
          {!review.card.open && <p className="muted">Closed {when(review.card.closedAt)}.</p>}
          {reviewer && review.card.open && review.status === "card_requested" && (
            <div className="fxp-stack">
              <p className="muted">Target: act within 12 hours. To approve, create the Shopify draft order by hand at the standard price of {review.standardPrice} (&quot;FXP {review.package} Program, standard price, paid in full&quot;) and paste its invoice link.</p>
              <FormField label="Shopify invoice link"><Input name="invoiceUrl" type="url" value={invoiceUrl} onChange={event => setInvoiceUrl(event.target.value)} placeholder="https://" /></FormField>
              <FormField label="Reason (for a decline)" help="The player reads this."><TextareaField bare rows={2} maxLength={1000} value={cardReason} onChange={event => setCardReason(event.target.value)} /></FormField>
              <ButtonGroup label="Card request actions">
                <ButtonGroupItem disabled={busy || !invoiceUrl.trim()} onClick={() => void act({ action: "approve_card", invoiceUrl }, "Approved. The player sees the card payment link.")}>Approve</ButtonGroupItem>
                <ButtonGroupItem disabled={busy || !cardReason.trim()} onClick={() => void act({ action: "decline_card", reason: cardReason }, "Declined. The player was told why and pays by bank transfer.")}>Decline</ButtonGroupItem>
                <ButtonGroupItem disabled={busy} onClick={() => void act({ action: "contact_first" }, "Marked as contacted. The request stays open.")}>Contact first</ButtonGroupItem>
                <ButtonGroupItem disabled={busy} onClick={() => void act({ action: "return_to_bank" }, "Returned to bank transfer.")}>Return to bank transfer</ButtonGroupItem>
              </ButtonGroup>
            </div>
          )}
          {reviewer && review.card.open && review.status === "card_link_sent" && (
            <ButtonGroup label="Card link actions">
              {!review.card.invoiceCancelledAt && <ButtonGroupItem disabled={busy} onClick={() => { if (window.confirm("Record that you cancelled the unpaid Shopify invoice?")) void act({ action: "invoice_cancelled" }, "Invoice cancelled recorded."); }}>Invoice cancelled</ButtonGroupItem>}
              <ButtonGroupItem disabled={busy || !review.card.invoiceCancelledAt} onClick={() => void act({ action: "return_to_bank" }, "Returned to bank transfer. The link was removed.")}>Return to bank transfer</ButtonGroupItem>
            </ButtonGroup>
          )}
        </Card>
      )}
      <Card>
        <h2>Proofs and payments</h2>
        {review.payments.length === 0 && <p className="muted">No proof of payment yet.</p>}
        {review.payments.map(payment => (
          <div key={payment.id} className="fxp-stack">
            <p><strong>{payment.seq === 1 ? "First payment" : "Second payment"}</strong>{payment.uploadedAt ? ` · proof uploaded ${when(payment.uploadedAt)}` : ""}{payment.voidedAt ? ` · voided: ${payment.voidReason}` : payment.rejectedAt ? ` · rejected: ${payment.rejectReason}` : ""}{payment.checkedAt && !payment.rejectedAt ? ` · checked ${when(payment.checkedAt)}` : ""}</p>
            {payment.recordedAt && <p className="muted">{payment.methodLabel} · {payment.amount} received {payment.receivedOn}{payment.shopifyOrder ? ` · Shopify order ${payment.shopifyOrder}` : ""}</p>}
            {reviewer && voidable(payment) && (
              <ButtonGroup label="Recorded part actions">
                <ButtonGroupItem disabled={busy || !reason.trim()} onClick={() => { if (window.confirm(`Void the recorded ${payment.amount ?? "amount"}? It stops counting; record the right amount after.`)) void act({ action: "void_payment", paymentId: payment.id, reason }, "Recorded part voided. Record the right amount."); }}>Void recorded part</ButtonGroupItem>
              </ButtonGroup>
            )}
            {reviewer && payment.uploadedAt && !payment.rejectedAt && (
              <ButtonGroup label="Proof actions">
                <ButtonGroupItem onClick={() => window.open(`/api/approvals/${encodeURIComponent(review.id)}/plan/proof/${encodeURIComponent(payment.id)}`, "_blank", "noopener")}>Open proof</ButtonGroupItem>
                {!payment.checkedAt && <ButtonGroupItem disabled={busy} onClick={() => void act({ action: "proof_checked", paymentId: payment.id }, "Proof checked.")}>Proof checked</ButtonGroupItem>}
                {!payment.recordedAt && <ButtonGroupItem disabled={busy || !reason.trim()} onClick={() => void act({ action: "reject_proof", paymentId: payment.id, reason }, "Proof rejected. The player was told why.")}>Reject proof</ButtonGroupItem>}
              </ButtonGroup>
            )}
          </div>
        ))}
        {reviewer && (rejectable || anyVoidable) && <FormField label="Reason (to reject a proof or void a recorded part)" help="The player reads a proof rejection. A void reason stays in the evidence log."><TextareaField bare rows={2} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></FormField>}
        {reviewer && ["proof_uploaded", "card_link_sent"].includes(review.status) && (
          <form className="fxp-stack" aria-label="Record payment" onSubmit={event => { event.preventDefault(); void act({ action: "record_payment", seq: 1, method, amount, receivedOn, ...(method === "card" ? { shopifyOrder: order } : {}) }, "Payment recorded."); }}>
            <h3>Record payment</h3>
            <p className="muted">Check the bank (or Shopify) for the reference {review.reference} first. Enter the amount that arrived.</p>
            <div className="wizard-grid">
              <FormField label="Method"><Dropdown name="method" options={PAYMENT_METHODS} value={method} onChange={setMethod} /></FormField>
              <FormField label="Amount received (EUR)"><Input name="amount" inputMode="decimal" value={amount} onChange={event => setAmount(event.target.value)} placeholder="2500" /></FormField>
              <FormField label="Date received"><DatePicker name="receivedOn" value={receivedOn} onChange={setReceivedOn} /></FormField>
              {method === "card" && <FormField label="Shopify order number"><Input name="shopifyOrder" value={order} onChange={event => setOrder(event.target.value)} /></FormField>}
            </div>
            <Button type="submit" variant="secondary" disabled={busy}>Record payment</Button>
          </form>
        )}
        {reviewer && ["proof_uploaded", "card_link_sent"].includes(review.status) && (
          <div className="fxp-stack">
            {review.amountStillDue && <Alert tone="warning" title="Short transfer">{review.amountStillDue} is still due. Funds received stays blocked until the full amount is recorded.</Alert>}
            <Button disabled={busy || !review.canFundsReceived} onClick={() => { if (window.confirm("Tick Funds received? The player gets \"You're in\" and the Welcome Pack.")) void act({ action: "funds_received" }, "Funds received. The player is in."); }}>Funds received</Button>
          </div>
        )}
      </Card>
      <Card>
        <h2>Evidence log</h2>
        {reviewer && <p><a className={buttonClass({ variant: "secondary", size: "small" })} href={`/api/approvals/${encodeURIComponent(review.id)}/evidence?format=csv`}>Export CSV</a> <a className={buttonClass({ variant: "clear", size: "small" })} href={`/api/approvals/${encodeURIComponent(review.id)}/evidence?format=json`}>Export JSON</a></p>}
        <ol className="audit-list">{review.events.map((event, index) => <li key={index}><strong>{event.kind.replaceAll("_", " ")}</strong><br /><span className="muted">{when(event.at)}</span></li>)}</ol>
      </Card>
    </div>
  );
}
