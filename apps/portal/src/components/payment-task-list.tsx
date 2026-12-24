"use client";
import { useEffect, useState } from "react";
import { ActionStack, Alert, Button, ButtonGroup, ButtonGroupItem, Card, EmptyState, FormField, Icon, Input, MoneyInput, PropertyList, PropertyRow, StatusBadge, TextareaField, useConfirm } from "@fxp/design-system";
import type { ConfirmOptions, IconName, StatusTone } from "@fxp/design-system";
import { longDateTime } from "@/lib/dates";
import type { PaymentTaskView } from "@/server/payment-tasks";
import type { PlanReview } from "@/server/payment-flow";
import { BALANCE_LINK_TEXT, airwallexBalanceUrl } from "@/lib/airwallex-links";
import type { AirwallexWeb } from "@/lib/airwallex-links";

/** A time in the viewer's zone. The server renders it in UTC (it has no viewer zone), so the first client render matches it and the viewer's zone follows after mount: no hydration mismatch. */
function LocalDateTime({ iso }: { iso: string }) {
  const [zone, setZone] = useState<string>("UTC");
  useEffect(() => setZone(Intl.DateTimeFormat().resolvedOptions().timeZone), []);
  return <time dateTime={iso}>{longDateTime(iso, zone)}</time>;
}

/** Issue #363: a convert task with no deposit is Revolut money staff already recorded. Issue #452: the euros entered replace the locked-rate estimate and the tolerance check runs on them. */
export const REVOLUT_CONVERT_HELP = "The euros Revolut gave after you converted it. The payment counts this amount and the tolerance check runs on it. No second payment is recorded.";

const KIND_ICON: Record<PaymentTaskView["kind"], IconName> = {
  short_payment: "warning-circle", over_payment: "arrows-left-right", convert: "currency-eur", unmatched: "flag", expired_offer: "clock", card_link: "link", not_due: "calendar", check_deposit: "warning-circle", plan_change_request: "edit", second_date: "calendar", call_payer: "bell",
};
const KIND_TONE: Record<PaymentTaskView["kind"], StatusTone> = {
  short_payment: "warning", over_payment: "info", convert: "info", unmatched: "warning", expired_offer: "warning", card_link: "warning", not_due: "info", check_deposit: "warning", plan_change_request: "info", second_date: "warning", call_payer: "warning",
};
/** Issue #344, PR B: the tasks of an Airwallex deposit; all but `unmatched` record the payment with the EUR amount. */
const DEPOSIT_KINDS: readonly PaymentTaskView["kind"][] = ["unmatched", "convert", "expired_offer", "card_link", "not_due", "check_deposit"];
const RECORD_KINDS: readonly PaymentTaskView["kind"][] = ["convert", "expired_offer", "card_link", "not_due", "check_deposit"];
const eurText = (minor: number | null) => minor !== null && minor > 0 ? `${Math.trunc(minor / 100)}.${String(minor % 100).padStart(2, "0")}` : "";
/** Issue #448: a link into the Airwallex web app, in a new tab, with no opener and no referrer. */
export function AirwallexLink({ href, children }: { href: string; children: string }) {
  return <a className="link fxp-row" href={href} target="_blank" rel="noopener noreferrer">{children}<Icon name="external-link" /></a>;
}

/** What the server answers after an action: the open tasks and, for a task on a plan, its updated review. */
export type TaskAnswer = { tasks?: PaymentTaskView[]; review?: PlanReview | null; message?: string; error?: string };

/**
 * Issue #344: the payment tasks, on the Payment tasks page (every open task) and on a player's review (that plan's tasks). One card per task: the player, the reference, the amount
 * and currency, what to do and the buttons. The EUR amount of a convert task for funds reviewers; Override, Refund and Keep as credit (each with a reason)
 * for the funds approver only (`approver`; the server refuses anyone else). Each result shows under the buttons that caused it. A done task shows what was done, by whom and when.
 */
export function PaymentTaskList({ tasks, approver, onAnswer, showPlayer = true, empty = "No open payment tasks.", airwallex = null }: {
  tasks: readonly PaymentTaskView[]; approver: boolean; onAnswer: (answer: TaskAnswer) => void; showPlayer?: boolean; empty?: string;
  /** Issue #448: the Airwallex web app, for the balance link of an Airwallex convert task. */
  airwallex?: AirwallexWeb | null;
}) {
  if (!tasks.length) return <EmptyState>{empty}</EmptyState>;
  return <ul className="fxp-stack payment-tasks" aria-label="Payment tasks">{tasks.map(task => <li key={task.id}><TaskCard task={task} approver={approver} onAnswer={onAnswer} showPlayer={showPlayer} airwallex={airwallex} /></li>)}</ul>;
}

function TaskCard({ task, approver, onAnswer, showPlayer, airwallex }: { task: PaymentTaskView; approver: boolean; onAnswer: (answer: TaskAnswer) => void; showPlayer: boolean; airwallex: AirwallexWeb | null }) {
  // An EUR deposit's amount is known: the form starts with it.
  const known = task.kind !== "convert" && task.currency === "EUR" ? eurText(task.eurMinor) : "";
  const [reason, setReason] = useState(""), [eur, setEur] = useState(known), [reference, setReference] = useState(""), [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ tone: "success" | "error"; text: string; action: string } | null>(null), askConfirm = useConfirm();
  const open = task.status === "open";
  async function act(body: Record<string, unknown>, confirmation?: ConfirmOptions) {
    if (confirmation && !await askConfirm(confirmation)) return;
    const action = String(body.action ?? "");
    setBusy(true); setNotice(null);
    try {
      const response = await fetch(`/api/payment-tasks/${encodeURIComponent(task.id)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({})) as TaskAnswer;
      if (response.ok) { setNotice({ tone: "success", text: data.message ?? "Saved.", action }); setReason(""); setEur(""); setReference(""); onAnswer(data); }
      else setNotice({ tone: "error", text: data.error || "The change could not be saved. Try again.", action });
    } catch { setNotice({ tone: "error", text: "We could not reach the server. Try again.", action }); }
    finally { setBusy(false); }
  }
  const shown = notice ? <Alert tone={notice.tone} title={notice.tone === "error" ? "Not saved" : "Saved"}>{notice.text}</Alert> : undefined;
  /** The result under the buttons that caused it (PR B: a deposit task has three places to act). */
  const shownFor = (...actions: string[]) => notice && actions.includes(notice.action) ? shown : undefined;
  const instalment = !task.seq || task.seq === 1 ? "First payment" : `Instalment ${task.seq}`, deposit = DEPOSIT_KINDS.includes(task.kind);
  // Issue #359: the player's plan change request is about the plan, not a payment: no instalment, the player's words, and Mark as handled.
  const planRequest = task.kind === "plan_change_request";
  const followUp = task.kind === "second_date" || task.kind === "call_payer";
  // Issue #448 (R2 §5.1): an Airwallex convert task (it has a deposit), open or done, links to the Airwallex balance of its currency. A Revolut convert task (no deposit) has none.
  const balance = task.kind === "convert" && task.depositId !== null ? airwallexBalanceUrl(airwallex, task.currency) : null;
  return (
    <Card className="payment-task">
      <div className="plan-review__head">
        <h3 className="fxp-row"><Icon name={KIND_ICON[task.kind]} />{showPlayer && task.submissionId ? <a href={`/approvals/${encodeURIComponent(task.submissionId)}`}>{task.playerName}</a> : task.kindLabel}</h3>
        <StatusBadge tone={open ? KIND_TONE[task.kind] : "success"}>{open ? task.kindLabel : task.outcomeLabel ?? "Done"}</StatusBadge>
      </div>
      <PropertyList aria-label="Payment task" labelWidth={150}>
        {showPlayer && <PropertyRow label="Task">{task.kindLabel}{task.submissionId && !planRequest ? ` · ${instalment}` : ""}</PropertyRow>}
        {!showPlayer && !planRequest && <PropertyRow label="Payment">{instalment}</PropertyRow>}
        {planRequest && task.request && <PropertyRow label="Request">{task.request}</PropertyRow>}
        {task.reference && <PropertyRow label="Reference"><span className="fxp-figure">{task.reference}</span></PropertyRow>}
        {deposit && task.bankReference && <PropertyRow label="Bank reference"><span className="fxp-figure">{task.bankReference}</span></PropertyRow>}
        {deposit && task.payerName && <PropertyRow label="Payer">{task.payerName}</PropertyRow>}
        {deposit && task.note && <PropertyRow label="Why">{task.note}</PropertyRow>}
        {task.received && <PropertyRow label="Received">{task.received}{task.currency && task.currency !== "EUR" && task.eurRecorded && task.kind !== "convert" ? ` (${task.eurRecorded} recorded in total)` : ""}</PropertyRow>}
        {balance && <PropertyRow label="Airwallex"><AirwallexLink href={balance}>{BALANCE_LINK_TEXT}</AirwallexLink></PropertyRow>}
        {!deposit && task.eurRecorded && <PropertyRow label="EUR recorded">{task.eurRecorded}{task.difference ? ` (${task.difference})` : ""}</PropertyRow>}
        {task.due && <PropertyRow label="Amount due">{task.due}</PropertyRow>}
        <PropertyRow label="Opened"><LocalDateTime iso={task.createdAt} /></PropertyRow>
        {!open && <PropertyRow label="Done">{task.doneAt ? <LocalDateTime iso={task.doneAt} /> : ""}{task.doneBy ? ` by ${task.doneBy}` : ""}{task.reason ? `. Reason: ${task.reason}` : ""}</PropertyRow>}
      </PropertyList>
      {open && <p>{task.todo}</p>}
      {open && task.kind === "short_payment" && approver && (
        <div className="fxp-stack">
          <FormField label="Reason (needed to override)" help="Kept on the evidence log. The player does not see it."><TextareaField bare rows={2} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></FormField>
          <ActionStack notice={shown}>
            <ButtonGroup label="Short payment actions">
              <ButtonGroupItem icon="check-circle" disabled={busy || !reason.trim()} onClick={() => void act({ action: "override", reason }, { title: "Accept this short payment as paid in full?", confirmLabel: "Accept as paid in full" })}>Override</ButtonGroupItem>
            </ButtonGroup>
          </ActionStack>
        </div>
      )}
      {open && task.kind === "over_payment" && (approver ? (
        <div className="fxp-stack">
          <FormField label="Reason" required help="Recorded only: the portal moves no money. Send a refund by hand."><TextareaField bare rows={2} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></FormField>
          <ActionStack notice={shown}>
            <ButtonGroup label="Over payment actions">
              <ButtonGroupItem icon="arrow-u-turn-left" disabled={busy || !reason.trim()} onClick={() => void act({ action: "refund", reason })}>Refund</ButtonGroupItem>
              <ButtonGroupItem icon="wallet" disabled={busy || !reason.trim()} onClick={() => void act({ action: "credit", reason })}>Keep as credit</ButtonGroupItem>
            </ButtonGroup>
          </ActionStack>
        </div>
      ) : <p className="muted">Waiting for the funds approver to record a refund or keep it as credit.</p>)}
      {open && task.kind === "unmatched" && (
        <form className="fxp-stack" aria-label="Match to a player" onSubmit={event => { event.preventDefault(); void act({ action: "match", reference }); }}>
          <FormField label="Player's payment reference" help="The reference on the player's offer, for example FXP-QAPRUF. The deposit is then handled as if it had that reference.">
            <Input name={`reference-${task.id}`} value={reference} maxLength={40} autoComplete="off" onChange={event => setReference(event.target.value)} />
          </FormField>
          <ActionStack notice={shownFor("match")}><Button type="submit" variant="secondary" disabled={busy || !reference.trim()}>Match to player</Button></ActionStack>
        </form>
      )}
      {open && RECORD_KINDS.includes(task.kind) && (
        <form className="fxp-stack" aria-label="Enter the EUR amount" onSubmit={event => { event.preventDefault(); void act({ action: "convert", eurAmount: eur }); }}>
          <FormField label="EUR amount received" help={task.kind === "convert" && !task.depositId ? REVOLUT_CONVERT_HELP : task.currency && task.currency !== "EUR" ? "The euros the deposit came to after you converted it in Airwallex. The tolerance check runs on it." : "The euros received. The tolerance check runs on it."}>
            <MoneyInput name={`eur-${task.id}`} currency="EUR" value={eur} onChange={setEur} />
          </FormField>
          <ActionStack notice={shownFor("convert")}><Button type="submit" variant="secondary" disabled={busy || !eur.trim()}>{task.kind === "convert" ? "Record EUR amount" : "Record payment"}</Button></ActionStack>
        </form>
      )}
      {open && (deposit || planRequest || followUp) && (
        <div className="fxp-stack">
          {planRequest && showPlayer && task.submissionId && <p><a className="link" href={`/approvals/${encodeURIComponent(task.submissionId)}`}>Open the registration to change the plan</a></p>}
          <FormField label="Note (needed to mark as handled)" help={planRequest ? "For example: spoke with the player, the plan stays as it is. Kept on the task." : followUp ? "For example: called the payer, they will transfer on Friday. Kept on the task." : "For example: refunded by hand, or recorded on another player. Kept on the task."}><TextareaField bare rows={2} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></FormField>
          <ActionStack notice={shownFor("resolve")}><Button variant="clear" icon="check-circle" disabled={busy || !reason.trim()} onClick={() => void act({ action: "resolve", reason }, planRequest ? { title: "Mark this request as handled?", body: "The plan does not change.", confirmLabel: "Mark as handled" } : followUp ? { title: "Mark this task as handled?", body: "It is not opened again for this payment.", confirmLabel: "Mark as handled" } : { title: "Mark this deposit as handled?", body: "No payment is recorded.", confirmLabel: "Mark as handled" })}>Mark as handled</Button></ActionStack>
        </div>
      )}
      {!open && shown}
    </Card>
  );
}
