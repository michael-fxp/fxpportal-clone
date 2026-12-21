"use client";
import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { ActionMenu, ActionStack, Alert, Button, ButtonGroup, ButtonGroupItem, Card, CardColumns, CardHeader, CardZone, DatePicker, Disclosure, Dropdown, FactGrid, FormField, Input, MoneyInput, PropertyList, PropertyRow, ReceiptSlip, RecordDataTable, RecordSummary, SectionNav, Select, StatusBadge, TextareaField, buttonClass, focusRegion, useConfirm } from "@fxp/design-system";
import { useLocalTable } from "@/hooks/use-local-table";
import type { ActionMenuEntry, ConfirmOptions, RecordField, StatusTone } from "@fxp/design-system";
import { FORMS, LANDINGS, TARGETS, nextStep, planStart, splitWaits } from "@/lib/approval-review";
import type { FormId, ReviewTarget } from "@/lib/approval-review";
import { PAYMENT_METHODS, RECEIVED_IN, countryName, moneyMinor } from "@/lib/payment-plan";
import { CARD_DECLINE_NOTE_MAX, CARD_DECLINE_REASONS, cardDeclineSentence } from "@/lib/card-decline";
import type { CardDeclineReason } from "@/lib/card-decline";
import { longDate, longDateTime, longDay } from "@/lib/dates";
import { STAFF_LOCK_LINE } from "@/lib/opportunities";
import { ONBOARDING_OVERDUE, STAFF_ONBOARDING_BODY } from "@/lib/onboard-by";
import type { PlanReview, ProofSender } from "@/server/payment-flow";
import type { RegistrationStatus } from "@/lib/player-approvals";
import { journeyProgress } from "@/lib/onboarding-progress";
import { PathwayChip } from "./pathway-chip";
import { OfferTimeFields } from "./letter-setup-section";
import { emptySetup } from "@/lib/payment-plan";
import { PendingApproval, PlanChangeCard, decisionResult } from "./plan-change-card";
import type { PlanChangeAnswer, PlanChangeState } from "./plan-change-card";
import type { PriceRow } from "@/lib/price-book";

/** A locked FX rate as the approval page shows it: 2 decimals (0.839337 reads 0.84). The stored rate keeps its full precision. */
export const rateLabel = (rate: string) => { const value = Number(rate); return Number.isFinite(value) ? value.toFixed(2) : rate; };

/** Issue #442: the payment plan total reads "Amount due now" until the first funds are received; then it names what was paid, never a sum still owed. */
export const amountLabel = (review: Pick<PlanReview, "fundsReceivedAt" | "clubOutreachStartedAt">) =>
  review.clubOutreachStartedAt ? "Paid in full" : review.fundsReceivedAt ? "First payment received" : "Amount due now";
import type { PlanChangeApprovalView, PlanVersionView } from "@/server/plan-change";
import { recipientLabel } from "@/lib/email-alerts";
import { STAFF_NO_INVOICE_OFF, STAFF_NO_INVOICE_ON, parentInviteLine } from "@/lib/invoice";
import { AirwallexLink, PaymentTaskList } from "./payment-task-list";
import { CONVERSION_LINK_TEXT, airwallexConversionUrl } from "@/lib/airwallex-links";
import { RESOLVE_GHL_CONFIRM } from "@/lib/ghl-payment-write";
import type { AirwallexWeb } from "@/lib/airwallex-links";
import { AdjustDueCard } from "./adjust-due-card";

const TONE: Record<string, StatusTone> = { awaiting_payment: "neutral", proof_uploaded: "warning", card_requested: "info", card_link_sent: "info", funds_received: "success", rejected: "neutral" };
/** Where an action's result shows: under the button group that caused it. */
type Spot = "adjustDue" | "planChange" | "welcomePack" | "goalsReview" | "activation" | "welcome" | "expiry" | "second" | "split" | "card" | "cardLink" | "proof" | "record" | "funds" | "login" | "invite" | "planApproval" | "invoice" | "dueDate" | "ghl";
/** The first control of an opened form: where focus goes when a button opens it. */
const FIRST_FIELD = "input:not([type=hidden]):not([disabled]), textarea:not([disabled]), select:not([disabled]), button[role=combobox]:not([disabled])";
/** The sections the page navigation links to (one constant, so the nav does not rebind its scroll listeners on every render). */
const SECTIONS = [{ id: "review-payment", label: "Payment" }, { id: "review-player", label: "Player" }, { id: "review-activity", label: "Activity" }] as const;
const when = (iso: string | null) => iso ? longDateTime(iso) : "Not yet";
/** Issue #691: the question both Invoice cancelled buttons (the card and the card link) ask. */
const INVOICE_CANCELLED_ASK: ConfirmOptions = { title: "Record that you cancelled the unpaid Shopify invoice?", confirmLabel: "Invoice cancelled", tone: "danger" };
/** Issue #363: the save message names the convert task when Revolut money in another currency was recorded. */
const revolutNote = (done: string, revolut: boolean, currency: string) => revolut && currency !== "EUR" ? `${done} A convert task is open: convert it in Revolut, then enter the EUR amount. The tolerance check runs on it.` : done;

/**
 * A new-flow registration at /approvals/[id] (plan 0108): the setup, the split approval, the proofs (Proof checked, Reject proof), Record payment and Funds received, the evidence log
 * and its export. Actions show only for a funds reviewer (Head of Ops, Lore); the server checks the permission on every request. Each action answers the updated review.
 */
/** Issue #285: `invoicing` is the ZOHO_BOOKS_ENABLED switch, read on the server; off, the Invoices card says "Invoicing is off". */
/** Issue #337, PR D: `planChange` (the viewer's price list, the form's start and the plan versions) shows "Change plan" for the closer who onboarded the player or an admin, before payment. */
export function PaymentPlanReview({ initial, invoicing, planChange, readiness, airwallex = null }: { initial: PlanReview; invoicing: boolean; /** Issue #448: the Airwallex web app for the staff links (funds reviewers only; the page passes null to anyone else). */ airwallex?: AirwallexWeb | null; planChange?: { book: readonly PriceRow[]; versions: readonly PlanVersionView[]; approval?: PlanChangeApprovalView | null }; /** Issue #250: the Window readiness card, built on the server for the viewers allowed to see it. */ readiness?: ReactNode }) {
  const [review, setReview] = useState(initial), [message, setMessage] = useState<{ tone: "success" | "warning" | "error"; text: string; at: Spot; row?: string } | null>(null), [busy, setBusy] = useState(false), askConfirm = useConfirm();
  const [invoiceUrl, setInvoiceUrl] = useState(""), [cardReason, setCardReason] = useState<CardDeclineReason | "">(""), [cardNote, setCardNote] = useState("");
  const [expiry, setExpiry] = useState(""), [expiryTime, setExpiryTime] = useState({ offerExpiresTime: initial.offerExpiresTime ?? "", offerZone: initial.offerZone ?? "" }), [second, setSecond] = useState({ amount: "", receivedOn: "" });
  const [reason, setReason] = useState(""), [method, setMethod] = useState(initial.status === "card_link_sent" ? "card" : "bank_transfer"), [amount, setAmount] = useState(""), [receivedOn, setReceivedOn] = useState(""), [order, setOrder] = useState("");
  // Issue #180: the currency each transfer arrived in, defaulting to what the player declared with the waiting proof, else the plan's payment currency (issue #176); the card link
  // form (invoice link and reason). The amount is typed in that currency (its euro value at the locked rate counts), so it is also the amount received for the invoice.
  const declaredOf = (seq: number) => initial.payments.find(payment => payment.seq === seq && payment.uploadedAt && !payment.rejectedAt && !payment.recordedAt)?.declaredCurrency ?? initial.paymentCurrency;
  const [currency, setCurrency] = useState(declaredOf(1)), [secondCurrency, setSecondCurrency] = useState(declaredOf(initial.second?.seq ?? 2));
  // Issue #363: where each bank transfer landed (Airwallex by default). Revolut money in another currency opens a convert task.
  const [receivedIn, setReceivedIn] = useState("airwallex"), [secondReceivedIn, setSecondReceivedIn] = useState("airwallex");
  const [linkUrl, setLinkUrl] = useState(""), [linkReason, setLinkReason] = useState(""), [dueReason, setDueReason] = useState("");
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
  // `row`: the list row the result belongs to (a GHL update), so it shows under that row.
  async function act(body: Record<string, unknown>, done: string, at: Spot, row?: string) {
    setBusy(true); setMessage(null);
    try {
      const response = await fetch(`/api/approvals/${encodeURIComponent(review.id)}/plan`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({})) as { review?: PlanReview; error?: string; ghlMessage?: string; ghlFailed?: boolean };
      const short = (data as { shortOfQuote?: string; quote?: string }).shortOfQuote;
      if (response.ok && data.review) {
        // Issue #506: Retry GHL update answers with its real result.
        if (data.ghlMessage) { setReview(data.review); setMessage({ tone: data.ghlFailed ? "error" : "success", text: data.ghlMessage, at, row }); return; }
        setReview(data.review); setMessage({ tone: "success", text: short ? `${done} It is ${short} short of the locked quote of ${(data as { quote?: string }).quote}; the rest stays due.` : done, at }); setReason(""); setCardReason("");
        if (data.review.status === "card_link_sent") { setMethod("card"); setCurrency("EUR"); }
        if (at === "cardLink") { setLinkUrl(""); setLinkReason(""); setForm("card-link", false); }
        if (body.action === "issue_card_link") setLanding(LANDINGS.cardLink);
        if (at === "dueDate") setDueReason("");
      }
      else setMessage({ tone: "error", text: data.error || "The change could not be saved. Try again.", at, row });
    } catch { setMessage({ tone: "error", text: "We could not reach the server. Try again.", at, row }); }
    finally { setBusy(false); }
  }
  // Issue #200: an admin clears "Needs Jaden's review" once the opening written for an "Other" struggle is checked.
  async function clearGoalsReview() {
    setBusy(true); setMessage(null);
    try {
      const response = await fetch(`/api/approvals/${encodeURIComponent(review.id)}/goals-review`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const data = await response.json().catch(() => ({})) as { review?: PlanReview; error?: string; ghlMessage?: string; ghlFailed?: boolean };
      if (response.ok && data.review) { setReview(data.review); setMessage({ tone: "success", text: "Marked as reviewed.", at: "goalsReview" }); }
      else setMessage({ tone: "error", text: data.error || "The review could not be saved. Try again.", at: "goalsReview" });
    } catch { setMessage({ tone: "error", text: "We could not reach the server. Try again.", at: "goalsReview" }); }
    finally { setBusy(false); }
  }
  // Plan 0109, Gap 4: Resend login link (player or parent) and Invite parent. The answer is the updated review; the link itself never reaches the page.
  // Issue #270: Invite parent sends the email and name typed here; Remove parent takes the link away.
  async function login(action: "resend_player" | "resend_parent" | "invite_parent" | "remove_parent") {
    setBusy(true); setMessage(null);
    try {
      const body = action === "invite_parent" ? { action, email: parentEmail, name: parentName } : { action };
      // Issue #656: the invite form has its own spot, so a login result and an invite result never show twice.
      const at: Spot = action === "invite_parent" ? "invite" : "login";
      const response = await fetch(`/api/approvals/${encodeURIComponent(review.id)}/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({})) as { review?: PlanReview; message?: string; error?: string };
      if (data.review) setReview(data.review);
      if (response.ok && action === "invite_parent") { setForm("invite-parent", false); if (!data.review?.login.parent?.canInvite) setLanding(LANDINGS.logins); }
      setMessage(response.ok ? { tone: "success", text: data.message ?? "Sent.", at } : { tone: "error", text: data.error || data.message || "The login link could not be sent. Try again.", at });
    } catch { setMessage({ tone: "error", text: "We could not reach the server. Try again.", at: action === "invite_parent" ? "invite" : "login" }); }
    finally { setBusy(false); }
  }
  // Issue #307: Resend Welcome Pack to the player or the parent (admins). The answer is the updated review.
  async function resendPack(recipient: "player" | "parent") {
    setBusy(true); setMessage(null);
    try {
      const response = await fetch(`/api/approvals/${encodeURIComponent(review.id)}/welcome-pack/resend`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ recipient }) });
      const data = await response.json().catch(() => ({})) as { review?: PlanReview; message?: string; error?: string };
      if (data.review) setReview(data.review);
      setMessage(response.ok ? { tone: "success", text: data.message ?? "Sent.", at: "welcomePack" } : { tone: "error", text: data.error || "The Welcome Pack could not be sent. Try again.", at: "welcomePack" });
    } catch { setMessage({ tone: "error", text: "We could not reach the server. Try again.", at: "welcomePack" }); }
    finally { setBusy(false); }
  }
  const accountStatus = (status: string | null) => status === "invited" ? "Invited, password not set yet" : status === "active" ? "Active" : status === "disabled" ? "Disabled" : "No login yet";
  const rejectable = review.payments.some(payment => payment.uploadedAt && !payment.rejectedAt && !payment.recordedAt);
  // Review round 2, item 2: a recorded part can be voided (a mistyped amount): the first payment only before Funds received, the second at Funds received.
  const voidable = (payment: PlanReview["payments"][number]) => !!payment.recordedAt && !payment.rejectedAt
    && (payment.seq === 1 ? ["proof_uploaded", "card_link_sent"].includes(review.status) : review.status === "funds_received");
  const anyVoidable = review.payments.some(voidable);
  async function newExpiry() {
    setBusy(true); setMessage(null);
    try {
      const response = await fetch(`/api/approvals/${encodeURIComponent(review.id)}/expiry`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ offerExpiresOn: expiry, ...expiryTime }) });
      const data = await response.json().catch(() => ({})) as { offerExpiresOn?: string; error?: string };
      // The server accepts only a date today or later, so the offer is open again (the next action and the expiry row follow).
      if (response.ok && data.offerExpiresOn) { setReview({ ...review, offerExpired: false, offerExpiresOn: data.offerExpiresOn, offerDeadlineText: null, offerExpiresTime: expiryTime.offerExpiresTime || null, offerZone: expiryTime.offerZone || null }); setExpiry(""); setForm("expiry", false); setMessage({ tone: "success", text: "New expiry date saved. The player's payment screen is open until then.", at: "expiry" }); }
      else setMessage({ tone: "error", text: data.error || "The new date could not be saved. Try again.", at: "expiry" });
    } catch { setMessage({ tone: "error", text: "We could not reach the server. Try again.", at: "expiry" }); }
    finally { setBusy(false); }
  }
  // Issue #656: the plan table keeps the terms and drops what the summary already shows (package and windows, offer expiry, registration ID, amount due, the payer's phone).
  const separatePayer = review.payer.separate;
  const setup = [
    { label: "Payment option", value: review.split?.schedule.length ? "Custom" : review.paymentOption === "split" ? (review.paidInFull ? "Split, player paid in full" : "Split") : "Full" },
    // Issue #174: the agreed price is the price (no standard price or saving); the Price Book list it came from, and whether the closer overrode it.
    ...(review.price !== review.amountDue ? [{ label: "Price", value: review.price, figure: true }] : []),
    ...(review.standardPrice !== review.price ? [{ label: "Full price", value: review.standardPrice, figure: true }] : []),
    ...(review.priceList ? [{ label: "Price list", value: `${review.priceList}${review.priceOverride ? " · custom amount, needs approval" : ""}` }] : []),
    ...(review.split?.schedule.length ? review.split.schedule.map(item => ({ label: `Instalment ${item.seq}`, value: `${item.amount} by ${longDate(item.dueOn)}` }))
      : review.split ? [{ label: "First amount", value: review.split.first, figure: true }, { label: "Second amount", value: `${review.split.dueText}${review.duePickedBy ? ` (date picked by ${review.duePickedBy})` : ""}` }] : []),
    // Issue #185: the player's one reopen request and the reopen it led to.
    ...(review.reopenRequestedAt ? [{ label: "Reopen", value: `Reopen requested at ${when(review.reopenRequestedAt)}${review.reopenedAt ? `. Reopened at ${when(review.reopenedAt)} (player request)` : ""}` }] : []),
    { label: "Country", value: countryName(review.country) }, { label: "Settlement currency", value: review.settlementCurrency },
    { label: "Locked rates", value: review.lockedRates.length ? `${review.lockedRates.map(rate => `${rateLabel(rate.rate)} ${rate.currency}${rate.fixed ? " (fixed price)" : ""}`).join(", ")} per EUR${review.ratesLockedAt ? ` (${when(review.ratesLockedAt)}${review.ratesSource === "airwallex" ? ", Airwallex" : ""})` : ""}` : "EUR only" },
    ...(separatePayer ? [{ label: "Payer", value: `${review.payer.name} · ${review.payer.email}` }] : []),
    // Issue #186: the date the plan became fully paid (stored as `club_outreach_started_at`). Issue #391 (R2): outreach starts once the CV and video are approved, so the row says "Fully paid".
    ...(review.clubOutreachStartedAt ? [{ label: "Fully paid", value: `Fully paid ${when(review.clubOutreachStartedAt)}` }] : []),
    { label: "Letter and account", value: when(review.activatedAt) }, { label: "Terms accepted", value: review.termsAcceptedAt ? `${when(review.termsAcceptedAt)} (${review.termsVersion})${review.termsAcceptedBy ? ` by ${review.termsAcceptedBy}` : ""}` : "Not yet" },
  ];
  const recordable = reviewer && ["proof_uploaded", "card_link_sent"].includes(review.status);
  const termsSummary = [setup[0].value, review.settlementCurrency, review.termsAcceptedAt ? `Terms accepted ${longDay(review.termsAcceptedAt)}` : "Terms not accepted yet"].join(" · ");
  // Issue #180: the locked quote of what is due now in the chosen currency, and whether the amount typed is below it (staff can still record it).
  const quoteOf = (seq: 1 | 2, code: string) => review.quotes.find(quote => quote.seq === seq && quote.currency === code);
  const currencies = (seq: 1 | 2) => review.quotes.filter(quote => quote.seq === seq).map(quote => quote.currency);
  const shortfall = (seq: 1 | 2, code: string, typed: string) => {
    const quote = quoteOf(seq, code), minor = Math.round(Number(typed) * 100);
    return quote && typed && Number.isFinite(minor) && minor > 0 && minor < quote.amountMinor ? moneyMinor(quote.amountMinor - minor, code) : null;
  };
  // Issue #344: the amount typed (in EUR at the locked quote's ratio for another currency) is within the tolerance of what is still due, but not exact: recording it accepts it.
  const withinTolerance = (seq: 1 | 2, code: string, typed: string) => {
    const remaining = review.remaining.find(item => item.seq === seq), left = remaining?.eurMinor, quote = quoteOf(seq, code), minor = Math.round(Number(typed) * 100);
    if (!quote || !left || !typed || !Number.isFinite(minor) || minor <= 0 || quote.amountMinor <= 0) return false;
    const eur = code === "EUR" ? minor : Math.round(minor * left / quote.amountMinor);
    return eur !== left && Math.abs(eur - left) <= (remaining?.toleranceMinor ?? 0);
  };
  const quoteLine = (seq: 1 | 2, code: string, typed: string) => {
    const quote = quoteOf(seq, code), short = shortfall(seq, code, typed);
    return <>
      {quote && <p className="muted">Locked quote for what is due now: <strong className="fxp-figure">{quote.text}</strong>{code !== "EUR" ? " (at the rate locked on the offer)" : ""}.</p>}
      {short && <Alert tone="warning" title="Below the locked quote">This is {short} short of the quote in {code}. You can still record it; the rest stays due.</Alert>}
    </>;
  };
  const firstCurrency = method === "card" ? "EUR" : currency;
  const goalsCard = <>
        {/* Issue #198: the goal, target regions and struggles confirmed on the call. Staff only: the player never sees the struggles. */}
        {review.goals && (
          <Card className="plan-goals">
            <div className="plan-review__head"><h2>Goal and struggles</h2>{review.goals.needsReview && <StatusBadge tone="warning">Needs Jaden&apos;s review</StatusBadge>}</div>
            <PropertyList aria-label="Goal and struggles" labelWidth={160}>
              <PropertyRow label="The move">{review.goals.move}</PropertyRow>
              <PropertyRow label="What it's for">{review.goals.purposes.join(" · ")}</PropertyRow>
              <PropertyRow label="Target regions">{review.goals.regions.join(" · ")}</PropertyRow>
              <PropertyRow label="Struggles">{review.goals.struggles.length ? review.goals.struggles.join(" · ") : "None given"}</PropertyRow>
              {/* Issue #200: the closer's lines for an "Other" struggle and the letter opening as saved (what the letter prints). */}
              {review.goals.otherLines && <PropertyRow label="Their struggle, in the letter">{`Problem: ${review.goals.otherLines.problemLine}. Fix (group ${review.goals.otherLines.fixGroup}): ${review.goals.otherLines.fixLine}.`}</PropertyRow>}
              {review.goals.opening && <PropertyRow label="Letter opening">{review.goals.opening}</PropertyRow>}
            </PropertyList>
            {review.canClearReview && (
              <ActionStack notice={notice("goalsReview")}>
                <Button variant="secondary" type="button" disabled={busy} onClick={() => void clearGoalsReview()}>Mark as reviewed</Button>
              </ActionStack>
            )}
          </Card>
        )}
  </>;
  const pathwayCard = <>
        {/* Issue #223: the Pathway section the closer saved, with the letter version and the list prices the server froze. */}
        {review.pathway && (
          <Card className="plan-goals">
            <div className="plan-review__head"><h2>Pathway</h2><StatusBadge tone={review.pathway.version === "Full" ? "neutral" : "success"}>{review.pathway.version}</StatusBadge></div>
            <PropertyList aria-label="Pathway" labelWidth={160}>
              <PropertyRow label="Verbal commitment">{review.pathway.commitment}</PropertyRow>
              <PropertyRow label="Proven spender">{review.pathway.provenSpender ? "Yes" : "No"}</PropertyRow>
              <PropertyRow label="Window 1">{review.pathway.window1}</PropertyRow>
              <PropertyRow label="Window 2">{review.pathway.window2}</PropertyRow>
              <PropertyRow label="List prices">{[review.pathway.oneWindowMinor !== null ? `One Window ${moneyMinor(review.pathway.oneWindowMinor, "EUR")}` : "", review.pathway.twoWindowMinor !== null ? `Two Window ${moneyMinor(review.pathway.twoWindowMinor, "EUR")}` : ""].filter(Boolean).join(" · ") || "Not saved"}</PropertyRow>
            </PropertyList>
          </Card>
        )}
  </>;
  const activationCard = <>
        {review.activationFailedAt && (
          <Card>
            {/* Issue #359: a letter held for a missing amount names it (no "€NaN" email goes out). */}
            {review.letterPriceMissing ? <Alert tone="error" title="Letter not sent: price missing">{review.letterPriceMissing}</Alert> : <Alert tone="warning" title="Setup not sent">The account, letter or set-password email could not be sent after several tries ({when(review.activationFailedAt)}). Check the email address and the mail service, then retry.</Alert>}
            {reviewer && <ActionStack notice={notice("activation")}><Button variant="secondary" disabled={busy} onClick={() => void act({ action: "retry_activation" }, "Setup emails retried. Steps already sent are not repeated; the scheduled job keeps trying the rest.", "activation")}>Retry setup emails</Button></ActionStack>}
          </Card>
        )}
  </>;
  const welcomeCard = <>
        {review.welcomeFailedAt && (
          <Card>
            <Alert tone="warning" title="Welcome not sent">The You&apos;re in email or the WhatsApp request could not be sent after several tries ({when(review.welcomeFailedAt)}). Check the email address and the mail service, then retry.</Alert>
            {reviewer && <ActionStack notice={notice("welcome")}><Button variant="secondary" disabled={busy} onClick={() => void act({ action: "retry_welcome" }, "Welcome retried. Steps already sent are not repeated; the scheduled job keeps trying the rest.", "welcome")}>Retry welcome</Button></ActionStack>}
          </Card>
        )}
  </>;
  const welcomePackCard = <>
        {/* Issue #307: the Welcome Pack sends, the warning when one went without it, and Resend (admins, after Funds received). */}
        {(review.welcomePack.sends.length > 0 || review.welcomePack.canResend) && (
          <Card className="plan-welcome-pack">
            <h2>Welcome Pack</h2>
            {review.welcomePack.sends.length > 0 && (
              <PropertyList aria-label="Welcome Pack sends" labelWidth={160}>
                {review.welcomePack.sends.map((send, index) => (
                  <PropertyRow key={index} label={`${send.recipient === "parent" ? "Parent" : "Player"} · ${send.kind === "resend" ? "resend" : send.kind === "parent_invite" ? "parent invite" : "welcome"}`}>
                    {send.status === "attached" ? `Attached${send.versionLabel ? ` (version ${send.versionLabel})` : ""}` : "Not attached"} · {when(send.sentAt)}
                  </PropertyRow>
                ))}
              </PropertyList>
            )}
            {review.welcomePack.missing && <Alert tone="warning" title="Welcome Pack not attached">{review.welcomePack.noVersion ? "No Welcome Pack is uploaded, so the welcome email went without it. Upload a version in Settings, then resend it." : "The welcome email went without the Welcome Pack. Resend it below."}</Alert>}
            {review.welcomePack.canResend && (
              <ActionStack notice={notice("welcomePack")}>
                <ButtonGroup label="Resend Welcome Pack">
                  <ButtonGroupItem disabled={busy} onClick={() => void resendPack("player")}>Resend Welcome Pack to the player</ButtonGroupItem>
                  {review.welcomePack.parent && <ButtonGroupItem disabled={busy} onClick={() => void resendPack("parent")}>Resend Welcome Pack to the parent</ButtonGroupItem>}
                </ButtonGroup>
              </ActionStack>
            )}
          </Card>
        )}
  </>;
  const cardCard = <>
        {review.card && (
          <Card className="card-review" id={TARGETS.card.anchor}>
            <div className="plan-review__head"><h2>Card request</h2><StatusBadge tone={review.card.open ? "info" : "neutral"}>{review.card.open ? review.statusLabel : "Closed"}</StatusBadge></div>
            <PropertyList aria-label="Card request" labelWidth={160}>
              <PropertyRow label="Reason">{review.card.reasonLabel}{review.card.otherText ? `: ${review.card.otherText}` : ""}</PropertyRow>
              <PropertyRow label="Requested">{when(review.card.requestedAt)}</PropertyRow>
              <PropertyRow label="Ticked">Terms of Service and card price {review.card.tickTerms ? "yes" : "no"} · cardholder {review.card.tickCardholder ? "yes" : "no"}{review.paidInFullCard ? " · switched to pay in full at the standard price" : ""}</PropertyRow>
              {review.card.firstActionAt && <PropertyRow label="First action">{when(review.card.firstActionAt)}{review.card.action ? ` · last: ${review.card.action.replaceAll("_", " ")}` : ""}</PropertyRow>}
              {review.card.declineReason && <PropertyRow label="Declined">{review.card.declineReason}</PropertyRow>}
              {review.card.invoiceUrl && <PropertyRow label="Shopify invoice">Sent {when(review.card.invoiceSentAt)}: <a href={review.card.invoiceUrl} target="_blank" rel="noopener noreferrer">open the invoice</a>{review.card.invoiceCancelledAt ? ` · cancelled ${when(review.card.invoiceCancelledAt)}` : ""}</PropertyRow>}
              {!review.card.open && <PropertyRow label="Closed">{when(review.card.closedAt)}</PropertyRow>}
            </PropertyList>
            {reviewer && review.card.open && review.status === "card_requested" && (
              <div className="fxp-stack card-review__actions">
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
                <ActionStack notice={notice("card")}>
                  <ButtonGroup label="Card request actions">
                    <ButtonGroupItem disabled={busy || !invoiceUrl.trim()} onClick={() => void act({ action: "approve_card", invoiceUrl }, "Approved. The player sees the card payment link.", "card")}>Approve</ButtonGroupItem>
                    <ButtonGroupItem disabled={busy || !cardReason} onClick={() => void act({ action: "decline_card", reason: cardReason, ...(cardNote.trim() ? { note: cardNote } : {}) }, "Declined. The player was told why and pays by bank transfer.", "card")}>Decline</ButtonGroupItem>
                    <ButtonGroupItem disabled={busy} onClick={() => void act({ action: "contact_first" }, "Marked as contacted. The request stays open.", "card")}>Contact first</ButtonGroupItem>
                    <ButtonGroupItem disabled={busy} onClick={() => void act({ action: "return_to_bank" }, "Returned to bank transfer.", "card")}>Return to bank transfer</ButtonGroupItem>
                  </ButtonGroup>
                </ActionStack>
              </div>
            )}
            {reviewer && review.card.open && review.status === "card_link_sent" && (
              <ActionStack notice={notice("card")}>
                <ButtonGroup label="Card link actions">
                  {!review.card.invoiceCancelledAt && <ButtonGroupItem disabled={busy} onClick={async () => { if (await askConfirm(INVOICE_CANCELLED_ASK)) void act({ action: "invoice_cancelled" }, "Invoice cancelled recorded.", "card"); }}>Invoice cancelled</ButtonGroupItem>}
                  <ButtonGroupItem disabled={busy || !review.card.invoiceCancelledAt} onClick={() => void act({ action: "return_to_bank" }, "Returned to bank transfer. The link was removed.", "card")}>Return to bank transfer</ButtonGroupItem>
                </ButtonGroup>
              </ActionStack>
            )}
            {!(reviewer && review.card.open) && notice("card")}
          </Card>
        )}
  </>;
  const cardLinkCard = <>
        {review.cardLinks.length > 0 && (
          <Card className="card-review" id={LANDINGS.cardLink}>
            <div className="plan-review__head"><h2>Card link</h2>{review.cardLinks[0] && <StatusBadge tone={review.cardLinks[0].open ? "info" : "neutral"}>{review.cardLinks[0].open ? (review.cardLinks[0].cancelledAt ? "Invoice cancelled" : "Open") : "Closed"}</StatusBadge>}</div>
            {review.cardLinks.map(link => (
              <PropertyList key={link.id} aria-label="Card link" labelWidth={160}>
                <PropertyRow label="Issued">{when(link.issuedAt)} by {link.issuedBy}</PropertyRow>
                <PropertyRow label="Reason">{link.reason}</PropertyRow>
                <PropertyRow label="Card price">{link.price}, paid in full</PropertyRow>
                <PropertyRow label="Shopify invoice"><a href={link.invoiceUrl} target="_blank" rel="noopener noreferrer">open the invoice</a>{link.cancelledAt ? ` · cancelled ${when(link.cancelledAt)}` : ""}</PropertyRow>
                {link.closedAt && <PropertyRow label="Closed">{when(link.closedAt)}</PropertyRow>}
              </PropertyList>
            ))}
            {reviewer && review.status === "card_link_sent" && review.cardLinks[0]?.open && !review.card?.open && (
              <ActionStack notice={notice("cardLink")}>
                <ButtonGroup label="Card link actions">
                  {!review.cardLinks[0].cancelledAt && <ButtonGroupItem disabled={busy} onClick={async () => { if (await askConfirm(INVOICE_CANCELLED_ASK)) void act({ action: "invoice_cancelled" }, "Invoice cancelled recorded.", "cardLink"); }}>Invoice cancelled</ButtonGroupItem>}
                  <ButtonGroupItem disabled={busy || !review.cardLinks[0].cancelledAt} onClick={() => void act({ action: "return_to_bank" }, "Returned to bank transfer. The link was removed.", "cardLink")}>Return to bank transfer</ButtonGroupItem>
                </ButtonGroup>
              </ActionStack>
            )}
            {!reviewer && notice("cardLink")}
          </Card>
        )}
  </>;
  const splitCard = <>
        {review.split?.custom && (
          <Card id={TARGETS.split.anchor}>
            <h2>{review.priceOverride ? "Custom price approval" : "Split approval"}</h2>
            {review.split.approvedAt ? <p>Approved {when(review.split.approvedAt)}.</p> : review.split.declinedAt ? <p>Declined {when(review.split.declinedAt)}: {review.split.declineReason}</p> : (
              <div className="fxp-stack">
                <p className="muted">{review.priceOverride ? "The closer entered a custom amount or a Custom plan." : "The amounts or the due date are not the default."} The letter, the account and the set-password link go out only after approval.</p>
                {reviewer && <>
                  {/* Issue #506: a Custom plan (a dated schedule) is approved by the funds approver only; a funds reviewer sees it and may decline it. */}
                  {review.split.schedule.length > 0 && !review.approver && <Alert tone="info" title="Funds approver only">Only the funds approver can approve a Custom plan.</Alert>}
                  <FormField label="Reason (for a decline)"><TextareaField bare rows={2} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></FormField>
                  <ActionStack notice={notice("split")}>
                    <ButtonGroup label="Split approval">
                      {(review.split.schedule.length === 0 || review.approver) && <ButtonGroupItem disabled={busy} onClick={() => void act({ action: "approve_split" }, "Split approved. The letter and the set-password link are on their way.", "split")}>Approve split</ButtonGroupItem>}
                      <ButtonGroupItem disabled={busy || !reason.trim()} onClick={() => void act({ action: "decline_split", reason }, "Split declined. The registration is on hold.", "split")}>Decline</ButtonGroupItem>
                    </ButtonGroup>
                  </ActionStack>
                </>}
              </div>
            )}
            {(review.split.approvedAt || review.split.declinedAt) && notice("split")}
          </Card>
        )}
  </>;
  const loginButtons = review.login.player.canResend || review.login.parent?.canResend || review.login.parent?.canRemove;
  const loginsCard = <>
        <Card id={LANDINGS.logins}>
          <h2>Logins</h2>
          <PropertyList aria-label="Logins" labelWidth={160}>
            <PropertyRow label="Player">{accountStatus(review.login.player.status)}</PropertyRow>
            {review.login.parent && <PropertyRow label="Parent">{review.login.parent.email ? `${review.login.parent.email} · ` : ""}{review.login.parent.linked ? accountStatus(review.login.parent.status) : "Not linked"}</PropertyRow>}
          </PropertyList>
          {review.login.parent?.flag && <Alert tone="warning" title="Parent not linked">{review.login.parent.flag}</Alert>}
          {loginButtons ? (
            <ActionStack notice={notice("login")}>
              <ButtonGroup label="Login actions">
                {review.login.player.canResend && <ButtonGroupItem disabled={busy} onClick={() => void login("resend_player")}>Resend login link</ButtonGroupItem>}
                {review.login.parent?.canResend && <ButtonGroupItem disabled={busy} onClick={() => void login("resend_parent")}>Resend parent login link</ButtonGroupItem>}
                {review.login.parent?.canRemove && <ButtonGroupItem disabled={busy} onClick={async () => { if (await askConfirm({ title: "Remove this parent?", body: "They stop seeing this player at once. Their login stays for any other child.", confirmLabel: "Remove parent", tone: "danger" })) void login("remove_parent"); }}>Remove parent</ButtonGroupItem>}
              </ButtonGroup>
            </ActionStack>
          ) : notice("login")}
          {/* A successful invite links the parent, so the row goes: its result stays here instead. */}
          {review.login.parent?.canInvite ? (
            <Disclosure title="Invite parent" summary="Give a parent their own login" {...formProps("invite-parent")} notice={openForms.has("invite-parent") ? undefined : notice("invite")}>
              <form className="fxp-stack" aria-label="Invite parent" onSubmit={event => { event.preventDefault(); void login("invite_parent"); }}>
                <FormField label="Parent email" required><Input name="parentEmail" type="email" value={parentEmail} onChange={event => setParentEmail(event.target.value)} autoComplete="off" /></FormField>
                <FormField label="Parent name"><Input name="parentName" value={parentName} onChange={event => setParentName(event.target.value)} autoComplete="off" /></FormField>
                <p className="muted">{parentInviteLine(invoicing)}</p>
                <ActionStack notice={notice("invite")}><Button type="submit" variant="secondary" disabled={busy || !parentEmail.trim()}>Invite parent</Button></ActionStack>
              </form>
            </Disclosure>
          ) : notice("invite")}
        </Card>
  </>;
  const proofsCard = <>
        <Card id={TARGETS.proofs.anchor}>
          {/* Issue #656: with nothing to review the title and its one line share a row; the card opens up when a proof or a payment comes in. */}
          <div className="plan-review__head"><h2>Proofs and payments</h2>{review.payments.length === 0 && <span className="muted">No proof of payment yet.</span>}</div>
          <div className="fxp-stack">
            {review.payments.map(payment => (
              <div key={payment.id} className="plan-review__payment">
                <p><strong>{payment.seq === 1 ? "First payment" : review.split?.schedule.length ? `Instalment ${payment.seq}` : "Second payment"}</strong>{payment.uploadedAt ? ` · proof uploaded ${when(payment.uploadedAt)}` : ""}{payment.voidedAt ? ` · voided: ${payment.voidReason}` : payment.rejectedAt ? ` · rejected: ${payment.rejectReason}` : ""}{payment.checkedAt && !payment.rejectedAt ? ` · checked ${when(payment.checkedAt)}` : ""}</p>
                {payment.declared && <p className="muted">{proofSenderLabel(payment.sentBy)} ticked they sent {payment.declared} ({payment.declaredCurrency})</p>}
                {payment.recordedAt && <p className="muted">{payment.methodLabel} · {payment.received ? `${payment.received} (${payment.amount}${payment.paidRate ? " at the locked rate" : ""})` : payment.amount} received {payment.receivedOn ? longDate(payment.receivedOn) : ""}{payment.shopifyOrder ? ` · Shopify order ${payment.shopifyOrder}` : ""}</p>}
                {reviewer && payment.writtenOff && <p className="muted">{payment.writtenOff} written off: accepted as paid in full within the tolerance. Book it as a write-off in Zoho.</p>}
                {reviewer && voidable(payment) && (
                  <ButtonGroup label="Recorded part actions">
                    <ButtonGroupItem disabled={busy || !reason.trim()} onClick={async () => { if (await askConfirm({ title: `Void the recorded ${payment.amount ?? "amount"}?`, body: "It stops counting; record the right amount after.", confirmLabel: "Void recorded part", tone: "danger" })) void act({ action: "void_payment", paymentId: payment.id, reason }, "Recorded part voided. Record the right amount.", "proof"); }}>Void recorded part</ButtonGroupItem>
                  </ButtonGroup>
                )}
                {reviewer && payment.uploadedAt && !payment.rejectedAt && (
                  <ButtonGroup label="Proof actions">
                    <ButtonGroupItem onClick={() => window.open(`/api/approvals/${encodeURIComponent(review.id)}/plan/proof/${encodeURIComponent(payment.id)}`, "_blank", "noopener")}>Open proof</ButtonGroupItem>
                    {!payment.checkedAt && <ButtonGroupItem disabled={busy} onClick={() => void act({ action: "proof_checked", paymentId: payment.id }, "Proof checked.", "proof")}>Proof checked</ButtonGroupItem>}
                    {!payment.recordedAt && <ButtonGroupItem disabled={busy || !reason.trim()} onClick={() => void act({ action: "reject_proof", paymentId: payment.id, reason }, rejectedNotice(payment.sentBy), "proof")}>Reject proof</ButtonGroupItem>}
                  </ButtonGroup>
                )}
              </div>
            ))}
            {reviewer && (rejectable || anyVoidable) && <FormField label="Reason (to reject a proof or void a recorded part)" help="The player reads a proof rejection, and so does the parent who sent it. A void reason stays in the evidence log."><TextareaField bare rows={2} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></FormField>}
            {notice("proof")}
          </div>
          {recordable && (
            <form className="fxp-stack plan-review__section" aria-label="Record payment" onSubmit={event => { event.preventDefault(); void act({ action: "record_payment", seq: 1, method, amount, currency: firstCurrency, receivedOn, ...(method === "card" ? { shopifyOrder: order } : { receivedIn }) }, revolutNote("Payment recorded.", method !== "card" && receivedIn === "revolut", firstCurrency), "record"); }}>
              <h3>Record payment</h3>
              <p className="muted">Check the bank (or Shopify) for the registration ID above first. Enter the amount that arrived, in the currency it arrived in.</p>
              <div className="wizard-grid">
                <FormField label="Method"><Dropdown name="method" options={PAYMENT_METHODS} value={method} onChange={setMethod} /></FormField>
                {method !== "card" && <FormField label="Received in"><Dropdown name="receivedIn" options={RECEIVED_IN} value={receivedIn} onChange={setReceivedIn} /></FormField>}
                <FormField label="Amount received"><MoneyInput name="amount" currency={firstCurrency} currencies={method === "card" ? undefined : currencies(1)} onCurrencyChange={setCurrency} value={amount} onChange={setAmount} /></FormField>
                <FormField label="Date received"><DatePicker name="receivedOn" value={receivedOn} onChange={setReceivedOn} /></FormField>
                {method === "card" && <FormField label="Shopify order number"><Input name="shopifyOrder" value={order} onChange={event => setOrder(event.target.value)} /></FormField>}
              </div>
              {quoteLine(1, firstCurrency, amount)}
              <ActionStack notice={notice("record")}><Button type="submit" variant="secondary" disabled={busy}>Record payment</Button></ActionStack>
            </form>
          )}
          {recordable && (
            <div className="fxp-stack plan-review__section" id={TARGETS.funds.anchor}>
              <h3>Funds received</h3>
              {/* Issue #344: within the tolerance either way the payment counts as paid in full ("Accept as paid in full", logged as FX variance); more than it short stays blocked and a task is open. */}
              {/* Issue #452: Revolut money in another currency waits for its EUR amount; the convert task runs the tolerance check (and ticks Funds received when accepted). */}
              {review.revolutPending && <Alert tone="info" title="Waiting for the EUR amount">Revolut money in another currency is recorded at the locked rate for now. Enter the EUR amount on its convert task below: the tolerance check runs on it, and Funds received waits for it.</Alert>}
              {review.acceptAsPaid && <Alert tone="info" title="Within the tolerance">{review.amountStillDue ? `${review.amountStillDue} short` : "A little over"}, within the {review.tolerance} tolerance. Accept it as paid in full; the difference is logged as FX variance.</Alert>}
              {review.amountStillDue && !review.acceptAsPaid && !review.revolutPending && <Alert tone="warning" title="Short transfer">{review.amountStillDue} is still due, more than the {review.tolerance} tolerance. The player and the payer were emailed the balance. Funds received stays blocked until it arrives{review.approver ? ", or override it in the payment task below" : ", or the funds approver overrides it"}.</Alert>}
              <ActionStack notice={notice("funds")}><Button disabled={busy || !review.canFundsReceived} onClick={async () => { if (await askConfirm({ title: `${review.acceptAsPaid ? "Accept as paid in full and tick Funds received" : "Tick Funds received"}?`, body: `The player gets "You're in" and the Welcome Pack.`, confirmLabel: review.acceptAsPaid ? "Accept as paid in full" : "Funds received" })) void act({ action: "funds_received" }, review.acceptAsPaid ? "Accepted as paid in full. Funds received: the player is in." : "Funds received. The player is in.", "funds"); }}>{review.acceptAsPaid ? "Accept as paid in full" : "Funds received"}</Button></ActionStack>
            </div>
          )}
          {!recordable && notice("record")}{!recordable && notice("funds")}
        </Card>
  </>;
  const secondCard = <>
        {review.second && (
          <Card id={TARGETS.second.anchor}>
            <h2>{review.second.title}</h2>
            <div className="fxp-stack">
              <p>{review.second.amount} due {review.second.dueOn ? longDate(review.second.dueOn) : "28 days after the first funds"}{review.second.recorded ? " · recorded" : ""}</p>
              {/* Issue #186: overdue from the day after the due date until recorded in full (the 4-day flag below is separate). Opportunity requests lock while this is true (#264). */}
              {review.secondOverdue && <Alert tone="error" title="Second payment overdue">The due date has passed and the second payment is not recorded in full.</Alert>}
              {/* Issue #264: the same rule locks the player's opportunity requests (`requestLock`). */}
              {review.secondOverdue && <Alert tone="error" title={STAFF_LOCK_LINE}>The player cannot send opportunity requests until this payment is recorded in full.</Alert>}
              {review.dueDateRequest && (
                <div className="fxp-stack" aria-label="Date change request">
                  <h3>Date change request</h3>
                  <PropertyList aria-label="Date change request">
                    <PropertyRow label="Requested date">{longDate(review.dueDateRequest.requestedOn)}</PropertyRow>
                    {review.dueDateRequest.currentOn && <PropertyRow label="Due date then">{longDate(review.dueDateRequest.currentOn)}</PropertyRow>}
                    <PropertyRow label="Reason">{review.dueDateRequest.reason}</PropertyRow>
                    <PropertyRow label="Requested">{when(review.dueDateRequest.requestedAt)}</PropertyRow>
                    <PropertyRow label="Status">{review.dueDateRequest.status === "open" ? "Waiting for a decision" : `${review.dueDateRequest.status === "approved" ? "Approved" : "Declined"} ${when(review.dueDateRequest.actedAt)}`}</PropertyRow>
                    {review.dueDateRequest.declineReason && <PropertyRow label="Declined">{review.dueDateRequest.declineReason}</PropertyRow>}
                  </PropertyList>
                  {review.canActDueDate && <>
                    <FormField label="Reason (for a decline)" help="The player reads this."><TextareaField bare rows={2} maxLength={1000} value={dueReason} onChange={event => setDueReason(event.target.value)} /></FormField>
                    <ActionStack notice={notice("dueDate")}>
                      <ButtonGroup label="Date change decision">
                        <ButtonGroupItem disabled={busy} onClick={() => void act({ action: "approve_due_date", requestId: review.dueDateRequest!.id }, "Approved. The new due date is set and the reminders start again for it.", "dueDate")}>Approve</ButtonGroupItem>
                        <ButtonGroupItem disabled={busy || !dueReason.trim()} onClick={() => void act({ action: "decline_due_date", requestId: review.dueDateRequest!.id, reason: dueReason }, "Declined. The player sees your reason; the due date stays.", "dueDate")}>Decline</ButtonGroupItem>
                      </ButtonGroup>
                    </ActionStack>
                  </>}
                  {!review.canActDueDate && notice("dueDate")}
                </div>
              )}
              {review.second.stillDue && <Alert tone="warning" title="Short transfer">{review.second.stillDue} of the second payment is still due. Reminders and flags go on until it is recorded in full.</Alert>}
              {review.second.overdueAt && <Alert tone={review.second.overdueClearedAt ? "info" : "warning"} title={review.second.overdueClearedAt ? "Overdue flag cleared" : "Payment overdue"}>
                Flagged {when(review.second.overdueAt)}{review.second.overdueClearedAt ? `, cleared ${when(review.second.overdueClearedAt)}` : ". It clears when you record the second payment."}
              </Alert>}
              {reviewer && !review.second.recorded ? (
                <form className="fxp-stack" aria-label={`Record ${review.second.title.toLowerCase()}`} onSubmit={event => { event.preventDefault(); void act({ action: "record_payment", seq: review.second!.seq, method: "bank_transfer", amount: second.amount, currency: secondCurrency, receivedOn: second.receivedOn, receivedIn: secondReceivedIn }, revolutNote(`${review.second!.title} recorded.`, secondReceivedIn === "revolut", secondCurrency), "second"); }}>
                  <p className="muted">Payment is by bank transfer. Check the bank for the registration ID above first. The status stays Funds received.</p>
                  <div className="wizard-grid">
                    <FormField label="Received in"><Dropdown name="secondReceivedIn" options={RECEIVED_IN} value={secondReceivedIn} onChange={setSecondReceivedIn} /></FormField>
                    <FormField label="Amount received"><MoneyInput name="secondAmount" currency={secondCurrency} currencies={currencies(2)} onCurrencyChange={setSecondCurrency} value={second.amount} onChange={value => setSecond({ ...second, amount: value })} /></FormField>
                    <FormField label="Date received"><DatePicker name="secondReceivedOn" value={second.receivedOn} onChange={value => setSecond({ ...second, receivedOn: value })} /></FormField>
                  </div>
                  {quoteLine(2, secondCurrency, second.amount)}
                  <ActionStack notice={notice("second")}><Button type="submit" variant="secondary" disabled={busy}>{withinTolerance(2, secondCurrency, second.amount) ? "Accept as paid in full" : `Record ${review.second.title.toLowerCase()}`}</Button></ActionStack>
                </form>
              ) : notice("second")}
            </div>
          </Card>
        )}
  </>;
  // Issue #656: Invoices is one row while there is nothing to act on (no invoice made yet); it opens by itself once there is one, or a VAT decision waits.
  const vatSummary = `${review.vat.stateLabel} · ${review.invoiceDetails ? "invoice details sent" : "invoice details not sent yet"}`;
  const invoicesRow = <>
          <Disclosure title="Invoices" headingLevel={2} summary={vatSummary} defaultOpen={review.invoices.length > 0 || (review.vat.state === "potential" && !review.vat.decision)}>
            <div className="fxp-stack">
              <PropertyList>
                <PropertyRow label="VAT">{review.vat.stateLabel}{review.vat.state === "potential" ? ` · ${review.vat.decisionLabel}${review.vat.decidedAt ? ` (${when(review.vat.decidedAt)})` : ""}` : ""}</PropertyRow>
                <PropertyRow label="Invoice details">{review.invoiceDetails
                  ? `${review.invoiceDetails.legalName}, ${review.invoiceDetails.street}, ${review.invoiceDetails.postcode} ${review.invoiceDetails.city}, ${review.invoiceDetails.countryName} · ${review.invoiceDetails.email}`
                  : "Not sent yet. The player sees the invoice details screen after the payment."}</PropertyRow>
              </PropertyList>
              {review.vat.state === "potential" && !review.vat.decision && <p className="muted">A Potential VAT offer. Its invoices wait for the VAT reviewer&apos;s tick in Approvals, VAT tab.</p>}
              {review.invoices.length === 0 && <p className="muted">{invoicing ? STAFF_NO_INVOICE_ON : STAFF_NO_INVOICE_OFF}</p>}
              {review.invoices.map(invoice => (
                <div key={invoice.paymentId} className="plan-review__payment">
                  <p><strong>{invoice.seq === 1 ? "First payment" : "Second payment"}</strong> · {invoice.amount} · <StatusBadge tone={invoice.status === "issued" ? "success" : invoice.status === "failed" || invoice.status === "void_pending" ? "warning" : "info"}>{invoice.statusLabel}</StatusBadge></p>
                  <p className="muted">{invoice.invoiceNumber ? `Invoice ${invoice.invoiceNumber}` : "No invoice number yet"}{invoice.vat === null ? "" : invoice.vat ? " · with VAT" : " · no VAT"}{invoice.issuedAt ? ` · issued ${when(invoice.issuedAt)}` : ""}{invoice.emailedAt ? ` · emailed ${when(invoice.emailedAt)}` : ""}{invoice.error ? ` · last error: ${invoice.error}` : ""}</p>
                  {reviewer && (invoice.pdf || invoice.canRetry) && (
                    <ButtonGroup label="Invoice actions">
                      {invoice.pdf && <ButtonGroupItem onClick={() => window.open(`/api/approvals/${encodeURIComponent(review.id)}/invoices/${encodeURIComponent(invoice.paymentId)}`, "_blank", "noopener")}>Open invoice PDF</ButtonGroupItem>}
                      {invoice.canRetry && <ButtonGroupItem disabled={busy} onClick={() => void act({ action: "retry_invoice", paymentId: invoice.paymentId }, "Invoice retried.", "invoice")}>Retry invoice</ButtonGroupItem>}
                    </ButtonGroup>
                  )}
                </div>
              ))}
            </div>
          </Disclosure>
          {notice("invoice")}
  </>;
  const ghlCard = <>
        {/* Issue #506: a payment's GHL write that failed for good, or that needs a person because GHL's total changed (funds reviewers). The card stays while a Retry or
            Mark resolved result is shown (under the buttons), so the result does not disappear with the last row; a reload clears it. */}
        {reviewer && (review.ghlFailed.length > 0 || message?.at === "ghl") && (
          <Card id={TARGETS.ghl.anchor}>
            <h2>GHL not updated</h2>
            {review.ghlFailed.length > 0
              ? <p className="muted">These payments are recorded in the portal, but GHL may not have them. Retry reads GHL first: if it holds the total worked out before, nothing is added; if it still holds the total read before the first update, the amount is added once; if anything else changed it (a manual edit or another payment, an automated one too), nothing is written and you set it by hand. Mark resolved by hand once GHL is right. Newer updates for this player wait and go out in order once the earlier one is done or resolved; GHL also needs this payment's note and amount as its last payment before an update counts as already applied.</p>
              : <p className="muted">Nothing left to do here.</p>}
            {review.ghlFailed.map(item => (
              <div key={item.depositId} className="plan-review__payment">
                <p><strong>{item.amount} paid on {item.paidOn}</strong> · <StatusBadge tone={item.state === "waiting" ? "info" : "warning"}>{item.state === "needs_manual" ? "Set by hand" : item.state === "waiting" ? "Waiting for the earlier GHL update" : "Failed"}</StatusBadge></p>
                <p className="muted">{item.message}</p>
                {item.state !== "waiting" && (
                  <ButtonGroup label="GHL update actions">
                    {item.state === "failed" && <ButtonGroupItem disabled={busy} onClick={() => void act({ action: "retry_ghl_write", depositId: item.depositId }, "GHL update retried.", "ghl", item.depositId)}>Retry GHL update</ButtonGroupItem>}
                    <ButtonGroupItem disabled={busy} onClick={async () => { if (await askConfirm({ ...RESOLVE_GHL_CONFIRM, confirmLabel: "Mark resolved by hand" })) void act({ action: "resolve_ghl_write", depositId: item.depositId, confirmed: true }, "Marked as set by hand in GHL.", "ghl", item.depositId); }}>Mark resolved by hand</ButtonGroupItem>
                  </ButtonGroup>
                )}
                {notice("ghl", item.depositId)}
              </div>
            ))}
            {/* A result whose row has left the list (written or resolved) stays here, under the card's rows, until reload. */}
            {message?.at === "ghl" && !review.ghlFailed.some(item => item.depositId === message.row) && notice("ghl", message.row)}
          </Card>
        )}
  </>;
  const tasksCard = <>
        {/* Issue #344: this plan's payment tasks (funds reviewers): short and over payments and convert tasks, with their actions. */}
        {reviewer && review.tasks.length > 0 && (
          <Card>
            <h2>Payment tasks</h2>
            <PaymentTaskList tasks={review.tasks} approver={review.approver} showPlayer={false} airwallex={airwallex} onAnswer={answer => { if (answer.review) setReview(answer.review); }} />
          </Card>
        )}
  </>;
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
      <Card id={TARGETS.planChange.anchor}>
        <h2>Adjust this plan</h2>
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
            <form className="fxp-stack card-review__actions" aria-label="Issue card link" onSubmit={async event => { event.preventDefault(); if (await askConfirm({ title: `Issue a card link at ${review.standardPrice}, paid in full?`, body: "The player is told by email.", confirmLabel: "Issue card link" })) void act({ action: "issue_card_link", invoiceUrl: linkUrl, reason: linkReason }, "Card link issued. The player sees it on the payment screen and by email.", "cardLink"); }}>
              <Alert tone="info" title="Card payment is not offered on request">Only when the team agrees. Create the Shopify draft order by hand at {review.standardPrice} (the full price, the same as a bank transfer, paid in full; a split becomes one payment) and paste its invoice link.</Alert>
              <FormField label="Shopify invoice link" required><Input name="cardLinkUrl" type="url" value={linkUrl} onChange={event => setLinkUrl(event.target.value)} placeholder="https://" /></FormField>
              <FormField label="Why card" required help="Kept on the player record and in the evidence log. The player does not see it."><TextareaField bare rows={2} maxLength={1000} value={linkReason} onChange={event => setLinkReason(event.target.value)} /></FormField>
              <ActionStack notice={notice("cardLink")}><Button type="submit" variant="secondary" disabled={busy || !linkUrl.trim() || !linkReason.trim()}>Issue card link</Button></ActionStack>
            </form>
          </Disclosure>
        )}
        {review.canSetExpiry && (
          <Disclosure title="Set a new offer expiry" summary={review.offerExpired ? "Open an expired offer again" : "Give the player more time to pay"} {...formProps("expiry")} notice={openForms.has("expiry") ? undefined : notice("expiry")}>
            <form className="fxp-stack" aria-label="New expiry date" onSubmit={event => { event.preventDefault(); void newExpiry(); }}>
              <p className="muted">After the expiry the payment screen shows Offer expired. Set a new date, time and time zone to open it again.</p>
              <FormField label="New expiry date"><DatePicker name="offerExpiresOn" value={expiry} onChange={setExpiry} /></FormField>
              <OfferTimeFields setup={{ ...emptySetup(), ...expiryTime }} errors={{}} onChange={patch => setExpiryTime(current => ({ ...current, ...patch }))} />
              <ActionStack notice={notice("expiry")}><Button type="submit" variant="secondary" disabled={busy || !expiry}>Set new expiry date</Button></ActionStack>
            </form>
          </Disclosure>
        )}
      </Card>
  );
  const splitPending = splitWaits(review);
  const ghlOpen = reviewer && (review.ghlFailed.length > 0 || message?.at === "ghl");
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
    { label: "Open player detail", icon: "user", onSelect: () => window.location.assign(`/closers/${encodeURIComponent(review.id)}`) },
    { label: "Copy registration ID", icon: "copy", onSelect: () => void copyReference() }];
  // Issue #656: the facts that matter now and the one next action lead the summary card.
  const step = nextStep(review, { planChangeWaiting: planWaiting }), { action } = step;
  const lead = (
    <FactGrid variant="stats" columns={3} aria-label="Key facts" fields={keyFacts(review)}
      action={{ label: "Next action", content: <>
        <span>{step.title}</span>
        {action && <Button data-next-action="" variant={step.tone === "act" ? "primary" : "secondary"} size="small" type="button" onClick={() => go(action.target)}>{action.label}</Button>}
      </> }} />
  );
  const summary = (
    <RecordSummary title={review.playerName || review.playerEmail} stickyActions={false}
      badge={<StatusBadge tone={TONE[review.status] ?? "neutral"}>{review.statusLabel}</StatusBadge>}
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
  const needsZone = needsAction && <CardZone title="Needs action" id={TARGETS.needsAction.anchor}>{approvalForMe && approvalCard}{activationCard}{welcomeCard}{splitPending && splitCard}{recordable && proofsCard}{ghlCard}</CardZone>;
  // Issue #656: Payment (plan, proofs and payments, invoices, the card) and Player (goal, pathway, logins) are two groups; Activity history is last.
  const paymentCards = <>
    <Card>
      {/* Issue #656: the terms are one closed row while nobody is recording a payment or deciding on a split (they are for looking things up); they open by themselves with the Record payment form, and with a waiting split or custom price, which need them (every amount, due date and instalment). */}
      <Disclosure title="Plan terms" headingLevel={2} summary={termsSummary} defaultOpen={recordable || splitPending}>
        <ReceiptSlip title="Payment plan" titleHidden layout="columns" details={setup} />
      </Disclosure>
      {invoicesRow}
    </Card>
    {/* Issue #225: the Acceptance Letter as first made and sent (stored PDF). */}
    {review.letterStored && <div className="fxp-row"><a className={buttonClass({ variant: "secondary", size: "small" })} href={`/api/approvals/${encodeURIComponent(review.id)}/letter`} target="_blank" rel="noopener">Open the Acceptance Letter{review.letterRef ? ` ${review.letterRef}` : ""} (PDF)</a></div>}
    {!approvalForMe && approvalCard}
    {!recordable && proofsCard}{!splitPending && splitCard}{secondCard}{tasksCard}
    {adjustCard}
    {cardCard}{cardLinkCard}
  </>;
  const playerCards = <>
    {/* Issue #250: the Window ready score (new flow, admins and the closer who onboarded the player). */}
    {readiness}
    <CardColumns>{goalsCard}{pathwayCard}</CardColumns>
    {welcomePackCard}{loginsCard}
  </>;
  const activity = <EvidenceLog id={review.id} events={review.events} reviewer={reviewer} airwallex={reviewer ? airwallex : null} />;
  return (
    <div className="admin-grid plan-review approval-detail">
      {summary}
      <SectionNav items={SECTIONS} label="Sections" />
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

/** Issue #656: the two facts the summary leads with, each shown once on the page: what is due (labelled by `amountLabel`) and when the offer expires. */
export function keyFacts(review: Pick<PlanReview, "fundsReceivedAt" | "clubOutreachStartedAt" | "amountDue" | "amountStillDue" | "offerDeadlineText" | "offerExpiresOn">): RecordField[] {
  return [
    { label: amountLabel(review), value: review.amountStillDue ? <>{review.amountDue}<span className="muted"> · {review.amountStillDue} still due</span></> : review.amountDue },
    { label: "Offer expiry", value: review.offerDeadlineText ?? longDate(review.offerExpiresOn) },
  ];
}

type PlanEvent = PlanReview["events"][number];
/** Issue #502 (PR B): who sent a proof, as the payment line says it ("Parent ticked they sent …"). */
export const proofSenderLabel = (sentBy: ProofSender) => sentBy === "parent" ? "Parent" : "Player";
/** Issue #502 (PR B): the reject notice names who was told. A parent's proof: the parent who sent it, and the player. */
export const rejectedNotice = (sentBy: ProofSender) => sentBy === "parent" ? "Proof rejected. The parent who sent it and the player were told why." : "Proof rejected. The player was told why.";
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
