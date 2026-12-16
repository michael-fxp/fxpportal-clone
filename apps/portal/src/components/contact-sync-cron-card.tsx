"use client";
import { useState } from "react";
import { ActionStack, Alert, SectionCard, StatusBadge, Switch } from "@fxp/design-system";
import type { ContactSyncCronState } from "@/server/contact-sync-cron";
import { activityTime } from "@/lib/activity-log";

/** "On. Changed 15/12/2026 09:05 by Ana Cruz." or "Off. The scheduled run skips the sync." */
export function contactSyncCronStatus(state: ContactSyncCronState, zone?: string): string {
  const changed = state.since ? ` Changed ${activityTime(state.since, zone)}${state.byName ? ` by ${state.byName}` : ""}.` : "";
  return state.on ? `On. The scheduled run syncs contacts from GHL.${changed}` : `Off. The scheduled run skips the sync. Sync now on the import page still works.${changed}`;
}

/** The scheduled contact sync switch in Settings, for admins (the page and the API check). Saved with PUT /api/settings/contact-sync-cron. */
export function ContactSyncCronCard({ initial, sectionValue }: { initial: ContactSyncCronState; sectionValue: string }) {
  const [state, setState] = useState(initial), [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  async function save(enabled: boolean) {
    setBusy(true); setNotice(null);
    try {
      const response = await fetch("/api/settings/contact-sync-cron", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled }) });
      const data = await response.json().catch(() => ({})) as { cron?: ContactSyncCronState; error?: string };
      if (!response.ok || !data.cron) { setNotice({ tone: "error", text: data.error || "The scheduled contact sync could not be changed, so it is as it was. Try again." }); return; }
      setState(data.cron);
      setNotice({ tone: "success", text: data.cron.on ? "Scheduled contact sync is on." : "Scheduled contact sync is off." });
    } catch { setNotice({ tone: "error", text: "We could not reach the server, so the scheduled contact sync is as it was. Try again." }); }
    finally { setBusy(false); }
  }
  return (
    <SectionCard
      id="settings-contact-sync-cron"
      value={sectionValue}
      className="contact-sync-cron-card"
      title="Scheduled contact sync"
      badge={state.on ? <StatusBadge tone="success" icon="refresh">ON</StatusBadge> : <StatusBadge tone="neutral">OFF</StatusBadge>}
      description="The contact-sync cron that copies GHL contacts into the portal on a schedule."
    >
      <ActionStack notice={notice && <Alert tone={notice.tone}>{notice.text}</Alert>}>
        <div className="settings-inline-row">
          <div className="settings-inline-row__text">
            <strong className="settings-inline-row__label">Run the scheduled contact sync</strong>
            <p className="muted" data-testid="contact-sync-cron-status">{contactSyncCronStatus(state)}</p>
          </div>
          <Switch label="Run the scheduled contact sync" checked={state.on} disabled={busy} onChange={next => void save(next)} />
        </div>
      </ActionStack>
    </SectionCard>
  );
}
