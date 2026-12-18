"use client";
import { useEffect, useState } from "react";
import { ActionStack, Alert, Button, ButtonGroup, ButtonGroupItem, Card, FormField, Icon, PropertyList, PropertyRow, StatusBadge, TextareaField } from "@fxp/design-system";
import { longDateTime } from "@/lib/dates";
import type { PriceRow } from "@/lib/price-book";
import type { PlanReview } from "@/server/payment-flow";
import type { PlanChangeApprovalView, PlanVersionView } from "@/server/plan-change";
import { PriceFields } from "./payment-setup-section";
import type { PriceFieldAnswers } from "./payment-setup-section";

/** What the form starts from: the plan's own row, payment option and Custom schedule (empty when the row is not on the viewer's list). */
export type PlanChangeStart = PriceFieldAnswers;

/**
 * Issue #337, PR D: "Change plan" on /approvals/[id], for the closer who onboarded the player or an admin, while the plan waits for payment with no proof. The same price fields as
 * the closer form (`PriceFields`, the viewer's own price list). A save makes a new plan version and its letter PDF; email 27 then goes to the player and the payer or parent. The
 * offer deadline and the payment reference stay. The result shows under the button (repo rule: alerts below the button). The server checks every rule again.
 * Issue #363: a change from paying in full to a split waits for the funds approver: the card shows the old total next to the new one, with Approve and Decline for the approver.
 * The version list marks the newest version "Current" and every earlier one "Voided".
 */
export function PlanChangeCard({ id, book, start, versions: initialVersions, letterRef, onSaved, approval: initialApproval = null, approver = false, bare = false, onDone, onState }: {
  id: string; book: readonly PriceRow[]; start: PlanChangeStart; versions: readonly PlanVersionView[]; letterRef: string | null; onSaved?: (review: PlanReview) => void;
  /** Issue #656: `bare` leaves out the card and its title (a `Disclosure` row names the form); `onDone` gets a successful result so the page can fold the form shut and show it under the row. */
  bare?: boolean; onDone?: (result: { tone: "success" | "warning"; text: string }) => void;
  /** Issue #656: the card sits in a modal that unmounts when it closes; the page keeps the versions and the open approval and hands them back as `versions` and `approval` the next time it opens. */
  onState?: (state: { versions: readonly PlanVersionView[]; approval: PlanChangeApprovalView | null }) => void;
  /** Issue #363: the open full-to-split approval, and whether this viewer is the funds approver. */ approval?: PlanChangeApprovalView | null; approver?: boolean;
}) {
  const [approval, setApproval] = useState(initialApproval);
  const [answers, setAnswers] = useState<PriceFieldAnswers>(start), [errors, setErrors] = useState<Record<string, string>>({});
  const [versions, setVersions] = useState(initialVersions), [busy, setBusy] = useState(false), [message, setMessage] = useState<{ tone: "success" | "warning" | "error"; text: string } | null>(null);
  useEffect(() => { onState?.({ versions, approval }); }, [versions, approval]);
  async function save() {
    setBusy(true); setMessage(null); setErrors({});
    try {
      const body = { planVersion: versions[0]?.version ?? 1, priceRowId: answers.priceRowId, paymentOption: answers.paymentOption, customAmount: answers.customAmount, splitFirst: answers.splitFirst, splitSecond: answers.splitSecond,
        instalments: answers.paymentOption === "custom" ? answers.instalments : "" };
      const response = await fetch(`/api/approvals/${encodeURIComponent(id)}/plan-change`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({})) as Answer;
      if (response.ok && data.ok) {
        if (data.versions) setVersions(data.versions);
        if (data.review) onSaved?.(data.review);
        if (data.approval !== undefined) setApproval(data.approval);
        const done = (result: { tone: "success" | "warning"; text: string }) => { if (onDone) onDone(result); else setMessage(result); };
        if (data.pending) { done({ tone: "success", text: PENDING_TEXT }); return; }
        done(data.letterStored
          ? { tone: "success", text: data.retried ? `The letter of version ${data.version} is made now. The player, and the payer or parent, get the updated letter by email.` : `Version ${data.version} saved with its new letter. The player, and the payer or parent, get the updated letter by email.` }
          : { tone: "warning", text: `Version ${data.version} saved, but its letter PDF could not be made, so no email went. Press "Make the letter again" later, or tell an admin.` });
      } else {
        setErrors(data.fields ?? {});
        setMessage({ tone: "error", text: data.error || "The change could not be saved. Try again." });
      }
    } catch { setMessage({ tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(false); }
  }
  // The newest version has no stored letter (its PDF failed): the same values again make that letter, so the button says so.
  const letterMissing = versions.length > 0 && versions[0].version > 1 && !versions[0].letterStored;
  const notice = message ? <Alert tone={message.tone} title={message.tone === "error" ? "Not saved" : "Saved"}>{message.text}</Alert> : undefined;
  const body = <>
      <p className="muted">Change the program, the payment option or the amounts before the player pays. The offer deadline and the payment reference stay the same. Each save makes a new letter, its number marked with the new version{letterRef ? ` (current: ${letterRef})` : ""}, and emails it to the player, and to the payer or parent.</p>
      <form className="fxp-stack" aria-label="Change plan" onSubmit={event => { event.preventDefault(); void save(); }}>
        <PriceFields setup={answers} errors={errors} book={book} onChange={patch => setAnswers(current => ({ ...current, ...patch }))}
          approvalNote="Needs a funds reviewer." customNote="A Custom plan needs a funds reviewer to make the change." />
        <ActionStack notice={notice}><Button type="submit" variant="secondary" icon="file-pdf" disabled={busy || !answers.priceRowId}>{letterMissing ? "Make the letter again" : "Save plan and send updated letter"}</Button></ActionStack>
        {letterMissing && <p className="muted">Version {versions[0].version} has no letter PDF yet, so no email went. Keep the values as they are and press &quot;Make the letter again&quot;. Changed values make a new version instead.</p>}
      </form>
      {approval && <PendingApproval id={id} approval={approval} approver={approver} onDecided={data => {
        if (data.versions) setVersions(data.versions);
        if (data.review) onSaved?.(data.review);
        setApproval(data.approval ?? null);
      }} />}
      {versions.length > 0 && (
        <div className="fxp-stack">
          <h3>Plan versions</h3>
          <ul className="fxp-stack" aria-label="Plan versions">
            {versions.map(item => (
              <li key={item.version}>
                <strong>Version {item.version}</strong> <StatusBadge tone={item.current ? "success" : "neutral"}>{item.current ? "Current" : "Voided"}</StatusBadge> {item.program}, {item.payment}, {item.investment}.{" "}
                <span className="muted">{longDateTime(item.at)}, {item.by}.{item.letterStored ? "" : " No letter PDF stored."}</span>
                {item.current && item.letterStored && <> <a href={`/api/approvals/${encodeURIComponent(id)}/letter`} target="_blank" rel="noopener"><Icon name="file-pdf" size={16} /> Open letter</a></>}
              </li>
            ))}
          </ul>
        </div>
      )}
  </>;
  return bare ? body : <Card><h2>Change plan</h2>{body}</Card>;
}

type Answer = { ok?: boolean; version?: number; retried?: boolean; letterStored?: boolean; pending?: boolean; declined?: boolean; review?: PlanReview; versions?: PlanVersionView[];
  approval?: PlanChangeApprovalView | null; error?: string; fields?: Record<string, string> };
export const PENDING_TEXT = "Sent to the funds approver. The plan, the letter and the payment screen stay as they are until it is approved.";

/** Issue #363: the full-to-split change waiting for the funds approver: the old total next to the new one. The approver approves (new letter version and email 27) or declines with a reason. */
function PendingApproval({ id, approval, approver, onDecided }: { id: string; approval: PlanChangeApprovalView; approver: boolean; onDecided: (data: Answer) => void }) {
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  async function decide(decision: "approve" | "decline") {
    setBusy(true); setMessage(null);
    try {
      const response = await fetch(`/api/approvals/${encodeURIComponent(id)}/plan-change/approval`, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ approvalId: approval.id, decision, ...(decision === "decline" ? { reason } : {}) }) });
      const data = await response.json().catch(() => ({})) as Answer;
      if (response.ok && data.ok) {
        onDecided(data);
        return;
      }
      setMessage({ tone: "error", text: data.error || "The decision could not be saved. Try again." });
    } catch { setMessage({ tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(false); }
  }
  return (
    <div className="fxp-stack" aria-label="Change waiting for approval">
      <h3>Waiting for the funds approver</h3>
      <p className="muted">{approval.requestedBy} asked {approval.custom ? "to change this plan to a Custom plan" : "to move this plan from paying in full to a split"}. Nothing changes for the player until it is approved.</p>
      <PropertyList aria-label="Old and new total">
        <PropertyRow label="Now">{approval.from.program}, {approval.from.payment}. Total {approval.fromTotal}</PropertyRow>
        <PropertyRow label="After the change">{approval.to.program}, {approval.to.payment}. Total {approval.toTotal}</PropertyRow>
      </PropertyList>
      {approver && <>
        <FormField label="Reason (for a decline)" help="The closer reads this."><TextareaField bare rows={2} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></FormField>
        <ActionStack notice={message ? <Alert tone={message.tone} title="Not saved">{message.text}</Alert> : undefined}>
          <ButtonGroup label="Plan change decision">
            <ButtonGroupItem disabled={busy} onClick={() => void decide("approve")}>Approve and send the letter</ButtonGroupItem>
            <ButtonGroupItem disabled={busy || !reason.trim()} onClick={() => void decide("decline")}>Decline</ButtonGroupItem>
          </ButtonGroup>
        </ActionStack>
      </>}
    </div>
  );
}
