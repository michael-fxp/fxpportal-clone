"use client";
import { useState } from "react";
import { ActionStack, Alert, Button, Card, Icon } from "@fxp/design-system";
import { longDateTime } from "@/lib/dates";
import type { PriceRow } from "@/lib/price-book";
import type { PlanReview } from "@/server/payment-flow";
import type { PlanVersionView } from "@/server/plan-change";
import { PriceFields } from "./payment-setup-section";
import type { PriceFieldAnswers } from "./payment-setup-section";

/** What the form starts from: the plan's own row, payment option and Custom schedule (empty when the row is not on the viewer's list). */
export type PlanChangeStart = PriceFieldAnswers;

/**
 * Issue #337, PR D: "Change plan" on /approvals/[id], for the closer who onboarded the player or an admin, while the plan waits for payment with no proof. The same price fields as
 * the closer form (`PriceFields`, the viewer's own price list). A save makes a new plan version and its letter PDF; email 27 then goes to the player and the payer or parent. The
 * offer deadline and the payment reference stay. The result shows under the button (repo rule: alerts below the button). The server checks every rule again.
 */
export function PlanChangeCard({ id, book, start, versions: initialVersions, letterRef, onSaved }: {
  id: string; book: readonly PriceRow[]; start: PlanChangeStart; versions: readonly PlanVersionView[]; letterRef: string | null; onSaved?: (review: PlanReview) => void;
}) {
  const [answers, setAnswers] = useState<PriceFieldAnswers>(start), [errors, setErrors] = useState<Record<string, string>>({});
  const [versions, setVersions] = useState(initialVersions), [busy, setBusy] = useState(false), [message, setMessage] = useState<{ tone: "success" | "warning" | "error"; text: string } | null>(null);
  async function save() {
    setBusy(true); setMessage(null); setErrors({});
    try {
      const body = { planVersion: versions[0]?.version ?? 1, priceRowId: answers.priceRowId, paymentOption: answers.paymentOption, customAmount: answers.customAmount, splitFirst: answers.splitFirst, splitSecond: answers.splitSecond,
        instalments: answers.paymentOption === "custom" ? answers.instalments : "" };
      const response = await fetch(`/api/approvals/${encodeURIComponent(id)}/plan-change`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({})) as { ok?: boolean; version?: number; retried?: boolean; letterStored?: boolean; review?: PlanReview; versions?: PlanVersionView[]; error?: string; fields?: Record<string, string> };
      if (response.ok && data.ok) {
        if (data.versions) setVersions(data.versions);
        if (data.review) onSaved?.(data.review);
        setMessage(data.letterStored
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
  return (
    <Card>
      <h2>Change plan</h2>
      <p className="muted">Change the program, the payment option or the amounts before the player pays. The offer deadline and the payment reference stay the same. Each save makes a new letter, its number marked with the new version{letterRef ? ` (current: ${letterRef})` : ""}, and emails it to the player, and to the payer or parent.</p>
      <form className="fxp-stack" aria-label="Change plan" onSubmit={event => { event.preventDefault(); void save(); }}>
        <PriceFields setup={answers} errors={errors} book={book} onChange={patch => setAnswers(current => ({ ...current, ...patch }))}
          approvalNote="Needs a funds reviewer." customNote="A Custom plan needs a funds reviewer to make the change." />
        <ActionStack notice={notice}><Button type="submit" variant="secondary" icon="file-pdf" disabled={busy || !answers.priceRowId}>{letterMissing ? "Make the letter again" : "Save plan and send updated letter"}</Button></ActionStack>
        {letterMissing && <p className="muted">Version {versions[0].version} has no letter PDF yet, so no email went. Keep the values as they are and press &quot;Make the letter again&quot;. Changed values make a new version instead.</p>}
      </form>
      {versions.length > 0 && (
        <div className="fxp-stack">
          <h3>Plan versions</h3>
          <ul className="fxp-stack" aria-label="Plan versions">
            {versions.map(item => (
              <li key={item.version}>
                <strong>Version {item.version}{item.current ? " (current letter)" : ""}</strong>: {item.program}, {item.payment}, {item.investment}.{" "}
                <span className="muted">{longDateTime(item.at)}, {item.by}.{item.letterStored ? "" : " No letter PDF stored."}</span>
                {item.current && <> <a href={`/api/approvals/${encodeURIComponent(id)}/letter`} target="_blank" rel="noopener"><Icon name="file-pdf" size={16} /> Open letter</a></>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
