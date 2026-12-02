"use client";
import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, ConfirmModal, Dropdown } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import type { PlayerManager } from "@/lib/players";

/**
 * Issue #356: the one Manager picker, used from a Players row's Actions menu (table and cards) and from the player page. "None" clears the manager. The list is every
 * active admin and staff account (`GET /api/players/managers`); a saved choice goes straight to `PUT /api/players/[id]/manager` and the caller shows the new value.
 */
export const NO_MANAGER = "none";
export const managerOptions = (managers: readonly PlayerManager[]) => [{ value: NO_MANAGER, label: "None" }, ...managers.map(manager => ({ value: manager.id, label: manager.name }))];

/** The assignable managers, loaded once per page. Null while loading or when the list could not be read. */
export function useManagers(enabled = true): PlayerManager[] | null {
  const [managers, setManagers] = useState<PlayerManager[] | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    fetch("/api/players/managers", { signal: controller.signal })
      .then(response => (response.ok ? response.json() as Promise<{ managers: PlayerManager[] }> : null))
      .then(data => { if (data) setManagers(data.managers); })
      .catch(() => {});
    return () => controller.abort();
  }, [enabled]);
  return managers;
}

export function ManagerPicker({ contactId, playerName, current, managers, onClose, onSaved }: {
  contactId: string; playerName: string; current: PlayerManager | null; managers: readonly PlayerManager[] | null;
  onClose: () => void; onSaved: (manager: PlayerManager | null) => void;
}) {
  const [value, setValue] = useState(current?.id ?? NO_MANAGER), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const labelId = useId().replaceAll(":", "");
  // A manager who is no longer active stays shown as the current value until another is chosen.
  const options = managerOptions([...(managers ?? []), ...(current && !managers?.some(manager => manager.id === current.id) ? [current] : [])]);
  async function save() {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/players/${encodeURIComponent(contactId)}/manager`, {
        method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ managerAccountId: value === NO_MANAGER ? null : value }),
      });
      if (!response.ok) throw new Error(await failureMessage(response, "The manager could not be saved. Try again."));
      onSaved((await response.json() as { manager: PlayerManager | null }).manager);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "The manager could not be saved. Try again."); }
    finally { setBusy(false); }
  }
  return (
    <ConfirmModal open title="Set manager" description={`Who manages ${playerName}? Only active admins and staff can be chosen.`} confirmLabel="Save manager" busy={busy}
      confirmDisabled={!managers || value === (current?.id ?? NO_MANAGER)} error={error} onConfirm={() => void save()} onClose={onClose}>
      <div className="players-filters__field">
        <span className="players-filters__label" id={`${labelId}-manager`}>Manager</span>
        <Dropdown aria-labelledby={`${labelId}-manager`} options={options} value={value} onChange={setValue} placeholder={managers ? "Choose a manager" : "Loading managers…"} disabled={!managers || busy} />
      </div>
    </ConfirmModal>
  );
}

/** The player page's Manager control (admins): the current manager and Set manager. The result shows under the button. */
export function PlayerManagerCard({ contactId, playerName, manager: initial }: { contactId: string; playerName: string; manager: PlayerManager | null }) {
  const router = useRouter(), [open, setOpen] = useState(false), [manager, setManager] = useState(initial), [notice, setNotice] = useState("");
  const managers = useManagers(open);
  return (
    <Card className="player-manager-card">
      <h2 className="section-title">Manager</h2>
      <p className="player-manager-card__value">{manager ? manager.name : <span className="muted">None</span>}</p>
      <Button type="button" variant="secondary" size="small" icon="user-check" onClick={() => { setNotice(""); setOpen(true); }}>Set manager</Button>
      {notice && <p className="muted" role="status">{notice}</p>}
      {open && <ManagerPicker contactId={contactId} playerName={playerName} current={manager} managers={managers} onClose={() => setOpen(false)}
        onSaved={next => { setManager(next); setOpen(false); setNotice(next ? `Manager set to ${next.name}.` : "Manager cleared."); router.refresh(); }} />}
    </Card>
  );
}
