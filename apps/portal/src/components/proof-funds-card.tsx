"use client";
import { useState } from "react";
import type { ReactNode } from "react";
import { Alert, Button, DatePicker, Dropdown, FormField, Input, MoneyInput, PaymentRow, ReasonModal, ReviewBlock, ReviewColumns, ReviewFormFoot, StatusLine, useConfirm } from "@fxp/design-system";
import type { PaymentFact } from "@fxp/design-system";
import { STATUS_TONE, TARGETS } from "@/lib/approval-review";
import { RECORDED_AND_ACCEPTED, RECORDED_AND_TICKED, currencies, declaredCurrency, fundsPlan, quoteAmount, quoteOf, shortfall } from "@/lib/funds-received";
import { longDate } from "@/lib/dates";
import { PAYMENT_METHODS, RECEIVED_IN, methodLabel } from "@/lib/payment-plan";
import { proofSenderLabel, rejectedNotice, revolutNote, when } from "@/lib/review-format";
import type { PlanReview } from "@/server/payment-flow";
import type { ReviewApi } from "./review-api";

type Payment = PlanReview["payments"][number];
const proofUrl = (id: string, paymentId: string) => `/api/approvals/${encodeURIComponent(id)}/plan/proof/${encodeURIComponent(paymentId)}`;
/** What the Reject / void dialog is open for: a proof not yet recorded is rejected (the player reads the reason), a recorded part is voided (the reason stays in the evidence log). */
type Asking = { kind: "reject" | "void"; payment: Payment };
const ASKING = {
  reject: { title: "Reject this proof?", help: "Visible to the player, and to the parent who sent the proof.", confirmLabel: "Reject proof", description: "The player is told why and can send another proof." },
  void: { title: "Void this recorded part?", help: "Evidence log only. The player does not see it.", confirmLabel: "Void recorded part", description: "It stops counting; record the right amount after." },
} as const;

/** Issue #180: the locked quote of what is due now, as words: "Locked quote for what is due now: €2,500.00". Nothing when the offer has no quote in that currency. */
export function QuoteText({ review, seq, code }: { review: PlanReview; seq: 1 | 2; code: string }) {
  const quote = quoteOf(review, seq, code);
  return quote ? <>Locked quote for what is due now: <strong className="fxp-figure">{quote.text}</strong>{code !== "EUR" ? " (at the rate locked on the offer)" : ""}.</> : null;
}
/** Issue #180: a warning when the amount typed is below the locked quote (staff can still record it). */
export function QuoteWarning({ review, seq, code, typed }: { review: PlanReview; seq: 1 | 2; code: string; typed: string }) {
  const short = shortfall(review, seq, code, typed);
  return short ? <Alert tone="warning" title="Below the locked quote">This is {short} short of the quote in {code}. You can still record it; the rest stays due.</Alert> : null;
}
/**
 * Issues #690 to #694: the card of the payment that waits for the team, as the Stitch mockup draws it. Left, the proofs and payments as rows (Open proof, Reject / void); right, the form that
 * records the payment, with one Funds Received button. One press records the payment and, when the total covers what is due, ticks Funds Received (`fundsPlan` says which and asks first);
 * if the record went in and the tick failed, the form gives way to a button that only ticks. Funds Received stamps the proof as checked (the server). Read only once the funds are in.
 */
export function ProofFundsCard({ api, today }: { api: ReviewApi; today: string }) {
  const { review, busy, run, working, act, notice, say, land } = api, askConfirm = useConfirm();
  const recordable = review.reviewer && ["proof_uploaded", "card_link_sent"].includes(review.status);
  // What staff changed; until they change a field it follows the review: the quote of what is due (issue #692) in the currency of the proof, and today.
  const [methodChoice, setMethod] = useState<string | null>(null), [receivedIn, setReceivedIn] = useState("airwallex"), [currencyChoice, setCurrency] = useState(() => declaredCurrency(review));
  const [typed, setTyped] = useState<string | null>(null), [dateChoice, setDate] = useState<string | null>(null), [order, setOrder] = useState("");
  const [asking, setAsking] = useState<Asking | null>(null);
  const method = methodChoice ?? (review.status === "card_link_sent" ? "card" : "bank_transfer"), currency = method === "card" ? "EUR" : currencyChoice;
  const amount = typed ?? quoteAmount(review, currency), receivedOn = dateChoice ?? today;
  // The money field also reports its value when it loses focus (it tidies "2500" to "2500.00"), so a value equal to the quote is not "typed": a currency change still refills it.
  const setTypedAmount = (value: string) => setTyped(value === quoteAmount(review, currency) ? null : value);
  const plan = fundsPlan(review, { method, receivedIn, amount, currency });
  const voidable = (payment: Payment) => !!payment.recordedAt && !payment.rejectedAt
    && (payment.seq === 1 ? ["proof_uploaded", "card_link_sent"].includes(review.status) : review.status === "funds_received");
  const rejectable = (payment: Payment) => !!payment.uploadedAt && !payment.rejectedAt && !payment.recordedAt;

  async function submit() {
    const body = { action: "record_payment", seq: 1, method, amount, currency, receivedOn, ...(method === "card" ? { shopifyOrder: order } : { receivedIn }) };
    // A form that is not filled in goes to the server as it is: it names what is missing, in the form's own words.
    if (plan.mode === "record" && !(Number(amount) > 0 && receivedOn)) { await run("funds", () => act(body, plan.done, "funds")); return; }
    if (!(await askConfirm(plan.confirm))) return;
    // Issue #898: one run for both requests, so the button stays off between the record and the tick.
    await run("funds", () => record(body));
  }

  async function record(body: Record<string, unknown>) {
    if (plan.mode === "tick") { if (await act({ action: "funds_received" }, plan.done, "funds")) land(TARGETS.proofs.anchor); return; }
    const recorded = await act(body, plan.done, "funds", { quiet: true });
    if (!recorded) return;
    setTyped(null);
    // The question said "Record only": a total the server finds covering waits for its own press, never ticked (and You're in sent) unasked.
    if (recorded.review.canFundsReceived && plan.ends !== "funds") { say({ tone: "success", text: "Payment recorded. It now covers what is due: press Funds Received to finish.", at: "funds" }); return; }
    if (recorded.review.canFundsReceived) {
      // The server's answer decides whether the total is within the tolerance, so the notice follows it, not the guess the question was asked with.
      const said = recorded.review.acceptAsPaid ? RECORDED_AND_ACCEPTED : RECORDED_AND_TICKED;
      if (await act({ action: "funds_received" }, said, "funds", { failText: "Recorded, but Funds Received failed. Try again." })) land(TARGETS.proofs.anchor);
      return;
    }
    // The press stops at the record: the notice says why the tick waits. The server's answer decides (what is still due, a convert task), not the page's guess.
    const rest = recorded.review.revolutPending ? " Funds Received waits for its EUR amount." : recorded.review.amountStillDue ? ` ${recorded.review.amountStillDue} is still due, more than the ${recorded.review.tolerance} tolerance, so Funds Received waits for the rest.` : "";
    const short = recorded.shortOfQuote ? ` It is ${recorded.shortOfQuote} short of the locked quote of ${recorded.quote}.` : "";
    say({ tone: "success", text: `${revolutNote("Payment recorded.", method !== "card" && receivedIn === "revolut", currency)}${short}${rest}`, at: "funds" });
  }

  async function answer(reason: string) {
    if (!asking) return;
    const { kind, payment } = asking;
    setAsking(null);
    const done = kind === "reject" ? rejectedNotice(payment.sentBy) : "Recorded part voided. Record the right amount.";
    await run(`proof:${payment.id}`, async () => { if (await act({ action: kind === "reject" ? "reject_proof" : "void_payment", paymentId: payment.id, reason }, done, "proof")) land(TARGETS.proofs.anchor); });
  }

  const title = (payment: Payment) => payment.seq === 1 ? "First payment" : review.split?.schedule.length ? `Instalment ${payment.seq}` : "Second payment";
  const row = (payment: Payment) => {
    const gone = !!payment.rejectedAt;
    const meta = [
      payment.uploadedAt ? `Proof uploaded ${when(payment.uploadedAt)}` : payment.recordedAt ? `Recorded ${when(payment.recordedAt)}` : "",
      payment.checkedAt && !gone ? `Checked ${when(payment.checkedAt)}` : "",
      payment.voidedAt ? `Voided: ${payment.voidReason}` : gone ? `Rejected: ${payment.rejectReason}` : "",
    ].filter(Boolean).join(" · ");
    const received = payment.received ? `${payment.received} (${payment.amount}${payment.paidRate ? " at the locked rate" : ""})` : payment.amount;
    const facts: PaymentFact[] = [
      ...(payment.declared ? [{ label: "Declared", value: payment.declared, figure: true }] : []),
      ...(payment.recordedAt ? [{ label: "Received", value: <>{received}{payment.receivedOn && <span className="muted"> · {longDate(payment.receivedOn)}</span>}</>, figure: true }] : []),
      ...(payment.channel ? [{ label: "Channel", value: payment.channel }] : []),
      ...(payment.shopifyOrder ? [{ label: "Shopify order", value: payment.shopifyOrder }] : []),
      ...(!payment.recordedAt && payment.uploadedAt ? [{ label: "Sent by", value: proofSenderLabel(payment.sentBy) }] : []),
    ];
    const canOpen = review.reviewer && !!payment.uploadedAt && !gone, canAsk = review.reviewer && (rejectable(payment) || voidable(payment));
    return (
      <PaymentRow key={payment.id} title={title(payment)} meta={meta} method={payment.recordedAt ? methodLabel(payment.method) : "Bank transfer"} facts={facts} tone={gone ? "muted" : "default"}
        actions={canOpen || canAsk ? <>
          {canOpen && <Button variant="secondary" size="small" type="button" icon="file-text" onClick={() => window.open(proofUrl(review.id, payment.id), "_blank", "noopener")}>Open proof</Button>}
          {canAsk && <Button variant="clear" size="small" type="button" busy={working(`proof:${payment.id}`)} disabled={busy} onClick={() => setAsking({ kind: rejectable(payment) ? "reject" : "void", payment })}>Reject / void</Button>}
        </> : undefined}>
        {review.reviewer && payment.writtenOff && <p>{payment.writtenOff} written off: accepted as paid in full within the tolerance. Book it as a write-off in Zoho.</p>}
      </PaymentRow>
    );
  };

  const alerts = <>
    {/* Issue #344: within the tolerance either way the payment counts as paid in full ("Accept as paid in full", logged as FX variance); more than it short stays blocked and a task is open. */}
    {/* Issue #452: Revolut money in another currency waits for its EUR amount; the convert task runs the tolerance check (and ticks Funds received when accepted). */}
    {review.revolutPending && <Alert tone="info" title="Waiting for the EUR amount">Revolut money in another currency is recorded at the locked rate for now. Enter the EUR amount on its convert task below: the tolerance check runs on it, and Funds Received waits for it.</Alert>}
    {review.acceptAsPaid && <Alert tone="info" title="Within the tolerance">{review.amountStillDue ? `${review.amountStillDue} short` : "A little over"}, within the {review.tolerance} tolerance. Accept it as paid in full; the difference is logged as FX variance.</Alert>}
    {review.amountStillDue && !review.acceptAsPaid && !review.revolutPending && <Alert tone="warning" title="Short transfer">{review.amountStillDue} is still due, more than the {review.tolerance} tolerance. The player and the payer were emailed the balance. Funds Received stays blocked until it arrives{review.approver ? ", or override it in the payment task below" : ", or the funds approver overrides it"}.</Alert>}
  </>;
  const label = plan.mode === "tick" && plan.accept ? "Accept as paid in full" : "Funds Received";
  const send = (note?: ReactNode) => (
    <ReviewFormFoot note={note} notice={notice("funds")}><Button type={plan.mode === "tick" ? "button" : "submit"} busy={working("funds")} disabled={busy} onClick={plan.mode === "tick" ? () => void submit() : undefined}>{label}</Button></ReviewFormFoot>
  );
  const pane = recordable && (
    <div id={TARGETS.funds.anchor} className="fxp-stack">
      {alerts}
      {plan.mode === "tick" ? (
        <>
          <p className="muted">The payment is recorded{review.amountDue ? ` against ${review.amountDue} due` : ""}. Funds Received lets the player in.</p>
          {send()}
        </>
      ) : (
        <form className="fxp-stack" aria-label="Funds Received" onSubmit={event => { event.preventDefault(); void submit(); }}>
          <p className="muted">Check the bank (or Shopify) for the registration ID above first. Enter the amount that arrived, in the currency it arrived in.</p>
          <div className="wizard-grid">
            <FormField label="Method"><Dropdown name="method" options={PAYMENT_METHODS} value={method} onChange={setMethod} /></FormField>
            {method !== "card" && <FormField label="Received in"><Dropdown name="receivedIn" options={RECEIVED_IN} value={receivedIn} onChange={setReceivedIn} /></FormField>}
            <FormField label="Amount received"><MoneyInput name="amount" currency={currency} currencies={method === "card" ? undefined : currencies(review, 1)} onCurrencyChange={setCurrency} value={amount} onChange={setTypedAmount} /></FormField>
            <FormField label="Date received"><DatePicker name="receivedOn" value={receivedOn} onChange={setDate} /></FormField>
            {method === "card" && <FormField label="Shopify order number"><Input name="shopifyOrder" value={order} onChange={event => setOrder(event.target.value)} /></FormField>}
          </div>
          <QuoteWarning review={review} seq={1} code={currency} typed={amount} />
          {send(quoteOf(review, 1, currency) ? <QuoteText review={review} seq={1} code={currency} /> : undefined)}
        </form>
      )}
    </div>
  );

  const rows = review.payments.length ? review.payments.map(row) : [<p key="none" className="muted">No proof of payment yet.</p>];
  const left = <>{rows}{notice("proof")}</>;
  const fundsIn = !!review.fundsReceivedAt;
  return (
    <ReviewBlock id={TARGETS.proofs.anchor} title={recordable ? "Proof & Funds Received" : "Proofs & Payments"} status={recordable ? { label: "Needs action", tone: "warning" } : { label: review.statusLabel, tone: STATUS_TONE[review.status] ?? "neutral" }}
      notice={!recordable ? notice("funds") : undefined}>
      {pane ? <ReviewColumns start={left} end={pane} /> : <div className="fxp-stack">{left}</div>}
      {fundsIn && <StatusLine>Saved · Funds received. The player is in.</StatusLine>}
      {asking && <ReasonModal open title={ASKING[asking.kind].title} description={ASKING[asking.kind].description} label="Reason" help={ASKING[asking.kind].help} maxLength={1000}
        confirmLabel={ASKING[asking.kind].confirmLabel} tone="danger" onSubmit={reason => void answer(reason)} onClose={() => setAsking(null)} />}
    </ReviewBlock>
  );
}
