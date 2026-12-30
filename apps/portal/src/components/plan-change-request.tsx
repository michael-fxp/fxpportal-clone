"use client";
import { useState } from "react";
import { Button, Modal, PropertyList, PropertyRow, ReasonModal } from "@fxp/design-system";
import { longDateTime } from "@/lib/dates";

/** What the server knows of the player's open request (null: none). */
export type PlanChangeRequestState = { requestedAt: string; text: string } | null;

export const REQUEST_PLAN_CHANGE = "Request a change to my plan";
export const CHANGE_REQUESTED = "Change requested";
const SUGGESTIONS = [
  { label: "Split payment", text: "I'd like to pay in two parts." },
  { label: "Other program", text: "I'd like to change my program." },
  { label: "Other window", text: "I'd like to change my window." },
] as const;

/**
 * Issue #359: the player cannot change their plan; they ask the team. "Request a change to my plan" opens a reason dialog (the request starts "I'd like to change my plan:" and
 * the player writes the rest); the server opens a staff task and tells the closer and the funds reviewers. While a request is open the button reads "Change requested" and
 * opens what was sent, so a second request is not possible here (the server refuses one too).
 */
export function PlanChangeRequestButton({ request: initial }: { request: PlanChangeRequestState }) {
  const [request, setRequest] = useState(initial), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function send(message: string) {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/player/payment/plan-change-request", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message }) });
      const data = await response.json().catch(() => ({})) as { request?: PlanChangeRequestState; error?: string };
      if (response.ok && data.request) { setRequest(data.request); return; }
      setError(data.error || "Your request could not be sent. Try again.");
    } catch { setError("We could not reach the server. Check your connection and try again."); }
    finally { setBusy(false); }
  }
  return <>
    <Button type="button" variant="secondary" size="small" icon={request ? "clock" : "edit"} className="plan-change-request" aria-haspopup="dialog" onClick={() => { setError(""); setOpen(true); }}>
      {request ? CHANGE_REQUESTED : REQUEST_PLAN_CHANGE}
    </Button>
    {open && !request && (
      <ReasonModal open title={REQUEST_PLAN_CHANGE} label="I'd like to change my plan:" maxLength={1000} confirmLabel="Send request" busy={busy} error={error} suggestions={SUGGESTIONS}
        description="Your plan can only be changed by the team. Tell us what you'd like to change and we'll contact you. Your plan stays as it is until then."
        onSubmit={message => void send(message)} onClose={() => setOpen(false)} />
    )}
    {open && request && (
      <Modal open title={CHANGE_REQUESTED} onClose={() => setOpen(false)} description="The team has your request and will contact you. Your plan stays as it is until they change it."
        footer={<Button type="button" variant="secondary" onClick={() => setOpen(false)}>Close</Button>}>
        <PropertyList aria-label="Your request">
          <PropertyRow label="Sent">{longDateTime(request.requestedAt)}</PropertyRow>
          <PropertyRow label="Your request">{request.text}</PropertyRow>
        </PropertyList>
      </Modal>
    )}
  </>;
}
