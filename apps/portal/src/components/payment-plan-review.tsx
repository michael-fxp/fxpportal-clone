"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { ActionMenu, ActionStack, Alert, Button, Card, CardColumns, CardHeader, CardZone, DatePicker, Disclosure, Dropdown, FactGrid, FormField, Input, MoneyInput, PaymentRow, RecordDataTable, RecordSummary, ReviewBlock, ReviewFormFoot, SectionNav, Select, StatusBadge, TextareaField, buttonClass, focusRegion, useBusyAction, useConfirm } from "@fxp/design-system";
import { useLocalTable } from "@/hooks/use-local-table";
import type { ActionMenuEntry, ConfirmOptions, RecordField } from "@fxp/design-system";
import { FORMS, LANDINGS, STATUS_TONE, TARGETS, nextStep, planStart, splitWaits } from "@/lib/approval-review";
import type { FormId, ReviewMessage, ReviewTarget, Spot } from "@/lib/approval-review";
import { RECEIVED_IN, addDays, moneyMinor } from "@/lib/payment-plan";
import { CARD_DECLINE_NOTE_MAX, CARD_DECLINE_REASONS, cardDeclineSentence } from "@/lib/card-decline";
import type { CardDeclineReason } from "@/lib/card-decline";
import { longDate } from "@/lib/dates";
import { STAFF_LOCK_LINE } from "@/lib/opportunities";
import { ONBOARDING_OVERDUE, STAFF_ONBOARDING_BODY } from "@/lib/onboard-by";
import type { PlanReview } from "@/server/payment-flow";
import type { RegistrationStatus } from "@/lib/player-approvals";
import { journeyProgress } from "@/lib/onboarding-progress";
import { PathwayChip } from "./pathway-chip";
import { OfferTimeFields } from "./letter-setup-section";
import { emptySetup } from "@/lib/payment-plan";
import { PendingApproval, PlanChangeCard, decisionResult } from "./plan-change-card";
import type { PlanChangeAnswer, PlanChangeState } from "./plan-change-card";
import type { PriceRow } from "@/lib/price-book";
import type { PlanChangeApprovalView, PlanVersionView } from "@/server/plan-change";
import { recipientLabel } from "@/lib/email-alerts";
import { parentInviteLine } from "@/lib/invoice";
import { AirwallexLink, PaymentTaskList } from "./payment-task-list";
import { CONVERSION_LINK_TEXT, airwallexConversionUrl } from "@/lib/airwallex-links";
import { RESOLVE_GHL_CONFIRM } from "@/lib/ghl-payment-write";
import type { AirwallexWeb } from "@/lib/airwallex-links";
import { AdjustDueCard } from "./adjust-due-card";
import { currencies, quoteOf, withinTolerance } from "@/lib/funds-received";
import { revolutNote, when } from "@/lib/review-format";
import { ProofFundsCard, QuoteText, QuoteWarning } from "./proof-funds-card";
import { InvoicesLetterCard, PlanTermsCard, WelcomePackCard } from "./review-payment-cards";
import { EMPTY_BILLING } from "@/lib/billing";
import type { BillingDetails } from "@/lib/billing";
import type { BillingSaveError } from "./review-payment-cards";
import type { ActAnswer, ActOptions, ReviewApi } from "./review-api";

export { proofSenderLabel, rateLabel, rejectedNotice } from "@/lib/review-format";

/** Issue #442: the payment plan total reads "Amount due now" until the first funds are received; then it names what was paid, never a sum still owed. */
export const amountLabel = (review: Pick<PlanReview, "fundsReceivedAt" | "clubOutreachStartedAt">) =>
  review.clubOutreachStartedAt ? "Paid in full" : review.fundsReceivedAt ? "First payment received" : "Amount due now";

/** The first control of an opened form: where focus goes when a button opens it. */
const FIRST_FIELD = "input:not([type=hidden]):not([disabled]), textarea:not([disabled]), select:not([disabled]), button[role=combobox]:not([disabled])";
/** Issue #691: the question both Invoice cancelled buttons (the card and the card link) ask. */
const INVOICE_CANCELLED_ASK: ConfirmOptions = { title: "Record that you cancelled the unpaid Shopify invoice?", confirmLabel: "Invoice cancelled", tone: "danger" };
const accountStatus = (status: string | null) => status === "invited" ? "Invited, password not set yet" : status === "active" ? "Active" : status === "disabled" ? "Disabled" : "No login yet";

/**
 * A new-flow registration at /approvals/[id] (plan 0108): the setup, the split approval, the proofs and Funds Received, the evidence log and its export. Issue #690: every block is a
 * `ReviewBlock` of the design system (a status pill at the top, label-over-value facts, actions bottom right). Actions show only for a funds reviewer (Head of Ops, Lore); the server
 * checks the permission on every request. Each action answers the updated review.
 */
/** Issue #285: `invoicing` is the ZOHO_BOOKS_ENABLED switch, read on the server; off, the Invoices card says "Invoicing is off". */
/** Issue #337, PR D: `planChange` (the viewer's price list, the form's start and the plan versions) shows "Change plan" for the closer who onboarded the player or an admin, before payment. */
/** Issue #692: `today` is today's date in the business time zone (YYYY-MM-DD, read on the server), the date the record form starts from. */
export function PaymentPlanReview({ initial, invoicing, planChange, readiness, airwallex = null, today = "" }: { initial: PlanReview; invoicing: boolean; /** Issue #448: the Airwallex web app for the staff links (funds reviewers only; the page passes null to anyone else). */ airwallex?: AirwallexWeb | null; planChange?: { book: readonly PriceRow[]; versions: readonly PlanVersionView[]; approval?: PlanChangeApprovalView | null }; /** Issue #250: the Window readiness card, built on the server for the viewers allowed to see it. */ readiness?: ReactNode; today?: string }) {
  const [review, setReview] = useState(initial), [message, setMessage] = useState<ReviewMessage | null>(null), askConfirm = useConfirm();
  // Issue #898: one action at a time for the whole page. `key` names the button that was pressed: it alone shows busy, and the others wait.
  const sending = useBusyAction(), [pressed, setPressed] = useState(""), { busy } = sending;
  const run = (key: string, work: () => unknown) => sending.run(async () => { setPressed(key); return (await work()) === "leaving" ? "leaving" : undefined; });
  const working = (key: string) => busy && pressed === key;
  const [invoiceUrl, setInvoiceUrl] = useState(""), [cardReason, setCardReason] = useState<CardDeclineReason | "">(""), [cardNote, setCardNote] = useState("");
  const [expiry, setExpiry] = useState(""), [expiryTime, setExpiryTime] = useState({ offerExpiresTime: initial.offerExpiresTime ?? "", offerZone: initial.offerZone ?? "" }), [second, setSecond] = useState({ amount: "", receivedOn: "" });
  const [reason, setReason] = useState("");
  // Issue #180: the currency the second transfer arrived in, defaulting to what the player declared with the waiting proof, else the plan's payment currency (issue #176). The amount is typed in
  // that currency (its euro value at the locked rate counts). Issue #363: where it landed (Airwallex by default); Revolut money in another currency opens a convert task.
  const declaredOf = (seq: number) => initial.payments.find(payment => payment.seq === seq && payment.uploadedAt && !payment.rejectedAt && !payment.recordedAt)?.declaredCurrency ?? initial.paymentCurrency;
  const [secondCurrency, setSecondCurrency] = useState(declaredOf(initial.second?.seq ?? 2)), [secondReceivedIn, setSecondReceivedIn] = useState("airwallex");
  const [linkUrl, setLinkUrl] = useState(""), [linkReason, setLinkReason] = useState(""), [dueReason, setDueReason] = useState("");
  const [newDate, setNewDate] = useState(""), [newDateReason, setNewDateReason] = useState("");
  // Issue #270: the parent staff invite (prefilled with the guardian answer, when there is one).
  const [parentEmail, setParentEmail] = useState(initial.login.parent?.linked ? "" : initial.login.parent?.email ?? ""), [parentName, setParentName] = useState("");
  const { reviewer } = review;
  // Issue #656: the forms that stay closed until needed, and a "go to" that waits for the next render (a button opens a form first, then scrolls to it and moves focus there).
  const [openForms, setOpenForms] = useState<ReadonlySet<FormId>>(new Set()), [goal, setGoal] = useState<ReviewTarget | null>(null);
  // The Change plan dialog unmounts the form when it closes, so the page owns what the form needs next time (the answers as last saved, the plan versions, the change that waits for the funds
  // approver) and what the approver decides on: a second save names the newest version and keeps the first change.
  const [planState, setPlanState] = useState<PlanChangeState>({ answers: planStart(initial), versions: planChange?.versions ?? [], approval: planChange?.approval ?? null });
  const setForm = (id: FormId, open: boolean) => setOpenForms(current => { const next = new Set(current); if (open) next.add(id); else next.delete(id); return next; });
  const formProps = (id: FormId) => ({ id: FORMS[id].row, open: openForms.has(id), onOpenChange: (open: boolean) => setForm(id, open) });
  const go = (target: ReviewTarget) => { if (target.open) setForm(target.open, true); setGoal(target); };
  // A result whose row has gone from the page (a form that unmounts on success) leaves focus nowhere: the page lands it on the card that now holds the result.
  const [landing, setLanding] = useState<string | null>(null);
  useEffect(() => {
    if (!landing) return;
    focusRegion(document.getElementById(landing));
    setLanding(null);
  }, [landing]);
  useEffect(() => {
    if (!goal) return;
    const card = document.getElementById(goal.anchor), form = goal.open ? FORMS[goal.open] : null, row = form ? document.getElementById(form.row) : null;
    card?.scrollIntoView({ behavior: "smooth", block: "start" });
    // Focus follows the scroll: the first field of the form that opened, else the card it names. A dialog moves focus into itself.
    if (!form?.dialog) focusRegion(row?.querySelector<HTMLElement>(FIRST_FIELD) ?? row ?? card);
    setGoal(null);
  }, [goal, openForms]);
  // Issue #543: Copy registration ID answers under the summary's actions.
  const [copied, setCopied] = useState<"done" | "failed" | null>(null);
  async function copyReference() {
    try { await navigator.clipboard.writeText(review.reference); setCopied("done"); } catch { setCopied("failed"); }
  }
  // UI refresh: each result shows under the button that caused it (repo rule: alerts below the button), not at the top of the page.
  const notice = (at: Spot, row?: string) => message?.at === at && message.row === row ? <Alert tone={message.tone} title={message.tone === "error" ? "Not saved" : "Saved"}>{message.text}</Alert> : undefined;
  // `row`: the list row the result belongs to (a GHL update), so it shows under that row. Answers the updated review, or null when the action failed.
  async function act(body: Record<string, unknown>, done: string, at: Spot, { quiet = false, failText, row }: ActOptions = {}): Promise<ActAnswer | null> {
    setMessage(null);
    try {
      const response = await fetch(`/api/approvals/${encodeURIComponent(review.id)}/plan`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({})) as Partial<ActAnswer> & { error?: string; ghlMessage?: string; ghlFailed?: boolean };
      if (response.ok && data.review) {
        const answer = { ...data, review: data.review };
        setReview(data.review);
        // Issue #506: Retry GHL update answers with its real result.
        if (data.ghlMessage) { setMessage({ tone: data.ghlFailed ? "error" : "success", text: data.ghlMessage, at, row }); return answer; }
        if (!quiet) setMessage({ tone: "success", text: data.shortOfQuote ? `${done} It is ${data.shortOfQuote} short of the locked quote of ${data.quote}; the rest stays due.` : done, at });
        setReason(""); setCardReason("");
        if (at === "cardLink") { setLinkUrl(""); setLinkReason(""); setForm("card-link", false); }
        if (body.action === "issue_card_link") setLanding(LANDINGS.cardLink);
        if (at === "dueDate") setDueReason("");
        if (at === "secondDate") { setNewDate(""); setNewDateReason(""); }
        return answer;
      }
      setMessage({ tone: "error", text: failText ?? (data.error || "The change could not be saved. Try again."), at, row });
    } catch { setMessage({ tone: "error", text: failText ?? "We could not reach the server. Try again.", at, row }); }
    return null;
  }
  const api: ReviewApi = { review, busy, run, working, act, notice, say: setMessage, land: setLanding };
  // Issue #686 (O4): the closer's Billing details, changed until the payer sends the invoice details. Answers the error, or null once saved.
  async function saveBilling(billing: BillingDetails): Promise<BillingSaveError | null> {
    try {
      const response = await fetch(`/api/approvals/${encodeURIComponent(review.id)}/billing`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(billing) });
      const data = await response.json().catch(() => ({})) as { review?: PlanReview; error?: string; issues?: { path: string; message: string }[] };
      if (response.ok && data.review) { setReview(data.review); setMessage({ tone: "success", text: "Billing details saved.", at: "invoice" }); return null; }
      const fields: BillingSaveError["fields"] = {};
      for (const issue of data.issues ?? []) if (Object.hasOwn(EMPTY_BILLING, issue.path) && !Object.hasOwn(fields, issue.path)) fields[issue.path as keyof BillingDetails] = issue.message;
      const fallback = "The billing details could not be saved. Try again.";
      return { error: response.status >= 500 ? fallback : data.error || fallback, fields };
    } catch { return { error: "We could not reach the server. Try again." }; }
  }
  // Issue #200: an admin clears "Needs Jaden's review" once the opening written for an "Other" struggle is checked.
  async function clearGoalsReview() {
    setMessage(null);
    try {
      const response = await fetch(`/api/approvals/${encodeURIComponent(review.id)}/goals-review`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const data = await response.json().catch(() => ({})) as { review?: PlanReview; error?: string };
      if (response.ok && data.review) { setReview(data.review); setMessage({ tone: "success", text: "Marked as reviewed.", at: "goalsReview" }); }
      else setMessage({ tone: "error", text: data.error || "The review could not be saved. Try again.", at: "goalsReview" });
    } catch { setMessage({ tone: "error", text: "We could not reach the server. Try again.", at: "goalsReview" }); }
  }
  // Plan 0109, Gap 4: Resend login link (player or parent) and Invite parent. The answer is the updated review; the link itself never reaches the page.
  // Issue #270: Invite parent sends the email and name typed here; Remove parent takes the link away.
  async function login(action: "resend_player" | "resend_parent" | "invite_parent" | "remove_parent") {
    setMessage(null);
    // Issue #656: the invite form has its own spot, so a login result and an invite result never show twice.
    const at: Spot = action === "invite_parent" ? "invite" : "login";
    try {
      const body = action === "invite_parent" ? { action, email: parentEmail, name: parentName } : { action };
      const response = await fetch(`/api/approvals/${encodeURIComponent(review.id)}/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({})) as { review?: PlanReview; message?: string; error?: string };
      if (data.review) setReview(data.review);
      if (response.ok && action === "invite_parent") { setForm("invite-parent", false); if (!data.review?.login.parent?.canInvite) setLanding(LANDINGS.logins); }
      setMessage(response.ok ? { tone: "success", text: data.message ?? "Sent.", at } : { tone: "error", text: data.error || data.message || "The login link could not be sent. Try again.", at });
    } catch { setMessage({ tone: "error", text: "We could not reach the server. Try again.", at }); }
  }
  // Issue #307: Resend Welcome Pack to the player or the parent (admins). The answer is the updated review.
  async function resendPack(recipient: "player" | "parent") {
    setMessage(null);
    try {
      const response = await fetch(`/api/approvals/${encodeURIComponent(review.id)}/welcome-pack/resend`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ recipient }) });
      const data = await response.json().catch(() => ({})) as { review?: PlanReview; message?: string; error?: string };
      if (data.review) setReview(data.review);
      setMessage(response.ok ? { tone: "success", text: data.message ?? "Sent.", at: "welcomePack" } : { tone: "error", text: data.error || "The Welcome Pack could not be sent. Try again.", at: "welcomePack" });
    } catch { setMessage({ tone: "error", text: "We could not reach the server. Try again.", at: "welcomePack" }); }
  }
  async function newExpiry() {
    setMessage(null);
    try {
      const response = await fetch(`/api/approvals/${encodeURIComponent(review.id)}/expiry`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ offerExpiresOn: expiry, ...expiryTime }) });
      const data = await response.json().catch(() => ({})) as { offerExpiresOn?: string; error?: string };
      // The server accepts only a date today or later, so the offer is open again (the next action and the expiry row follow).
      if (response.ok && data.offerExpiresOn) { setReview({ ...review, offerExpired: false, offerExpiresOn: data.offerExpiresOn, offerDeadlineText: null, offerExpiresTime: expiryTime.offerExpiresTime || null, offerZone: expiryTime.offerZone || null }); setExpiry(""); setForm("expiry", false); setMessage({ tone: "success", text: "New expiry date saved. The player's payment screen is open until then.", at: "expiry" }); }
      else setMessage({ tone: "error", text: data.error || "The new date could not be saved. Try again.", at: "expiry" });
    } catch { setMessage({ tone: "error", text: "We could not reach the server. Try again.", at: "expiry" }); }
  }
  const recordable = reviewer && ["proof_uploaded", "card_link_sent"].includes(review.status);
  /** A secondary button of a card. `ask` puts its question first; only a yes sends. */
  const more = (key: string, label: string, work: () => unknown, { disabled, ask }: { disabled?: boolean; ask?: ConfirmOptions } = {}) =>
    <Button key={key} variant="secondary" size="small" type="button" busy={working(key)} disabled={busy || disabled} onClick={async () => { if (!ask || await askConfirm(ask)) await run(key, work); }}>{label}</Button>;
  const goalsCard = review.goals && (
    // Issue #198: the goal, target regions and struggles confirmed on the call. Staff only: the player never sees the struggles.
    <ReviewBlock title="Goal & Struggles" className="plan-goals" status={review.goals.needsReview ? { label: "Needs Jaden's review", tone: "warning" } : undefined} notice={notice("goalsReview")}
      actions={review.canClearReview ? more("goals_review", "Mark as reviewed", clearGoalsReview) : undefined}>
      <FactGrid columns={2} aria-label="Goal and struggles" fields={[
        { label: "The move", value: review.goals.move },
        { label: "What it's for", value: review.goals.purposes.join(" · ") },
        { label: "Target regions", value: review.goals.regions.join(" · ") },
        { label: "Struggles", value: review.goals.struggles.length ? review.goals.struggles.join(" · ") : "None given" },
        // Issue #200: the closer's lines for an "Other" struggle and the letter opening as saved (what the letter prints).
        ...(review.goals.otherLines ? [{ label: "Their struggle, in the letter", value: `Problem: ${review.goals.otherLines.problemLine}. Fix (group ${review.goals.otherLines.fixGroup}): ${review.goals.otherLines.fixLine}.` }] : []),
        ...(review.goals.opening ? [{ label: "Letter opening", value: review.goals.opening }] : []),
      ]} />
    </ReviewBlock>
  );
  const pathwayCard = review.pathway && (
    // Issue #223: the Pathway section the closer saved, with the letter version and the list prices the server froze.
    <ReviewBlock title="Pathway" className="plan-goals" status={{ label: review.pathway.version, tone: review.pathway.version === "Full" ? "neutral" : "success" }}>
      <FactGrid columns={2} aria-label="Pathway" fields={[
        { label: "Verbal commitment", value: review.pathway.commitment },
        { label: "Proven spender", value: review.pathway.provenSpender ? "Yes" : "No" },
        { label: "Window 1", value: review.pathway.window1 },
        { label: "Window 2", value: review.pathway.window2 },
        { label: "List prices", value: [review.pathway.oneWindowMinor !== null ? `One Window ${moneyMinor(review.pathway.oneWindowMinor, "EUR")}` : "", review.pathway.twoWindowMinor !== null ? `Two Window ${moneyMinor(review.pathway.twoWindowMinor, "EUR")}` : ""].filter(Boolean).join(" · ") || "Not saved" },
      ]} />
    </ReviewBlock>
  );
  const activationCard = review.activationFailedAt && (
    <ReviewBlock title="Setup emails" status={{ label: "Not sent", tone: "warning" }} notice={notice("activation")}
      actions={reviewer ? more("retry_activation", "Retry setup emails", () => act({ action: "retry_activation" }, "Setup emails retried. Steps already sent are not repeated; the scheduled job keeps trying the rest.", "activation")) : undefined}>
      {/* Issue #359: a letter held for a missing amount names it (no "€NaN" email goes out). */}
      {review.letterPriceMissing ? <Alert tone="error" title="Letter not sent: price missing">{review.letterPriceMissing}</Alert> : <Alert tone="warning" title="Setup not sent">The account, letter or set-password email could not be sent after several tries ({when(review.activationFailedAt)}). Check the email address and the mail service, then retry.</Alert>}
    </ReviewBlock>
  );
  const welcomeCard = review.welcomeFailedAt && (
    <ReviewBlock title="Welcome email" status={{ label: "Not sent", tone: "warning" }} notice={notice("welcome")}
      actions={reviewer ? more("retry_welcome", "Retry welcome", () => act({ action: "retry_welcome" }, "Welcome retried. Steps already sent are not repeated; the scheduled job keeps trying the rest.", "welcome")) : undefined}>
      <Alert tone="warning" title="Welcome not sent">The You&apos;re in email or the WhatsApp request could not be sent after several tries ({when(review.welcomeFailedAt)}). Check the email address and the mail service, then retry.</Alert>
    </ReviewBlock>
  );
  const cardOpen = reviewer && review.card?.open;
  const cardCard = review.card && (
    <ReviewBlock id={TARGETS.card.anchor} title="Card request" className="card-review" status={{ label: review.card.open ? review.statusLabel : "Closed", tone: review.card.open ? "info" : "neutral" }} notice={notice("card")}
      actions={cardOpen && review.status === "card_requested" ? <>
        {more("contact_first", "Contact first", () => act({ action: "contact_first" }, "Marked as contacted. The request stays open.", "card"))}
        {more("return_to_bank", "Return to bank transfer", () => act({ action: "return_to_bank" }, "Returned to bank transfer.", "card"))}
        {more("decline_card", "Decline", () => act({ action: "decline_card", reason: cardReason, ...(cardNote.trim() ? { note: cardNote } : {}) }, "Declined. The player was told why and pays by bank transfer.", "card"), { disabled: !cardReason })}
        <Button type="button" size="small" busy={working("approve_card")} disabled={busy || !invoiceUrl.trim()} onClick={() => void run("approve_card", () => act({ action: "approve_card", invoiceUrl }, "Approved. The player sees the card payment link.", "card"))}>Approve</Button>
      </> : cardOpen && review.status === "card_link_sent" ? <>
        {!review.card.invoiceCancelledAt && more("invoice_cancelled", "Invoice cancelled", () => act({ action: "invoice_cancelled" }, "Invoice cancelled recorded.", "card"), { ask: INVOICE_CANCELLED_ASK })}
        {more("return_to_bank", "Return to bank transfer", () => act({ action: "return_to_bank" }, "Returned to bank transfer. The link was removed.", "card"), { disabled: !review.card.invoiceCancelledAt })}
      </> : undefined}>
      <div className="fxp-stack">
        <FactGrid columns={2} aria-label="Card request" fields={[
          { label: "Reason", value: `${review.card.reasonLabel}${review.card.otherText ? `: ${review.card.otherText}` : ""}` },
          { label: "Requested", value: when(review.card.requestedAt) },
          { label: "Ticked", value: `Terms of Service and card price ${review.card.tickTerms ? "yes" : "no"} · cardholder ${review.card.tickCardholder ? "yes" : "no"}${review.paidInFullCard ? " · switched to pay in full at the standard price" : ""}` },
          ...(review.card.firstActionAt ? [{ label: "First action", value: `${when(review.card.firstActionAt)}${review.card.action ? ` · last: ${review.card.action.replaceAll("_", " ")}` : ""}` }] : []),
          ...(review.card.declineReason ? [{ label: "Declined", value: review.card.declineReason }] : []),
          ...(review.card.invoiceUrl ? [{ label: "Shopify invoice", value: <>Sent {when(review.card.invoiceSentAt)}: <a href={review.card.invoiceUrl} target="_blank" rel="noopener noreferrer">open the invoice</a>{review.card.invoiceCancelledAt ? ` · cancelled ${when(review.card.invoiceCancelledAt)}` : ""}</> }] : []),
          ...(!review.card.open ? [{ label: "Closed", value: when(review.card.closedAt) }] : []),
        ]} />
        {cardOpen && review.status === "card_requested" && <>
          <Alert tone="info" title="Act within 12 hours">To approve, create the Shopify draft order by hand at the full price of {review.standardPrice} (&quot;FXP {review.package} Program, paid in full&quot;) and paste its invoice link.</Alert>
          <FormField label="Shopify invoice link"><Input name="invoiceUrl" type="url" value={invoiceUrl} onChange={event => setInvoiceUrl(event.target.value)} placeholder="https://" /></FormField>
          {/* Issue #361: a reason from the fixed list; the player reads only its sentence. The note stays with the team. */}
          <FormField label="Reason (for a decline)" help={cardReason ? `The player reads: “${cardDeclineSentence(cardReason)}”` : "The player reads the sentence written for the reason."}>
            <Select name="cardDeclineReason" value={cardReason} onChange={event => setCardReason(event.target.value as CardDeclineReason | "")}>
              <option value="">Choose a reason</option>
              {CARD_DECLINE_REASONS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
            </Select>
          </FormField>
          <FormField label="Note for the team (optional)" help="Kept in the plan's history. Never sent to the player."><TextareaField bare name="cardDeclineNote" rows={2} maxLength={CARD_DECLINE_NOTE_MAX} value={cardNote} onChange={event => setCardNote(event.target.value)} /></FormField>
        </>}
      </div>
    </ReviewBlock>
  );
  const link = review.cardLinks[0], cardLinkOpen = reviewer && review.status === "card_link_sent" && link?.open && !review.card?.open;
  const cardLinkCard = link && (
    <ReviewBlock id={LANDINGS.cardLink} title="Card link" className="card-review" status={{ label: link.open ? (link.cancelledAt ? "Invoice cancelled" : "Open") : "Closed", tone: link.open ? "info" : "neutral" }} notice={notice("cardLink")}
      actions={cardLinkOpen ? <>
        {!link.cancelledAt && more("invoice_cancelled", "Invoice cancelled", () => act({ action: "invoice_cancelled" }, "Invoice cancelled recorded.", "cardLink"), { ask: INVOICE_CANCELLED_ASK })}
        {more("return_to_bank", "Return to bank transfer", () => act({ action: "return_to_bank" }, "Returned to bank transfer. The link was removed.", "cardLink"), { disabled: !link.cancelledAt })}
      </> : undefined}>
      <div className="fxp-stack">
        {review.cardLinks.map(item => (
          <FactGrid key={item.id} columns={2} aria-label="Card link" fields={[
            { label: "Issued", value: `${when(item.issuedAt)} by ${item.issuedBy}` },
            { label: "Reason", value: item.reason },
            { label: "Card price", value: `${item.price}, paid in full`, figure: true },
            { label: "Shopify invoice", value: <><a href={item.invoiceUrl} target="_blank" rel="noopener noreferrer">open the invoice</a>{item.cancelledAt ? ` · cancelled ${when(item.cancelledAt)}` : ""}</> },
            ...(item.closedAt ? [{ label: "Closed", value: when(item.closedAt) }] : []),
          ]} />
        ))}
      </div>
    </ReviewBlock>
  );
  const splitCard = review.split?.custom && (
    <ReviewBlock id={TARGETS.split.anchor} title={review.priceOverride ? "Custom price approval" : "Split approval"} notice={notice("split")}
      status={review.split.approvedAt ? { label: "Approved", tone: "success" } : review.split.declinedAt ? { label: "Declined" } : { label: "Needs action", tone: "warning" }}
      actions={reviewer && !review.split.approvedAt && !review.split.declinedAt ? <>
        {more("decline_split", "Decline", () => act({ action: "decline_split", reason }, "Split declined. The registration is on hold.", "split"), { disabled: !reason.trim() })}
        {(review.split.schedule.length === 0 || review.approver) && <Button type="button" size="small" busy={working("approve_split")} disabled={busy} onClick={() => void run("approve_split", () => act({ action: "approve_split" }, "Split approved. The letter and the set-password link are on their way.", "split"))}>Approve split</Button>}
      </> : undefined}>
      {review.split.approvedAt ? <p>Approved {when(review.split.approvedAt)}.</p> : review.split.declinedAt ? <p>Declined {when(review.split.declinedAt)}: {review.split.declineReason}</p> : (
        <div className="fxp-stack">
          <p className="muted">{review.priceOverride ? "The closer entered a custom amount or a Custom plan." : "The amounts or the due date are not the default."} The letter, the account and the set-password link go out only after approval.</p>
          {reviewer && <>
            {/* Issue #506: a Custom plan (a dated schedule) is approved by the funds approver only; a funds reviewer sees it and may decline it. */}
            {review.split.schedule.length > 0 && !review.approver && <Alert tone="info" title="Funds approver only">Only the funds approver can approve a Custom plan.</Alert>}
            <FormField label="Reason (for a decline)"><TextareaField bare rows={2} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></FormField>
          </>}
        </div>
      )}
    </ReviewBlock>
  );
  const loginButtons = review.login.player.canResend || review.login.parent?.canResend || review.login.parent?.canRemove;
  const loginsCard = (
    <ReviewBlock id={LANDINGS.logins} title="Logins" status={{ label: accountStatus(review.login.player.status), tone: review.login.player.status === "active" ? "success" : review.login.player.status === "invited" ? "info" : "neutral" }} notice={notice("login")}
      actions={loginButtons ? <>
        {review.login.player.canResend && more("resend_player", "Resend login link", () => login("resend_player"))}
        {review.login.parent?.canResend && more("resend_parent", "Resend parent login link", () => login("resend_parent"))}
        {review.login.parent?.canRemove && more("remove_parent", "Remove parent", () => login("remove_parent"), { ask: { title: "Remove this parent?", body: "They stop seeing this player at once. Their login stays for any other child.", confirmLabel: "Remove parent", tone: "danger" } })}
      </> : undefined}>
      <div className="fxp-stack">
        <FactGrid columns={2} aria-label="Logins" fields={[
          { label: "Player", value: accountStatus(review.login.player.status) },
          ...(review.login.parent ? [{ label: "Parent", value: `${review.login.parent.email ? `${review.login.parent.email} · ` : ""}${review.login.parent.linked ? accountStatus(review.login.parent.status) : "Not linked"}` }] : []),
        ]} />
        {review.login.parent?.flag && <Alert tone="warning" title="Parent not linked">{review.login.parent.flag}</Alert>}
        {/* A successful invite links the parent, so the row goes: its result stays here instead. */}
        {review.login.parent?.canInvite ? (
          <Disclosure title="Invite parent" summary="Give a parent their own login" {...formProps("invite-parent")} notice={openForms.has("invite-parent") ? undefined : notice("invite")}>
            <form className="fxp-stack" aria-label="Invite parent" onSubmit={event => { event.preventDefault(); void run("invite_parent", () => login("invite_parent")); }}>
              <FormField label="Parent email" required><Input name="parentEmail" type="email" value={parentEmail} onChange={event => setParentEmail(event.target.value)} autoComplete="off" /></FormField>
              <FormField label="Parent name"><Input name="parentName" value={parentName} onChange={event => setParentName(event.target.value)} autoComplete="off" /></FormField>
              <p className="muted">{parentInviteLine(invoicing)}</p>
              <ActionStack notice={notice("invite")}><Button type="submit" variant="secondary" busy={working("invite_parent")} disabled={busy || !parentEmail.trim()}>Invite parent</Button></ActionStack>
            </form>
          </Disclosure>
        ) : notice("invite")}
      </div>
    </ReviewBlock>
  );
  // Where a second payment's results show: under the record form's button, and under the date decision's buttons; for anyone who cannot act, under the card.
  const secondForm = reviewer && !!review.second && !review.second.recorded, dueDecision = review.canActDueDate && !!review.dueDateRequest;
  const secondCard = review.second && (
    <ReviewBlock id={TARGETS.second.anchor} title={review.second.title}
      status={review.second.recorded ? { label: "Recorded", tone: "success" } : review.secondOverdue ? { label: "Overdue", tone: "danger" } : { label: "Not recorded yet", tone: "warning" }}
      notice={!secondForm && !dueDecision ? <>{notice("second")}{notice("dueDate")}</> : !secondForm ? notice("second") : !dueDecision ? notice("dueDate") : undefined}>
      <div className="fxp-stack">
        <FactGrid columns={2} aria-label={review.second.title} fields={[
          { label: "Amount", value: review.second.amount, figure: true },
          { label: "Due", value: `${review.second.dueOn ? longDate(review.second.dueOn) : review.second.followsVideo ? "7 days after the video is approved" : "28 days after the first funds"}${review.second.recorded ? " · recorded" : ""}` },
          ...(review.second.split && !review.second.recorded ? [{ label: "Reminders", value: review.second.remindersOff ? "Off for this player, overdue email too" : "On" }] : []),
        ]} />
        {/* Issue #186: overdue from the day after the due date until recorded in full (the 4-day flag below is separate). Opportunity requests lock while this is true (#264). */}
        {review.secondOverdue && <Alert tone="error" title="Second payment overdue">The due date has passed and the second payment is not recorded in full.</Alert>}
        {/* Issue #264: the same rule locks the player's opportunity requests (`requestLock`). */}
        {review.secondOverdue && <Alert tone="error" title={STAFF_LOCK_LINE}>The player cannot send opportunity requests until this payment is recorded in full.</Alert>}
        {review.dueDateRequest && (
          <div className="fxp-stack" aria-label="Date change request">
            <h3>Date change request</h3>
            <FactGrid columns={2} aria-label="Date change request" fields={[
              { label: "Requested date", value: longDate(review.dueDateRequest.requestedOn) },
              ...(review.dueDateRequest.currentOn ? [{ label: "Due date then", value: longDate(review.dueDateRequest.currentOn) }] : []),
              { label: "Reason", value: review.dueDateRequest.reason },
              { label: "Requested", value: when(review.dueDateRequest.requestedAt) },
              { label: "Status", value: review.dueDateRequest.status === "open" ? "Waiting for a decision" : `${{ approved: "Approved", declined: "Declined", replaced: "Replaced by a new date" }[review.dueDateRequest.status]} ${when(review.dueDateRequest.actedAt)}` },
              ...(review.dueDateRequest.declineReason ? [{ label: "Declined", value: review.dueDateRequest.declineReason }] : []),
            ]} />
            {review.canActDueDate && <>
              <FormField label="Reason (for a decline)" help="The player reads this."><TextareaField bare rows={2} maxLength={1000} value={dueReason} onChange={event => setDueReason(event.target.value)} /></FormField>
              <ReviewFormFoot notice={notice("dueDate")}>
                {more("decline_due_date", "Decline", () => act({ action: "decline_due_date", requestId: review.dueDateRequest!.id, reason: dueReason }, "Declined. The player sees your reason; the due date stays.", "dueDate"), { disabled: !dueReason.trim() })}
                <Button type="button" size="small" busy={working("approve_due_date")} disabled={busy} onClick={() => void run("approve_due_date", () => act({ action: "approve_due_date", requestId: review.dueDateRequest!.id }, "Approved. The new due date is set and the reminders start again for it.", "dueDate"))}>Approve</Button>
              </ReviewFormFoot>
            </>}
          </div>
        )}
        {reviewer && review.second.split && !review.second.recorded && <>
          <Disclosure title="Set date" summary="A date agreed with the payer">
            <form className="fxp-stack" aria-label="Set date" onSubmit={event => { event.preventDefault(); void run("set_second_date", () => act({ action: "set_second_date", date: newDate, reason: newDateReason }, "Set. The player was told the date.", "secondDate")); }}>
              <FormField label="New due date" required><DatePicker name="secondDueDate" value={newDate} min={today ? addDays(today, 1) : undefined} onChange={setNewDate} /></FormField>
              <FormField label="Reason" help="Kept in the evidence log. The player does not see it." required><TextareaField bare rows={2} maxLength={1000} value={newDateReason} onChange={event => setNewDateReason(event.target.value)} /></FormField>
              <ReviewFormFoot notice={notice("secondDate")}><Button type="submit" size="small" busy={working("set_second_date")} disabled={busy || !newDate || !newDateReason.trim()}>Set date</Button></ReviewFormFoot>
            </form>
          </Disclosure>
          <ActionStack notice={notice("reminders")}>
            <Button type="button" variant="secondary" size="small" busy={working("second_reminders")} disabled={busy} onClick={() => void run("second_reminders", () => act({ action: "second_reminders", on: review.second!.remindersOff }, review.second!.remindersOff ? "Reminders are on again." : "Reminders and the overdue email are off for this player.", "reminders"))}>{review.second.remindersOff ? "Turn reminders on" : "Turn reminders off"}</Button>
          </ActionStack>
        </>}
        {review.second.paidEarlyChosenAt && !review.second.recorded && <Alert tone="info" title="Paying early">The player chose to pay the {review.second.title.toLowerCase()} early on {when(review.second.paidEarlyChosenAt)}.</Alert>}
        {review.second.stillDue && <Alert tone="warning" title="Short transfer">{review.second.stillDue} of the second payment is still due. Reminders and flags go on until it is recorded in full.</Alert>}
        {review.second.overdueAt && <Alert tone={review.second.overdueClearedAt ? "info" : "warning"} title={review.second.overdueClearedAt ? "Overdue flag cleared" : "Payment overdue"}>
          Flagged {when(review.second.overdueAt)}{review.second.overdueClearedAt ? `, cleared ${when(review.second.overdueClearedAt)}` : ". It clears when you record the second payment."}
        </Alert>}
        {secondForm && (
          <form className="fxp-stack" aria-label={`Record ${review.second.title.toLowerCase()}`} onSubmit={event => { event.preventDefault(); void run("record_second", () => act({ action: "record_payment", seq: review.second!.seq, method: "bank_transfer", amount: second.amount, currency: secondCurrency, receivedOn: second.receivedOn, receivedIn: secondReceivedIn }, revolutNote(`${review.second!.title} recorded.`, secondReceivedIn === "revolut", secondCurrency), "second")); }}>
            <p className="muted">Payment is by bank transfer. Check the bank for the registration ID above first. The status stays Funds received.</p>
            <div className="wizard-grid">
              <FormField label="Received in"><Dropdown name="secondReceivedIn" options={RECEIVED_IN} value={secondReceivedIn} onChange={setSecondReceivedIn} /></FormField>
              <FormField label="Amount received"><MoneyInput name="secondAmount" currency={secondCurrency} currencies={currencies(review, 2)} onCurrencyChange={setSecondCurrency} value={second.amount} onChange={value => setSecond({ ...second, amount: value })} /></FormField>
              <FormField label="Date received"><DatePicker name="secondReceivedOn" value={second.receivedOn} onChange={value => setSecond({ ...second, receivedOn: value })} /></FormField>
            </div>
            <QuoteWarning review={review} seq={2} code={secondCurrency} typed={second.amount} />
            <ReviewFormFoot note={quoteOf(review, 2, secondCurrency) ? <QuoteText review={review} seq={2} code={secondCurrency} /> : undefined} notice={notice("second")}><Button type="submit" size="small" busy={working("record_second")} disabled={busy}>{withinTolerance(review, 2, secondCurrency, second.amount) ? "Accept as paid in full" : `Record ${review.second.title.toLowerCase()}`}</Button></ReviewFormFoot>
          </form>
        )}
      </div>
    </ReviewBlock>
  );
  const ghlOpen = reviewer && (review.ghlFailed.length > 0 || message?.at === "ghl");
  const ghlCard = ghlOpen && (
    // Issue #506: a payment's GHL write that failed for good, or that needs a person because GHL's total changed (funds reviewers). The card stays while a Retry or
    // Mark resolved result is shown (under the buttons), so the result does not disappear with the last row; a reload clears it.
    <ReviewBlock id={TARGETS.ghl.anchor} title="GHL not updated" status={review.ghlFailed.length > 0 ? { label: "Needs action", tone: "warning" } : { label: "Nothing left", tone: "success" }}>
      <div className="fxp-stack">
        {review.ghlFailed.length > 0
          ? <p className="muted">These payments are recorded in the portal, but GHL may not have them. Retry reads GHL first: if it holds the total worked out before, nothing is added; if it still holds the total read before the first update, the amount is added once; if anything else changed it (a manual edit or another payment, an automated one too), nothing is written and you set it by hand. Mark resolved by hand once GHL is right. Newer updates for this player wait and go out in order once the earlier one is done or resolved; GHL also needs this payment&apos;s note and amount as its last payment before an update counts as already applied.</p>
          : <p className="muted">Nothing left to do here.</p>}
        {review.ghlFailed.map(item => (
          <PaymentRow key={item.depositId} title={`${item.amount} paid on ${item.paidOn}`} meta={item.message} method={item.state === "needs_manual" ? "Set by hand" : item.state === "waiting" ? "Waiting for the earlier GHL update" : "Failed"}
            actions={item.state !== "waiting" ? <>
              {item.state === "failed" && more(`retry_ghl:${item.depositId}`, "Retry GHL update", () => act({ action: "retry_ghl_write", depositId: item.depositId }, "GHL update retried.", "ghl", { row: item.depositId }))}
              {more(`resolve_ghl:${item.depositId}`, "Mark resolved by hand", () => act({ action: "resolve_ghl_write", depositId: item.depositId, confirmed: true }, "Marked as set by hand in GHL.", "ghl", { row: item.depositId }), { ask: { ...RESOLVE_GHL_CONFIRM, confirmLabel: "Mark resolved by hand" } })}
            </> : undefined}>
            {notice("ghl", item.depositId)}
          </PaymentRow>
        ))}
        {/* A result whose row has left the list (written or resolved) stays here, under the card's rows, until reload. */}
        {message?.at === "ghl" && !review.ghlFailed.some(item => item.depositId === message.row) && notice("ghl", message.row)}
      </div>
    </ReviewBlock>
  );
  const tasksCard = reviewer && review.tasks.length > 0 && (
    // Issue #344: this plan's payment tasks (funds reviewers): short and over payments and convert tasks, with their actions.
    <ReviewBlock title="Payment tasks" status={{ label: `${review.tasks.length} ${review.tasks.length === 1 ? "task" : "tasks"}`, tone: "warning" }}>
      <PaymentTaskList tasks={review.tasks} approver={review.approver} showPlayer={false} airwallex={airwallex} onAnswer={answer => { if (answer.review) setReview(answer.review); }} />
    </ReviewBlock>
  );
  const canChangePlan = !!planChange && review.status === "awaiting_payment";
  // Issue #656: a saved form folds shut and its result shows under its row (alerts below the button).
  const saved = (at: Spot, form: FormId) => (result: { tone: "success" | "warning"; text: string }) => { setForm(form, false); setMessage({ ...result, at }); };
  // The Change plan dialog hands back what it learned with each save, and the funds approver's decision on a waiting change does the same: the page keeps both.
  const planSaved = (result: { tone: "success" | "warning"; text: string }, next: PlanChangeState) => { setPlanState(next); saved("planChange", "plan-change")(result); };
  const planDecided = (data: PlanChangeAnswer) => {
    if (data.review) setReview(data.review);
    setPlanState(current => ({ versions: data.versions ?? current.versions, approval: data.approval ?? null, answers: data.review ? planStart(data.review) : current.answers }));
    setMessage({ ...decisionResult(data), at: "planApproval" });
  };
  const planWaiting = !!planState.approval;
  const adjustCard = (canChangePlan || review.canAdjustDue || review.canSetExpiry || review.canIssueCardLink) && (
    <ReviewBlock id={TARGETS.planChange.anchor} title="Adjust this plan">
      {/* Issue #337, PR D: Change plan for the closer who onboarded the player or an admin, while the plan waits for payment with no proof. Issue #656: a closed row that opens a modal (the form grows with a Custom plan and the version list). */}
      {canChangePlan && planChange && (
        <Disclosure title="Change plan" summary={planWaiting ? "A change waits for the funds approver" : "Program, payment option or amounts, with a new letter"} presentation="modal" modalTitle="Change plan" {...formProps("plan-change")} notice={notice("planChange")}>
          <PlanChangeCard id={review.id} book={planChange.book} start={planState.answers} versions={planState.versions} letterRef={review.letterRef} onSaved={setReview} onDone={planSaved} />
        </Disclosure>
      )}
      {/* Issue #344: the funds approver changes the amount due by up to the tolerance before payment (a new letter version and email 27). */}
      {review.canAdjustDue && (
        <Disclosure title="Adjust amount due" summary={`Within the ${review.adjustDue?.tolerance ?? review.tolerance} tolerance`} {...formProps("adjust-due")} notice={notice("adjustDue")}>
          <AdjustDueCard id={review.id} amountDue={review.amountDue} agreed={review.adjustDue?.agreed ?? review.amountDue} tolerance={review.adjustDue?.tolerance ?? review.tolerance} onSaved={setReview} onDone={saved("adjustDue", "adjust-due")} />
        </Disclosure>
      )}
      {review.canIssueCardLink && (
        <Disclosure title="Issue a card link" summary="Only when the team agrees" {...formProps("card-link")} notice={openForms.has("card-link") ? undefined : notice("cardLink")}>
          <form className="fxp-stack card-review__actions" aria-label="Issue card link" onSubmit={async event => { event.preventDefault(); if (await askConfirm({ title: `Issue a card link at ${review.standardPrice}, paid in full?`, body: "The player is told by email.", confirmLabel: "Issue card link" })) await run("issue_card_link", () => act({ action: "issue_card_link", invoiceUrl: linkUrl, reason: linkReason }, "Card link issued. The player sees it on the payment screen and by email.", "cardLink")); }}>
            <Alert tone="info" title="Card payment is not offered on request">Only when the team agrees. Create the Shopify draft order by hand at {review.standardPrice} (the full price, the same as a bank transfer, paid in full; a split becomes one payment) and paste its invoice link.</Alert>
            <FormField label="Shopify invoice link" required><Input name="cardLinkUrl" type="url" value={linkUrl} onChange={event => setLinkUrl(event.target.value)} placeholder="https://" /></FormField>
            <FormField label="Why card" required help="Kept on the player record and in the evidence log. The player does not see it."><TextareaField bare rows={2} maxLength={1000} value={linkReason} onChange={event => setLinkReason(event.target.value)} /></FormField>
            <ActionStack notice={notice("cardLink")}><Button type="submit" variant="secondary" busy={working("issue_card_link")} disabled={busy || !linkUrl.trim() || !linkReason.trim()}>Issue card link</Button></ActionStack>
          </form>
        </Disclosure>
      )}
      {review.canSetExpiry && (
        <Disclosure title="Set a new offer expiry" summary={review.offerExpired ? "Open an expired offer again" : "Give the player more time to pay"} {...formProps("expiry")} notice={openForms.has("expiry") ? undefined : notice("expiry")}>
          <form className="fxp-stack" aria-label="New expiry date" onSubmit={event => { event.preventDefault(); void run("new_expiry", newExpiry); }}>
            <p className="muted">After the expiry the payment screen shows Offer expired. Set a new date, time and time zone to open it again.</p>
            <FormField label="New expiry date"><DatePicker name="offerExpiresOn" value={expiry} onChange={setExpiry} /></FormField>
            <OfferTimeFields setup={{ ...emptySetup(), ...expiryTime }} errors={{}} onChange={patch => setExpiryTime(current => ({ ...current, ...patch }))} />
            <ActionStack notice={notice("expiry")}><Button type="submit" variant="secondary" busy={working("new_expiry")} disabled={busy || !expiry}>Set new expiry date</Button></ActionStack>
          </form>
        </Disclosure>
      )}
    </ReviewBlock>
  );
  const splitPending = splitWaits(review);
  // Issue #656 (review of #666): a plan change that waits for the funds approver shows in a card of its own, outside the Change plan dialog, with Approve and Decline for the approver. The card
  // stays one render after the decision to show its result. The approver finds it first, in the zone of what waits for them; anyone else finds it with the plan.
  const approvalShown = planWaiting || message?.at === "planApproval", approvalForMe = approvalShown && review.approver;
  const approvalCard = approvalShown && (
    <Card id={TARGETS.planApproval.anchor}>
      {planState.approval && <PendingApproval id={review.id} approval={planState.approval} approver={review.approver} onDecided={planDecided} />}
      {notice("planApproval")}
    </Card>
  );
  // Issue #543 (decision 5): the cards that wait for someone lead, in their own zone.
  const needsAction = !!review.activationFailedAt || !!review.welcomeFailedAt || ghlOpen || splitPending || recordable || approvalForMe;
  // The "More actions" menu: the same targets the next-action button uses.
  const shortcuts: ActionMenuEntry[] = [
    ...(canChangePlan ? [{ label: "Change plan", icon: "edit" as const, onSelect: () => go(TARGETS.planChange) }] : []),
    ...(review.canAdjustDue ? [{ label: "Adjust amount due", icon: "currency-eur" as const, onSelect: () => go(TARGETS.adjustDue) }] : []),
    ...(review.canSetExpiry ? [{ label: "Set a new offer expiry", icon: "calendar" as const, onSelect: () => go(TARGETS.expiry) }] : []),
  ];
  const menu: ActionMenuEntry[] = [...shortcuts, ...(shortcuts.length ? [{ divider: true as const }] : []),
    { label: "Open player detail", icon: "user", onSelect: () => void run("open_player", () => { window.location.assign(`/closers/${encodeURIComponent(review.id)}`); return "leaving"; }) },
    { label: "Copy registration ID", icon: "copy", onSelect: () => void copyReference() }];
  // Issue #656: the facts that matter now and the one next action lead the summary card. Issue #690: the tile is green, with no button, when nothing is left.
  const step = nextStep(review, { planChangeWaiting: planWaiting }), { action } = step;
  const lead = (
    <FactGrid variant="stats" columns={3} aria-label="Key facts" fields={keyFacts(review)}
      action={{ label: "Next action", tone: step.tone, content: <>
        <span>{step.title}</span>
        {action && <Button data-next-action="" variant={step.tone === "act" ? "primary" : "secondary"} size="small" type="button" onClick={() => go(action.target)}>{action.label}</Button>}
      </> }} />
  );
  const summary = (
    <RecordSummary title={review.playerName || review.playerEmail} stickyActions={false}
      badge={<StatusBadge tone={STATUS_TONE[review.status] ?? "neutral"}>{review.statusLabel}</StatusBadge>}
      aside={<PathwayChip progress={journeyProgress({ status: review.status as RegistrationStatus, link: null, cv: review.cvStatus, ...(review.cvRevisionBy ? { cvRevisionBy: review.cvRevisionBy } : {}), video: review.videoStatus })} />}
      actions={<ActionMenu label="More actions" items={menu} />}
      actionsNotice={copied ? <Alert tone={copied === "done" ? "success" : "error"}>{copied === "done" ? `Registration ID ${review.reference} copied.` : "Could not copy the registration ID."}</Alert> : undefined}
      note={reviewer ? undefined : FUNDS_REVIEWERS_NOTE} lead={lead} details={planDetails(review)}>
      <EmailAlerts alerts={review.emailAlerts} />
      {/* Issue #355: the GHL contact link, when it failed or went without the phone. */}
      {review.contactNotice && <Alert tone={review.contactNotice.tone} title={review.contactNotice.title}>{review.contactNotice.body}</Alert>}
      {/* Issue #276: a paid player not live after the onboard-by date. Requests stay locked until onboarding is complete; the lock lifts by itself. */}
      {review.onboardingOverdue && <Alert tone="error" title={ONBOARDING_OVERDUE}>{STAFF_ONBOARDING_BODY}</Alert>}
    </RecordSummary>
  );
  const proofs = <ProofFundsCard api={api} today={today} />;
  const needsZone = needsAction && <CardZone title="Needs action" id={TARGETS.needsAction.anchor}>{approvalForMe && approvalCard}{activationCard}{welcomeCard}{splitPending && splitCard}{recordable && proofs}{ghlCard}</CardZone>;
  // Issue #656: Payment (the proofs and payments, the plan, invoices and Welcome Pack, the card) and Player (goal, pathway, logins) are two groups; Activity history is last.
  // Issue #690: the plan terms are always open, after the cards that act on the payment.
  const paymentCards = <>
    {!approvalForMe && approvalCard}
    {!recordable && proofs}{!splitPending && splitCard}{secondCard}{tasksCard}
    {cardCard}{cardLinkCard}
    {adjustCard}
    <PlanTermsCard review={review} />
    <InvoicesLetterCard api={api} invoicing={invoicing} onSaveBilling={saveBilling} />
    <WelcomePackCard api={api} onResend={resendPack} />
  </>;
  const playerCards = <>
    {/* Issue #250: the Window ready score (new flow, admins and the closer who onboarded the player). */}
    {readiness}
    <CardColumns>{goalsCard}{pathwayCard}</CardColumns>
    {loginsCard}
  </>;
  const activity = <EvidenceLog id={review.id} events={review.events} reviewer={reviewer} airwallex={reviewer ? airwallex : null} />;
  // Issue #690: the Activity tab carries the number of events.
  const sections = useMemo(() => [{ id: "review-payment", label: "Payment" }, { id: "review-player", label: "Player" }, { id: "review-activity", label: "Activity", count: review.events.length }], [review.events.length]);
  return (
    <div className="admin-grid plan-review approval-detail">
      {summary}
      <SectionNav items={sections} label="Sections" />
      {needsZone}
      <CardZone title="Payment" id="review-payment" titleHidden>{paymentCards}</CardZone>
      <CardZone title="Player" id="review-player" titleHidden>{playerCards}</CardZone>
      <div id="review-activity">{activity}</div>
    </div>
  );
}

/** Issue #543: who may act on the payments, as the summary's one-line note for everyone else. */
export const FUNDS_REVIEWERS_NOTE = "Only the Head of Ops or Lore (funds reviewers) can check proofs, record payments and tick Funds received.";

/** Issue #543: the details row of the v2 summary card: the reference, the package and windows, the player's email and the payer's WhatsApp number. Issue #656: the offer expiry and the amount due are the key facts above it. */
export function planDetails(review: Pick<PlanReview, "reference" | "package" | "windows" | "playerEmail" | "payer">): RecordField[] {
  const phone = review.payer.whatsapp;
  return [
    { label: "Registration ID", value: review.reference, icon: "tag", figure: true },
    { label: "Package", value: [review.package, review.windows].filter(Boolean).join(" · "), icon: "map-pin" },
    { label: "Email", value: review.playerEmail ? <a href={`mailto:${review.playerEmail}`}>{review.playerEmail}</a> : "", icon: "mail" },
    { label: review.payer.separate ? "Payer WhatsApp" : "WhatsApp", value: phone ? <a href={`tel:${phone.replace(/[^\d+]/g, "")}`}><span className="fxp-figure">{phone}</span></a> : "", icon: "whatsapp" },
  ];
}

/**
 * Issue #656: the two facts the summary leads with, each shown once on the page: what is due and when the offer expires. Issue #694: once the funds are in, the first tile says "Paid in
 * full" with the price, or, for a Deposit or Split plan whose second payment is not recorded, the amount still due (`amountLabel` names the tile before that). The expiry shows the time
 * zone as its own line.
 */
export function keyFacts(review: Pick<PlanReview, "fundsReceivedAt" | "clubOutreachStartedAt" | "amountDue" | "amountStillDue" | "price" | "second" | "offerDeadlineText" | "offerZone" | "offerExpiresOn">): RecordField[] {
  const rest = review.fundsReceivedAt && review.second && !review.second.recorded ? review.second : null;
  const due: RecordField = review.clubOutreachStartedAt ? { label: "Paid in full", value: review.price }
    : rest ? { label: "Amount still due", value: rest.amount, hint: rest.dueOn ? `Due ${longDate(rest.dueOn)}` : undefined }
    : { label: amountLabel(review), value: review.amountStillDue ? <>{review.amountDue}<span className="muted"> · {review.amountStillDue} still due</span></> : review.amountDue };
  const text = review.offerDeadlineText, zone = review.offerZone, timed = !!text && !!zone && text.endsWith(` ${zone}`);
  return [due, { label: "Offer expiry", value: timed ? text.slice(0, -zone.length - 1) : text ?? longDate(review.offerExpiresOn), hint: timed ? zone : undefined }];
}

type PlanEvent = PlanReview["events"][number];
type EmailAlertItem = PlanReview["emailAlerts"][number];

/** Issue #188: the player-facing emails not sent and not sent since, at the top of the review. Real failures in the error style; test-environment skips (mail guard, no mailer) muted. */
function EmailAlerts({ alerts }: { alerts: readonly EmailAlertItem[] }) {
  const failed = alerts.filter(alert => !alert.test), skipped = alerts.filter(alert => alert.test);
  const list = (items: readonly EmailAlertItem[]) => (
    <ul className="email-alerts__list">
      {items.map(alert => <li key={`${alert.template}-${alert.recipient}`}><strong>{alert.templateLabel}</strong> to {recipientLabel(alert.recipient)}{alert.address ? ` (${alert.address})` : ""}: {alert.reason}, {when(alert.at)}</li>)}
    </ul>
  );
  if (!alerts.length) return null;
  return (
    <div className="email-alerts" aria-label="Email alerts">
      {failed.length > 0 && <Alert tone="error" title={failed.length === 1 ? "Email not sent" : `${failed.length} emails not sent`}>{list(failed)}<p className="email-alerts__note">This clears when the same email is sent to the same person.</p></Alert>}
      {skipped.length > 0 && <Alert tone="neutral" title="Not sent (test environment)">{list(skipped)}<p className="email-alerts__note">Outside production only test addresses get email. This clears when the same email is sent.</p></Alert>}
    </div>
  );
}
/** Issue #506: the GHL write events read "GHL payment queued", not "Ghl …". */
const eventLabel = (kind: string) => { const text = kind.replaceAll("_", " "); return (text.charAt(0).toUpperCase() + text.slice(1)).replace(/^Ghl\b/, "GHL"); };
/** Issue #344 (PR B): an event's one readable line, when it has one (an automatic Airwallex payment: "USD 2,720.00 received, converted to €2,494.00, ..."). */
const eventSummary = (event: PlanEvent) => typeof event.detail?.summary === "string" ? event.detail.summary : null;

/** The evidence log (UI refresh): newest last as recorded, with search, an event filter and paging like the Players table. The export buttons stay for funds reviewers. */
/**
 * One evidence line: its label and its summary. Issue #448 (R2 §5.1a step 8): an automatic Airwallex payment with a conversion links to that conversion in Airwallex; a line with
 * no conversion (an EUR deposit, EUR entered by hand) has no link.
 */
export function EvidenceEvent({ event, airwallex = null }: { event: PlanEvent; airwallex?: AirwallexWeb | null }) {
  const summary = eventSummary(event), conversion = event.kind === "airwallex_payment" ? airwallexConversionUrl(airwallex, event.detail?.conversionId) : null;
  return <>{<strong>{eventLabel(event.kind)}</strong>}{summary && <p className="muted">{summary}</p>}{conversion && <p><AirwallexLink href={conversion}>{CONVERSION_LINK_TEXT}</AirwallexLink></p>}</>;
}

function EvidenceLog({ id, events, reviewer, airwallex }: { id: string; events: readonly PlanEvent[]; reviewer: boolean; airwallex: AirwallexWeb | null }) {
  const text = useCallback((event: PlanEvent) => `${eventLabel(event.kind)} ${when(event.at)} ${eventSummary(event) ?? ""} ${event.actor ?? ""}`, []);
  const matches = useCallback((event: PlanEvent, filter: string) => event.kind === filter, []);
  const table = useLocalTable(events, { text, matches });
  const kinds = [...new Set(events.map(event => event.kind))].sort();
  return (
    <Card className="users-table-card">
      {/* Issue #543: the bottom card is the Activity history (the evidence log), with its count. */}
      <CardHeader title="Activity history" count={events.length}>
        {reviewer && <><a className={buttonClass({ variant: "secondary", size: "small" })} href={`/api/approvals/${encodeURIComponent(id)}/evidence?format=csv`}>Export CSV</a><a className={buttonClass({ variant: "clear", size: "small" })} href={`/api/approvals/${encodeURIComponent(id)}/evidence?format=json`}>Export JSON</a></>}
      </CardHeader>
      <RecordDataTable label="Evidence log" columns={[
        { key: "event", header: "Event", render: (event: PlanEvent) => <EvidenceEvent event={event} airwallex={airwallex} /> },
        { key: "by", header: "By", render: (event: PlanEvent) => event.actor ?? <span className="muted">System</span> },
        { key: "at", header: "When", render: (event: PlanEvent) => when(event.at) },
      ]} rows={table.rows} rowKey={event => `${event.kind}-${event.at}-${events.indexOf(event)}`}
        search={table.search} onSearchChange={table.onSearchChange} searchPlaceholder="Search events"
        filters={<FormField label="Event"><Dropdown name="eventKind" options={[{ value: "", label: "All events" }, ...kinds.map(kind => ({ value: kind, label: eventLabel(kind) }))]} value={table.filter} onChange={table.setFilter} placeholder="All events" /></FormField>}
        activeFilters={table.filter ? 1 : 0} filterLabel="Filter"
        page={table.page} pages={table.pages} total={table.total} onPageChange={table.onPageChange} pageSize={table.pageSize} pageSizeOptions={table.pageSizes} onPageSizeChange={table.onPageSizeChange}
        recordNoun={["event", "events"]} emptyMessage={table.search || table.filter ? "No events match. Clear the search or the filter." : "No events yet."} />
    </Card>
  );
}
