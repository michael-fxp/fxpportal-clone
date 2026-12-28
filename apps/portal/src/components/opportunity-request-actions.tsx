"use client";
import { useState } from "react";
import type { ReactNode } from "react";
import { Alert, Button, ConfirmModal, FormField, TextareaField } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { ADMIN_REQUEST_STATUSES, MISMATCH_PAUSE_AT, REQUEST_NOTE_MAX } from "@/lib/opportunities";
import type { AdminRequestStatus } from "@/lib/opportunities";
import type { AdminRequest } from "@/server/opportunity-requests";

/** Issue #267: what staff can set on a request, with "Club responded" (a request Sent to club with no response yet: it starts the player's reply window). */
export type RequestAction = AdminRequestStatus | "club_responded";
export const ACTION_LABEL: Record<RequestAction, string> = { club_responded: "Club responded", sent_to_club: "Send to club", not_a_fit: "Not a fit", closed: "Close request" };
export const ACTION_DONE: Record<RequestAction, string> = {
  sent_to_club: "Marked Sent to club. The player was notified.", not_a_fit: "Marked Not a fit. The player was notified.", closed: "Marked Closed. The player was notified.",
  club_responded: "Marked Club responded. The player was notified and has the reply window to answer (48 hours by default).",
};
/** The actions a request takes now, in order. Issue #862: a closed request is read-only, so it has none. */
export const actionsFor = (request: Pick<AdminRequest, "status" | "stage">): RequestAction[] => request.status === "closed" ? []
  : [...(request.stage === "sent_to_club" ? ["club_responded" as const] : []), ...ADMIN_REQUEST_STATUSES.filter(status => status !== request.status)];

/** The badge tone of a request's combined status (issue #267): waiting on someone is a warning, No response is danger, a yes or Sent to club is success. */
export const requestTone = (stage: AdminRequest["stage"]) =>
  stage === "requested" || stage === "club_responded" ? "warning" : stage === "no_response" ? "danger" : stage === "sent_to_club" || stage === "interested" ? "success" : undefined;
/** "answer by 26 Nov, 10:00 UTC" while the player's reply window is open, else "" (UTC, so the server and the browser render the same text). */
export const answerBy = (request: AdminRequest) =>
  request.stage === "club_responded" && request.deadlineAt ? `answer by ${new Date(request.deadlineAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC` : "";
/** The badge's text with the deadline: "Club responded · answer by 26 Nov, 10:00 UTC". */
export const requestBadgeText = (request: AdminRequest) => [request.stageLabel, answerBy(request)].filter(Boolean).join(" · ");

/** Issue #231: the status actions of one request as buttons. The caller shows the notice under them. */
export function RequestActions({ request, busy, onSet }: { request: AdminRequest; busy: boolean; onSet: (action: RequestAction) => void }) {
  return <>{actionsFor(request).map(action => (
    <Button key={action} type="button" variant={action === "sent_to_club" || action === "club_responded" ? "secondary" : "clear"} size="small" icon={action === "club_responded" ? "check" : undefined} disabled={busy}
      onClick={() => onSet(action)}>{ACTION_LABEL[action]}</Button>
  ))}</>;
}

/** The player's side of a decision: how many Not a fit they have since the last unpause, and whether their requests are paused. */
export type Strikes = { mismatches: number; paused: boolean };

/** What this Not a fit does to the player: the count toward the automatic pause, in red when it pauses them. */
export function StrikeWarning({ mismatches, paused }: Strikes) {
  const strike = mismatches + 1;
  if (paused) return <Alert tone="warning" title={`Not a fit number ${strike} since the last unpause`}>The player&apos;s requests are already paused. They stay paused until the team unpauses them.</Alert>;
  if (strike >= MISMATCH_PAUSE_AT) return <Alert tone="error" title={`Strike ${strike} of ${MISMATCH_PAUSE_AT}: requests will pause`}>The player&apos;s requests pause at once and the player is told. They cannot send a new request until the team unpauses them.</Alert>;
  return <Alert tone="warning" title={`Strike ${strike} of ${MISMATCH_PAUSE_AT}`}>{`At ${MISMATCH_PAUSE_AT} Not a fit, the player's requests pause automatically.`}</Alert>;
}

export type RequestNotice = { id: string; tone: "error" | "success"; text: string };
type Confirming = { request: AdminRequest; action: "not_a_fit" | "sent_to_club"; strikes: Strikes; note: string; error: string };

/**
 * Issue #862: one request action, the same in the table, the preview and the player's page. Not a fit asks first (with the strike count and the optional staff-only note), and so
 * does Send to club on a closed opportunity. A refusal shows where the action was taken: in the confirmation, else as `notice` for the caller to place under its buttons.
 * Render `dialogs` outside a table row, so a click in a dialog never reaches the row.
 */
export function useRequestActions(onDone: (request: AdminRequest, text: string) => void): {
  busy: string; notice: RequestNotice | null; begin: (request: AdminRequest, action: RequestAction, strikes: Strikes) => void; dialogs: ReactNode;
} {
  const [busy, setBusy] = useState(""), [notice, setNotice] = useState<RequestNotice | null>(null), [confirming, setConfirming] = useState<Confirming | null>(null);
  async function send(request: AdminRequest, action: RequestAction, note: string): Promise<string> {
    setBusy(request.id); setNotice(null);
    try {
      const response = await fetch(`/api/opportunity-requests/${encodeURIComponent(request.id)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: action, ...(note ? { note } : {}) }) });
      if (!response.ok) return await failureMessage(response, "The change could not be saved. Try again.");
      setNotice({ id: request.id, tone: "success", text: ACTION_DONE[action] }); onDone(request, ACTION_DONE[action]);
      return "";
    } catch { return "We could not reach the server. Try again."; }
    finally { setBusy(""); }
  }
  async function confirm(asked: Confirming) {
    const error = await send(asked.request, asked.action, asked.note.trim());
    setConfirming(error ? { ...asked, error } : null);
  }
  const begin = (request: AdminRequest, action: RequestAction, strikes: Strikes) => {
    setNotice(null);
    if (action === "not_a_fit" || (action === "sent_to_club" && request.opportunityState === "closed")) { setConfirming({ request, action, strikes, note: "", error: "" }); return; }
    void send(request, action, "").then(error => { if (error) setNotice({ id: request.id, tone: "error", text: error }); });
  };
  const dialogs = confirming && (confirming.action === "not_a_fit"
    ? (
      <ConfirmModal open tone="danger" initialFocus="cancel" title="Mark this request Not a fit?" description={`${confirming.request.playerName} · ${confirming.request.title}. The player is told the request was not a fit.`} confirmLabel="Mark Not a fit"
        busy={!!busy} error={confirming.error} onConfirm={() => void confirm(confirming)} onClose={() => setConfirming(null)}>
        <StrikeWarning {...confirming.strikes} />
        <FormField label="Internal note" help="Optional. Only Admins and Recruitment staff see it, never the player, a guardian or a partner.">
          <TextareaField name="note" rows={3} maxLength={REQUEST_NOTE_MAX} value={confirming.note} disabled={!!busy} onChange={event => setConfirming({ ...confirming, note: event.target.value })} />
        </FormField>
      </ConfirmModal>
    ) : (
      <ConfirmModal open initialFocus="cancel" title="Send a request for a closed opportunity?" description={`${confirming.request.playerName} · ${confirming.request.title}`} confirmLabel="Send to club"
        busy={!!busy} error={confirming.error} onConfirm={() => void confirm(confirming)} onClose={() => setConfirming(null)}>
        <Alert tone="warning" title="This opportunity is closed">Check that the club still takes players for it. The player is told their request was sent to the club.</Alert>
      </ConfirmModal>
    ));
  return { busy, notice, begin, dialogs };
}
