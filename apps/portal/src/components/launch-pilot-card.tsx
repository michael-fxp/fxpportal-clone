"use client";
import { useState } from "react";
import { NavLink } from "./nav-link";
import { Alert, Card, Checkbox } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";

/**
 * Issue #503: the Pilot tick on Player Detail (admins). While the launch mode is Pilot, only ticked players can get a /launch code. The tick saves at once
 * (`PUT /api/players/[id]/pilot`, audited); the result shows under it. The same tick is in the pick list on Players › Import from GHL.
 */
export function LaunchPilotCard({ contactId, playerName, picked: initial }: { contactId: string; playerName: string; picked: boolean }) {
  const [picked, setPicked] = useState(initial), [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  async function save(next: boolean) {
    setBusy(true); setNotice(null);
    try {
      const response = await fetch(`/api/players/${encodeURIComponent(contactId)}/pilot`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ picked: next }) });
      if (!response.ok) throw new Error(await failureMessage(response, "The pilot tick could not be saved. Try again."));
      setPicked((await response.json() as { picked: boolean }).picked);
      setNotice({ error: false, text: next ? `${playerName} can activate while the launch mode is Pilot.` : `${playerName} is no longer in the pilot. A code already sent still works.` });
    } catch (failure) { setNotice({ error: true, text: failure instanceof Error ? failure.message : "The pilot tick could not be saved. Try again." }); }
    finally { setBusy(false); }
  }
  return (
    <Card className="launch-pilot-card">
      <h2 className="section-title">Activation pilot</h2>
      <Checkbox label="Pilot player" description="Can get a /launch activation code while the launch mode is Pilot." checked={picked} disabled={busy} onChange={event => void save(event.currentTarget.checked)} />
      {notice && (notice.error ? <Alert tone="error">{notice.text}</Alert> : <p className="muted" role="status">{notice.text}</p>)}
      <p className="muted"><NavLink className="link" href="/players/import">Launch mode and pick list</NavLink></p>
    </Card>
  );
}
