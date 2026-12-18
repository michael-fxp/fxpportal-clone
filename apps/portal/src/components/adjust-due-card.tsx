"use client";
import { useState } from "react";
import { ActionStack, Alert, Button, Card, FormField, MoneyInput, TextareaField } from "@fxp/design-system";
import type { PlanReview } from "@/server/payment-flow";

/**
 * Issue #344 (PRD section 7, "Adjust amount due"): the funds approver changes the amount due now by up to the tolerance, before the player pays, with a reason. The payment
 * screen and the letter follow: a new letter version and email 27 (#342). A bigger change uses Change plan with a custom amount (approval). The server checks every rule again.
 */
export function AdjustDueCard({ id, amountDue, agreed, tolerance, onSaved, onDone, bare = false }: { id: string; amountDue: string; agreed: string; tolerance: string; onSaved?: (review: PlanReview) => void;
  /** Issue #656: `bare` leaves out the card and its title (a `Disclosure` row names the form); `onDone` gets a successful result so the page can fold the form shut and show it under the row. */
  bare?: boolean; onDone?: (result: { tone: "success" | "warning"; text: string }) => void }) {
  const [amount, setAmount] = useState(""), [reason, setReason] = useState(""), [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "warning" | "error"; text: string } | null>(null), [errors, setErrors] = useState<Record<string, string>>({});
  async function save() {
    setBusy(true); setMessage(null); setErrors({});
    try {
      const response = await fetch(`/api/approvals/${encodeURIComponent(id)}/adjust-due`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ amount, reason }) });
      const data = await response.json().catch(() => ({})) as { ok?: boolean; version?: number; letterStored?: boolean; review?: PlanReview; error?: string; fields?: Record<string, string> };
      if (response.ok && data.ok) {
        if (data.review) onSaved?.(data.review);
        setAmount(""); setReason("");
        const done = data.letterStored ? { tone: "success" as const, text: `Amount due changed. Version ${data.version} of the letter is made; the player, and the payer or parent, get it by email.` }
          : { tone: "warning" as const, text: `Amount due changed (version ${data.version}), but its letter PDF could not be made, so no email went. Use Change plan's "Make the letter again", or tell an admin.` };
        if (onDone) onDone(done); else setMessage(done);
      } else { setErrors(data.fields ?? {}); setMessage({ tone: "error", text: data.error || "The change could not be saved. Try again." }); }
    } catch { setMessage({ tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(false); }
  }
  const form = <>
      <p className="muted">Change the amount due now ({amountDue}) before the player pays. In total it stays within the {tolerance} tolerance of the agreed {agreed}, however many adjustments you make. The payment screen and the letter update, and the player gets the new letter version. A bigger change uses Change plan with a custom amount.</p>
      <form className="fxp-stack" aria-label="Adjust amount due" onSubmit={event => { event.preventDefault(); void save(); }}>
        <FormField label="New amount due" error={errors.amount}><MoneyInput name="adjustAmount" currency="EUR" value={amount} onChange={setAmount} /></FormField>
        <FormField label="Reason" required error={errors.reason} help="Kept on the evidence log. The player does not see it."><TextareaField bare rows={2} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></FormField>
        <ActionStack notice={message ? <Alert tone={message.tone} title={message.tone === "error" ? "Not saved" : "Saved"}>{message.text}</Alert> : undefined}>
          <Button type="submit" variant="secondary" disabled={busy || !amount.trim() || !reason.trim()}>Adjust amount due</Button>
        </ActionStack>
      </form>
  </>;
  return bare ? form : <Card><h2>Adjust amount due</h2>{form}</Card>;
}
