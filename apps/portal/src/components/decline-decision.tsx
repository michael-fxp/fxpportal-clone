"use client";
import { useState } from "react";
import { Alert, Button } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { DECLINE_DECISION_LABEL } from "@/lib/opportunity-decline";
import type { DeclineDecision } from "@/lib/opportunity-decline";

/**
 * Issue #593 (spec 7.2): the team's decision on a Tell us why, on the Flags page and on the player's page: Reason accepted (the guarantee stays) or Guarantee ended. One decision per
 * decline; the player gets a portal message with the outcome. The error sits under the buttons.
 */
export function DeclineDecisionButtons({ declineId, onChanged }: { declineId: string; onChanged: () => void }) {
  const [busy, setBusy] = useState<DeclineDecision | null>(null), [error, setError] = useState("");
  async function decide(decision: DeclineDecision) {
    setBusy(decision); setError("");
    try {
      const response = await fetch(`/api/opportunity-declines/${encodeURIComponent(declineId)}/decision`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ decision }) });
      if (!response.ok) { setError(await failureMessage(response, "The decision could not be saved. Try again.")); return; }
      onChanged();
    } catch { setError("We could not reach the server. Try again."); }
    finally { setBusy(null); }
  }
  return (
    <>
      <div className="fxp-row">
        <Button type="button" size="small" variant="secondary" icon="check-circle" loading={busy === "reason_accepted"} disabled={!!busy} onClick={() => void decide("reason_accepted")}>{DECLINE_DECISION_LABEL.reason_accepted}</Button>
        <Button type="button" size="small" variant="destructive" icon="x-circle" loading={busy === "guarantee_ended"} disabled={!!busy} onClick={() => void decide("guarantee_ended")}>{DECLINE_DECISION_LABEL.guarantee_ended}</Button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
    </>
  );
}
