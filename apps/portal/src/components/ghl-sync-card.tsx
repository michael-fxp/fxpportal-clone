"use client";
import { useState } from "react";
import { ActionStack, Alert, Card, SectionCard, StatusBadge, Switch } from "@fxp/design-system";
import { LazyConfirmModal } from "./lazy-confirm-modal";
import { GHL_SYNC_MINUTES } from "@/lib/ghl-write-gate";
import type { GhlSyncState } from "@/lib/ghl-write-gate";
import { activityTime } from "@/lib/activity-log";

export const GHL_SYNC_RISK = "Staging uses the production GHL location. Writes change real contacts.";

/** "On since 29/11/2026 09:05 by Ana Cruz. Turns off at 29/11/2026 10:05." or "Off. Writes from staging are skipped and logged." */
export function ghlSyncStatus(state: GhlSyncState, zone?: string): string {
  if (!state.on) return "Off. Writes from staging are skipped and logged, nothing reaches GHL.";
  const by = state.byName ? ` by ${state.byName}` : "";
  return `On since ${activityTime(state.since, zone)}${by}. Turns off at ${activityTime(state.until, zone)}.`;
}

/**
 * Issue #329: the GHL sync switch in Settings, for admins on staging only (the page and the API check). Turning it on asks first and names the risk; off needs no
 * confirmation. Saved with PUT /api/settings/ghl-sync; the server sets the expiry. Notices show under the switch.
 */
export function GhlSyncCard({ initial, sectionValue }: { initial: GhlSyncState; sectionValue?: string }) {
  const [state, setState] = useState(initial), [confirming, setConfirming] = useState(false), [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null), [dialogError, setDialogError] = useState<string>();
  async function save(enabled: boolean): Promise<boolean> {
    setBusy(true); setNotice(null); setDialogError(undefined);
    try {
      const response = await fetch("/api/settings/ghl-sync", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled }) });
      const data = await response.json().catch(() => ({})) as { sync?: GhlSyncState; error?: string };
      if (!response.ok || !data.sync) {
        const text = data.error || "GHL sync could not be changed, so it is as it was. Try again.";
        if (enabled) setDialogError(text); else setNotice({ tone: "error", text });
        return false;
      }
      setState(data.sync);
      setNotice({ tone: "success", text: data.sync.on ? `GHL sync is on for ${GHL_SYNC_MINUTES} minutes.` : "GHL sync is off. Writes from staging are skipped again." });
      return true;
    } catch {
      const text = "We could not reach the server, so GHL sync is as it was. Try again.";
      if (enabled) setDialogError(text); else setNotice({ tone: "error", text });
      return false;
    } finally { setBusy(false); }
  }

  const headerBadge = state.on
    ? <StatusBadge tone="warning" icon="refresh">ON</StatusBadge>
    : <StatusBadge tone="neutral">OFF</StatusBadge>;

  // Issue #539 (AC 7): mounted only while open, so its code loads on the first open.
  const modal = confirming && (
    <LazyConfirmModal
      open
      tone="danger"
      title="Allow sync to GHL?"
      confirmLabel={`Turn on for ${GHL_SYNC_MINUTES} minutes`}
      busy={busy}
      error={dialogError}
      description={GHL_SYNC_RISK}
      onClose={() => setConfirming(false)}
      onConfirm={() => void save(true).then(done => { if (done) setConfirming(false); })}
    />
  );

  const body = (
    <div className="fxp-stack settings-ghl-sync">
      <ActionStack notice={notice && <Alert tone={notice.tone}>{notice.text}</Alert>}>
        <div className="settings-inline-row">
          <div className="settings-inline-row__text">
            <strong className="settings-inline-row__label">
              Allow sync to GHL{!sectionValue && <>{" "}{headerBadge}</>}
            </strong>
            <p className="muted" data-testid="ghl-sync-status">{ghlSyncStatus(state)}</p>
          </div>
          <Switch label="Allow sync to GHL" checked={state.on} disabled={busy} onChange={next => { if (next) { setDialogError(undefined); setConfirming(true); } else void save(false); }} />
        </div>
      </ActionStack>
      <p className="muted settings-ghl-sync__note">Players created on staging while sync was off keep their made-up <code>skipped-…</code> ids. They stay made up and do not link to GHL later.</p>
    </div>
  );

  if (sectionValue) {
    return (
      <>
        <SectionCard
          id="settings-ghl-sync"
          value={sectionValue}
          className="ghl-sync-card"
          title="GHL sync"
          badge={headerBadge}
          description={`Staging only. Sends contacts, tags, and notes to GHL; auto-disables after ${GHL_SYNC_MINUTES} min.`}
        >
          {body}
        </SectionCard>
        {modal}
      </>
    );
  }

  return (
    <Card className="ghl-sync-card">
      <h2>GHL sync</h2>
      <p className="muted">Staging only. While this is on, staging sends contact creates and updates, tags and notes to GHL. Reads are not changed. It turns off by itself after {GHL_SYNC_MINUTES} minutes.</p>
      {body}
      {modal}
    </Card>
  );
}
