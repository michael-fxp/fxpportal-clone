"use client";
import { useState } from "react";
import { useRouter } from "@/lib/router";
import { ActionCard, Alert, DatePicker, actionCardButtonClass, useBusyAction } from "@fxp/design-system";
import { SETTLE_QUESTION, SETTLE_SAVED, agreedDueLine, settleDateLine } from "@/lib/shortlist";
import { failureMessage } from "@/lib/http";
import type { SettleCard } from "@/lib/shortlist";

/**
 * Issue #297: the settle-date question under the balance lock (Home's live screen and the Opportunities page). With an agreed due date there is no question, only the date.
 * Otherwise a date field (tomorrow to a year ahead) and one solid-gold Save; the notice sits under the button. `eyebrow` and `title` let Home use it as its one thing today.
 */
export function SettleDateCard({ card, eyebrow = "Settle date", title, onSaved }: { card: SettleCard; eyebrow?: string; title?: string; /** Issue #701: after the date is saved (the step after the YouTube link reloads the video card). */ onSaved?: () => unknown }) {
  const router = useRouter(), action = useBusyAction();
  const [value, setValue] = useState(card.settleOn ?? ""), [notice, setNotice] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  if (!card.canSet) return card.agreedOn ? <Alert tone="info">{agreedDueLine(card.agreedOn)}</Alert> : null;
  const save = () => action.run(async () => {
    setNotice(null);
    try {
      const response = await fetch("/api/player/settle-date", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ submissionId: card.submissionId, settleOn: value }) });
      if (!response.ok) { setNotice({ tone: "error", text: await failureMessage(response, "Your date could not be saved. Try again.") }); return; }
      setNotice({ tone: "success", text: SETTLE_SAVED }); await router.refreshed(); await onSaved?.();
    } catch { setNotice({ tone: "error", text: "We could not reach the server. Try again." }); }
  });
  return (
    <ActionCard eyebrow={eyebrow} title={title ?? (card.settleOn ? settleDateLine(card.settleOn) : SETTLE_QUESTION)} action={
      <div className="fxp-stack">
        <DatePicker aria-label={SETTLE_QUESTION} value={value} onChange={setValue} min={card.min} max={card.max} placeholder="Pick a date" />
        <button type="button" className={actionCardButtonClass} disabled={!action.busy && (!value || value === card.settleOn)} aria-disabled={action.busy || undefined} aria-busy={action.busy || undefined} onClick={() => void save()}>{action.busy ? "Saving…" : "Save"}</button>
        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      </div>
    } />
  );
}
