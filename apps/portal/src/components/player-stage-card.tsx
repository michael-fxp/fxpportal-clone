"use client";
import { useState } from "react";
import { useRouter } from "@/lib/router";
import { Alert, Button, Card, FormField, Select, StatusBadge } from "@fxp/design-system";
import { STAGES, STAGE_TOTAL } from "@/lib/player-stage";
import type { PlayerStage } from "@/lib/player-stage";

/**
 * Issue #229: the admin's "Player status" card on /players/<contact id>: the player's stage (1 to 5) and a picker to set it. Saving notifies the player and logs the change.
 * `blocked` (the profile is not live yet): read only with the reason. `migrated` (issue #487): "Migrated live player since <date>" for a migrated existing player. The server also refuses stages 2 to 5 on a split plan not fully paid; its message shows under the button.
 */
export function PlayerStageCard({ contactId, stage, blocked, migrated = null }: { contactId: string; stage: PlayerStage; blocked: string | null; migrated?: string | null }) {
  const router = useRouter();
  const [value, setValue] = useState(String(stage.stage)), [busy, setBusy] = useState(false), [error, setError] = useState(""), [saved, setSaved] = useState(false);
  async function save() {
    setBusy(true); setError(""); setSaved(false);
    try {
      const response = await fetch(`/api/players/${encodeURIComponent(contactId)}/stage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ stage: Number(value) }) });
      const body = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) setError(body.error ?? "The status could not be saved. Try again.");
      else { setSaved(true); router.refresh(); }
    } catch { setError("The status could not be saved. Try again."); }
    finally { setBusy(false); }
  }
  return (
    <Card>
      <h2 className="section-title">Player status</h2>
      <p>Stage {stage.stage} of {STAGE_TOTAL}: {STAGES[stage.stage - 1].name}</p>
      {migrated && <p><StatusBadge tone="info">{migrated}</StatusBadge></p>}
      {blocked ? <Alert tone="info">{blocked}</Alert> : <>
        <FormField label="Stage">
          <Select value={value} onChange={event => setValue(event.target.value)} disabled={busy}>
            {STAGES.map(item => <option key={item.stage} value={item.stage}>{item.stage}. {item.name}</option>)}
          </Select>
        </FormField>
        <div><Button type="button" onClick={save} loading={busy} disabled={busy || value === String(stage.stage)}>Save status</Button></div>
        {error && <Alert tone="error">{error}</Alert>}
        {saved && <Alert tone="success">Status saved. The player is notified.</Alert>}
      </>}
    </Card>
  );
}
