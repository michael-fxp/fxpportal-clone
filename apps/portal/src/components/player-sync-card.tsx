"use client";
import { useEffect, useState } from "react";
import { ActionStack, Alert, Button, Card, CardHeader, StatBand, StatusBadge } from "@fxp/design-system";
import type { StatusTone } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { syncErrorText, syncStatusLabels, syncTriggerLabels } from "@/lib/player-sync";
import type { SyncRun, SyncStatus } from "@/lib/player-sync";

/**
 * The import page's "Last sync" card (plan 0083, PR C): the newest `ghl_sync_runs` row and the admin's Sync now, which runs the scheduled sync once.
 * Built from the design system. A failed or skipped run's reason shows once, in the alert under the button, and not while Sync now runs. The import page keys
 * it on its reload counter, so an applied import reloads it, and passes `seeded`: before the seed Sync now is disabled with a hint.
 */
type SyncState = { lastRun: SyncRun | null; scheduled: boolean };

const STATUS_TONES: Record<SyncStatus, StatusTone> = { done: "success", failed: "danger", skipped: "warning" };
const when = (iso: string) => { const date = new Date(iso); return Number.isNaN(date.getTime()) ? iso : `${date.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" })} (Manila)`; };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** What a run did, in one sentence. */
export const runSummary = (run: SyncRun) => run.status === "done"
  ? `${plural(run.added, "player")} added and ${plural(run.refreshed, "player")} refreshed from ${plural(run.seen, "player-type contact")} read (${run.skipped} not in a GHL list, current players included). A status is copied only where GHL changed it since the last sync.`
  : (run.error ? syncErrorText[run.error] : "Nothing was written.");

/** `onRun` is called after Sync now records a run, so the page can reload its Sync history. */
export function PlayerSyncCard({ seeded, onRun }: { seeded: boolean; onRun?: () => void }) {
  const [state, setState] = useState<SyncState | null>(null), [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [result, setResult] = useState<SyncRun | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/players/sync").then(async response => {
      if (!response.ok) throw new Error(await failureMessage(response, "The last sync could not be loaded."));
      const next = await response.json() as SyncState;
      if (live) setState(next);
    }).catch((failure: unknown) => { if (live) setLoadError(failure instanceof Error ? failure.message : "The last sync could not be loaded."); });
    return () => { live = false; };
  }, []);

  async function syncNow() {
    setBusy(true); setError(""); setResult(null);
    try {
      const response = await fetch("/api/players/sync", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      if (!response.ok) throw new Error(await failureMessage(response, "The sync could not be run. Try again."));
      const run = await response.json() as SyncRun;
      setResult(run);
      setState(current => current && { ...current, lastRun: run });
      onRun?.();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "The sync could not be run. Try again."); }
    finally { setBusy(false); }
  }

  const run = state?.lastRun, notice = busy ? null : result ?? (run && run.status !== "done" ? run : null);
  return (
    <Card>
      <CardHeader title="Last sync" />
      <div className="fxp-stack">
        <p className="muted">The sync adds the GHL players that the GHL rule puts in a tab and that are not in the portal yet, and refreshes every player's GHL details (names, list columns and the full GHL contact). It copies a player's GHL status only when GHL changed it since the last sync, so a status set in the portal stands until then. Each player it adds gets an invited account; no email is sent.</p>
        {state && <p className="muted">{state.scheduled ? "Every 15 minutes." : "No schedule in this environment."}</p>}
        {loadError && <Alert tone="error">{loadError}</Alert>}
        {!state && !loadError && <p className="muted" role="status">Loading…</p>}
        {state && !run && <p>No sync has run yet.</p>}
        {run && <>
          <p><StatusBadge tone={STATUS_TONES[run.status]}>{syncStatusLabels[run.status]}</StatusBadge> {syncTriggerLabels[run.trigger]}, {when(run.finishedAt)}</p>
          {run.status !== "skipped" && <StatBand items={[{ label: "Read", value: String(run.seen) }, { label: "Added", value: String(run.added) }, { label: "Refreshed", value: String(run.refreshed) }, { label: "Not in a GHL list (current players included)", value: String(run.skipped) }]} />}
        </>}
        {state && <ActionStack notice={<>
          {!seeded && <p className="muted">Available after the seed.</p>}
          {error && <Alert tone="error">{error}</Alert>}
          {notice && <Alert tone={notice.status === "done" ? "success" : notice.status === "failed" ? "error" : undefined}>{runSummary(notice)}</Alert>}
        </>}>
          <Button type="button" variant="secondary" icon="renew" loading={busy} disabled={!seeded} onClick={() => void syncNow()}>Sync now</Button>
        </ActionStack>}
      </div>
    </Card>
  );
}
