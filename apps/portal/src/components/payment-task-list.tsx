"use client";
import { useState } from "react";
import { ActionStack, Alert, Button, ButtonGroup, ButtonGroupItem, Card, EmptyState, FormField, Icon, MoneyInput, PropertyList, PropertyRow, StatusBadge, TextareaField } from "@fxp/design-system";
import type { IconName, StatusTone } from "@fxp/design-system";
import { longDateTime } from "@/lib/dates";
import type { PaymentTaskView } from "@/server/payment-tasks";
import type { PlanReview } from "@/server/payment-flow";

const KIND_ICON: Record<PaymentTaskView["kind"], IconName> = { short_payment: "warning-circle", over_payment: "arrows-left-right", convert: "currency-eur" };
const KIND_TONE: Record<PaymentTaskView["kind"], StatusTone> = { short_payment: "warning", over_payment: "info", convert: "info" };
/** What the server answers after an action: the open tasks and, for a task on a plan, its updated review. */
export type TaskAnswer = { tasks?: PaymentTaskView[]; review?: PlanReview | null; message?: string; error?: string };

/**
 * Issue #344: the payment tasks, on the Payment tasks page (every open task) and on a player's review (that plan's tasks). One card per task: the player, the reference, the amount
 * and currency, what to do and the buttons. Request balance and the EUR amount of a convert task for funds reviewers; Override, Refund and Keep as credit (each with a reason)
 * for the funds approver only (`approver`; the server refuses anyone else). Each result shows under the buttons that caused it. A done task shows what was done, by whom and when.
 */
export function PaymentTaskList({ tasks, approver, onAnswer, showPlayer = true, empty = "No open payment tasks." }: {
  tasks: readonly PaymentTaskView[]; approver: boolean; onAnswer: (answer: TaskAnswer) => void; showPlayer?: boolean; empty?: string;
}) {
  if (!tasks.length) return <EmptyState>{empty}</EmptyState>;
  return <ul className="fxp-stack payment-tasks" aria-label="Payment tasks">{tasks.map(task => <li key={task.id}><TaskCard task={task} approver={approver} onAnswer={onAnswer} showPlayer={showPlayer} /></li>)}</ul>;
}

function TaskCard({ task, approver, onAnswer, showPlayer }: { task: PaymentTaskView; approver: boolean; onAnswer: (answer: TaskAnswer) => void; showPlayer: boolean }) {
  const [reason, setReason] = useState(""), [eur, setEur] = useState(""), [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const open = task.status === "open";
  async function act(body: Record<string, unknown>, confirm?: string) {
    if (confirm && !window.confirm(confirm)) return;
    setBusy(true); setNotice(null);
    try {
      const response = await fetch(`/api/payment-tasks/${encodeURIComponent(task.id)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({})) as TaskAnswer;
      if (response.ok) { setNotice({ tone: "success", text: data.message ?? "Saved." }); setReason(""); setEur(""); onAnswer(data); }
      else setNotice({ tone: "error", text: data.error || "The change could not be saved. Try again." });
    } catch { setNotice({ tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(false); }
  }
  const shown = notice ? <Alert tone={notice.tone} title={notice.tone === "error" ? "Not saved" : "Saved"}>{notice.text}</Alert> : undefined;
  const instalment = !task.seq || task.seq === 1 ? "First payment" : `Instalment ${task.seq}`;
  return (
    <Card className="payment-task">
      <div className="plan-review__head">
        <h3 className="fxp-row"><Icon name={KIND_ICON[task.kind]} />{showPlayer && task.submissionId ? <a href={`/approvals/${encodeURIComponent(task.submissionId)}`}>{task.playerName}</a> : task.kindLabel}</h3>
        <StatusBadge tone={open ? KIND_TONE[task.kind] : "success"}>{open ? task.kindLabel : task.outcomeLabel ?? "Done"}</StatusBadge>
      </div>
      <PropertyList aria-label="Payment task" labelWidth={150}>
        {showPlayer && <PropertyRow label="Task">{task.kindLabel} · {instalment}</PropertyRow>}
        {!showPlayer && <PropertyRow label="Payment">{instalment}</PropertyRow>}
        {task.reference && <PropertyRow label="Reference"><span className="fxp-figure">{task.reference}</span></PropertyRow>}
        {task.received && <PropertyRow label="Received">{task.received}{task.currency && task.currency !== "EUR" && task.eurRecorded && task.kind !== "convert" ? ` (${task.eurRecorded} recorded in total)` : ""}</PropertyRow>}
        {task.kind !== "convert" && task.eurRecorded && <PropertyRow label="EUR recorded">{task.eurRecorded}{task.difference ? ` (${task.difference})` : ""}</PropertyRow>}
        {task.due && <PropertyRow label="Amount due">{task.due}</PropertyRow>}
        <PropertyRow label="Opened">{longDateTime(task.createdAt)}</PropertyRow>
        {!open && <PropertyRow label="Done">{task.doneAt ? longDateTime(task.doneAt) : ""}{task.doneBy ? ` by ${task.doneBy}` : ""}{task.reason ? `. Reason: ${task.reason}` : ""}</PropertyRow>}
      </PropertyList>
      {open && <p>{task.todo}</p>}
      {open && task.kind === "short_payment" && (
        <div className="fxp-stack">
          {approver && <FormField label="Reason (needed to override)" help="Kept on the evidence log. The player does not see it."><TextareaField bare rows={2} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></FormField>}
          <ActionStack notice={shown}>
            <ButtonGroup label="Short payment actions">
              <ButtonGroupItem icon="mail" disabled={busy} onClick={() => void act({ action: "request_balance" }, "Send the small balance email (email 28) with the same reference and bank details?")}>Request balance</ButtonGroupItem>
              {approver && <ButtonGroupItem icon="check-circle" disabled={busy || !reason.trim()} onClick={() => void act({ action: "override", reason }, "Accept this short payment as paid in full?")}>Override</ButtonGroupItem>}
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
      {open && task.kind === "convert" && (
        <form className="fxp-stack" aria-label="Enter the EUR amount" onSubmit={event => { event.preventDefault(); void act({ action: "convert", eurAmount: eur }); }}>
          <FormField label="EUR amount received" help="The euros the deposit came to after you converted it in Airwallex. The tolerance check runs on it.">
            <MoneyInput name={`eur-${task.id}`} currency="EUR" value={eur} onChange={setEur} />
          </FormField>
          <ActionStack notice={shown}><Button type="submit" variant="secondary" disabled={busy || !eur.trim()}>Record EUR amount</Button></ActionStack>
        </form>
      )}
      {!open && shown}
    </Card>
  );
}
