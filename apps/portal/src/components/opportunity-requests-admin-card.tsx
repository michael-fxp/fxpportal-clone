"use client";
import { useState } from "react";
import { useRouter } from "@/lib/router";
import { Alert, Button, Card, FormField, Input, StatusBadge } from "@fxp/design-system";
import { MISMATCH_PAUSE_AT, STAFF_PLAN_NOT_PAID_BODY, STAFF_PROGRAM_PAUSED_BODY } from "@/lib/opportunities";
import { STAFF_ONBOARDING_BODY } from "@/lib/onboard-by";
import { STAFF_BALANCE_LOCK_BODY } from "@/lib/shortlist";
import { MIGRATED_LOCKS } from "@/lib/migrated-access";
import { failureMessage } from "@/lib/http";
import type { AdminPlayerRequests, AdminRequest, LockReason } from "@/server/opportunity-requests";
import { ACTION_DONE, RequestActions, requestBadgeText, requestTone } from "./opportunities-page";
import type { RequestAction } from "./opportunities-page";
import { OpportunityRecordCard } from "./opportunity-record-card";

/** The staff body under each lock line. */
function staffLockBody(reason: LockReason): string {
  if (reason === "onboarding_overdue") return STAFF_ONBOARDING_BODY;
  if (reason === "balance_outstanding") return STAFF_BALANCE_LOCK_BODY;
  if (reason === "plan_not_paid") return STAFF_PLAN_NOT_PAID_BODY;
  if (reason === "program_paused") return STAFF_PROGRAM_PAUSED_BODY;
  if (reason === "payment_overdue") return "The player cannot send requests until the overdue payment is recorded in full.";
  return MIGRATED_LOCKS[reason].staffBody;
}

/**
 * Issue #231: the admin's "Opportunity requests" section on /players/<contact id>: the player's requests with their status actions (each notifies the player), and the pause:
 * automatic at 3 "Not a fit" since the last unpause, or by hand with a reason. Each notice sits under the button that triggered it.
 */
export function OpportunityRequestsAdminCard({ contactId, data, canDecide = false, zone, levelHref }: { contactId: string; data: AdminPlayerRequests; /** Issue #593: the viewer may record the team's decision on a declined matched opportunity (`flags.manage`). */ canDecide?: boolean; zone?: string;
  /** Issue #764: the admin's link to this player's level. */ levelHref?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(""), [notice, setNotice] = useState<{ at: string; tone: "error" | "success"; text: string } | null>(null), [reason, setReason] = useState("");
  async function send(at: string, url: string, method: string, body: unknown, done: string) {
    setBusy(at); setNotice(null);
    try {
      const response = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) { setNotice({ at, tone: "error", text: await failureMessage(response, "The change could not be saved. Try again.") }); return; }
      setNotice({ at, tone: "success", text: done }); setReason(""); router.refresh();
    } catch { setNotice({ at, tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(""); }
  }
  const noticeAt = (at: string) => (notice?.at === at ? <Alert tone={notice.tone}>{notice.text}</Alert> : null);
  const setStatus = (request: AdminRequest, status: RequestAction) =>
    void send(request.id, `/api/opportunity-requests/${encodeURIComponent(request.id)}`, "PATCH", { status }, ACTION_DONE[status]);
  const pause = data.pause;
  return (
    <>
    <Card>
      <h2 className="section-title">Opportunity requests</h2>
      {/* Issue #502: one line per reason that holds, the same reasons the player sees. */}
      {(data.lockReasons.length ? data.lockReasons : data.locked && data.lockReason ? [{ reason: data.lockReason, line: data.locked }] : []).map(item => (
        <Alert key={item.reason} tone="error" title={item.line}>{staffLockBody(item.reason)}</Alert>
      ))}
      <p className="muted">
        {pause.paused ? `Requests are paused${pause.automatic ? " automatically" : ""}: ${pause.reason ?? "no reason given"}.` : `Requests are open. "Not a fit" since the last unpause: ${data.mismatches} of ${MISMATCH_PAUSE_AT}.`}
      </p>
      <div className="fxp-stack">
        <FormField label={pause.paused ? "Reason to unpause" : "Reason to pause"}><Input value={reason} maxLength={200} onChange={event => setReason(event.target.value)} /></FormField>
        <div className="fxp-row">
          <Button type="button" variant="secondary" loading={busy === "pause"} disabled={!!busy || !reason.trim()}
            onClick={() => void send("pause", `/api/players/${encodeURIComponent(contactId)}/opportunity-pause`, "POST", { paused: !pause.paused, reason }, pause.paused ? "Requests unpaused. The player was notified." : "Requests paused. The player was notified.")}>
            {pause.paused ? "Unpause requests" : "Pause requests"}
          </Button>
        </div>
        {noticeAt("pause")}
      </div>
      {data.requests.length === 0 ? <p className="muted">No requests yet.</p> : (
        <ul className="fxp-stack" aria-label="Opportunity requests">
          {data.requests.map(request => (
            <li key={request.id} className="fxp-stack">
              <span><strong>{request.title}</strong>{" · "}{request.detail}{" · "}{request.createdAt.slice(0, 10)}</span>
              <span className="fxp-row">
                <StatusBadge tone={requestTone(request.stage)}>{requestBadgeText(request)}</StatusBadge>
                <RequestActions request={request} busy={!!busy} onSet={setStatus} />
              </span>
              {noticeAt(request.id)}
            </li>
          ))}
        </ul>
      )}
    </Card>
    {/* Issue #593 (spec 7.1 and 7.2): the guarantee, Match to player, the declines and the permanent presentation log. */}
    <OpportunityRecordCard contactId={contactId} record={data.record} canDecide={canDecide} zone={zone} levelHref={levelHref} />
    </>
  );
}
