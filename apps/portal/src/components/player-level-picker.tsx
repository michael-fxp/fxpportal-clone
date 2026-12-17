"use client";
import { useId, useState } from "react";
import { ConfirmModal, Dropdown } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { LEVEL_EDIT_KEY } from "@/lib/player-edit";
import { tierOk } from "@/lib/levels";
import type { LevelTier } from "@/lib/levels";
import { LEVEL_OPTIONS } from "@/lib/registration";

/**
 * Issue #635: Set level… from a Players row's Actions menu (table and cards). The 6 tiers and no empty option: a level is changed, never cleared. The row's level is
 * preselected; with none, nothing is and Save waits for a pick. The save is the Edit player save (`PATCH /api/players/[id]` with the Application Playing Level key): GHL
 * first, then the D1 copy and a `player.edited` audit row. The caller shows the new level in the row.
 */
export function LevelPicker({ contactId, playerName, current, onClose, onSaved }: {
  contactId: string; playerName: string; current: LevelTier | "" | undefined; onClose: () => void; onSaved: (level: LevelTier) => void;
}) {
  const [value, setValue] = useState<string>(current ?? ""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const labelId = useId().replaceAll(":", "");
  async function save() {
    if (!tierOk(value)) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/players/${encodeURIComponent(contactId)}`, {
        method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ changes: { [LEVEL_EDIT_KEY]: value } }),
      });
      if (!response.ok) throw new Error(await failureMessage(response, "The level could not be saved. Try again."));
      onSaved(value);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "The level could not be saved. Try again."); }
    finally { setBusy(false); }
  }
  return (
    <ConfirmModal open title="Set level" description={`Which level does ${playerName} play at? Opportunity matching uses it, before the level on their plan.`} confirmLabel="Save level"
      busy={busy} confirmDisabled={!tierOk(value) || value === (current ?? "")} error={error} onConfirm={() => void save()} onClose={onClose}>
      <div className="players-filters__field">
        <span className="players-filters__label" id={`${labelId}-level`}>Level</span>
        <Dropdown aria-labelledby={`${labelId}-level`} options={LEVEL_OPTIONS} value={value} onChange={setValue} placeholder="Choose a level" disabled={busy} />
      </div>
    </ConfirmModal>
  );
}
