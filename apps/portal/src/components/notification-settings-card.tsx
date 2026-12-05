"use client";
import { useState } from "react";
import { Alert, Card, Switch } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { NOTICE_SOUND } from "./notifications";

const SAVE_PROBLEM = "The setting could not be saved. Try again.";

/**
 * Issue #139: "Play a sound" for new notifications, per account (D1), on by default. One save at a time: the switch is off while saving; a failure returns it to the
 * last saved value with an error under it. On success the bell hears `fxp:notification-sound` and uses the new value at once.
 * When `embedded` is true, renders as a row inside the Settings Preferences card.
 */
export function NotificationSettingsCard({ initialSound, embedded = false }: { initialSound: boolean; embedded?: boolean }) {
  const [sound, setSound] = useState(initialSound), [saved, setSaved] = useState(initialSound), [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  async function change(next: boolean) {
    setSound(next); setBusy(true); setProblem("");
    try {
      const response = await fetch("/api/notifications/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sound: next }) });
      if (!response.ok) throw new Error(await failureMessage(response, SAVE_PROBLEM));
      const value = (await response.json() as { sound: boolean }).sound;
      setSound(value); setSaved(value);
      window.dispatchEvent(new CustomEvent(NOTICE_SOUND, { detail: { sound: value } }));
    } catch (error) {
      setSound(saved); setProblem(error instanceof Error && error.message ? error.message : SAVE_PROBLEM);
    } finally { setBusy(false); }
  }
  if (embedded) {
    return (
      <div className="settings-pref-row settings-notifications-card">
        <div className="settings-pref-row__main">
          <h2 id="heading-notifications" className="settings-pref-row__title">Notification sounds</h2>
          <Switch checked={sound} onChange={next => void change(next)} label="Play a sound" disabled={busy} status={busy ? "Saving…" : ""} />
        </div>
        {problem && <Alert tone="error">{problem}</Alert>}
      </div>
    );
  }
  return (
    <Card className="settings-notifications-card">
      <h2>Notification sounds</h2>
      <div className="approver-setting">
        <div><strong>Play a sound</strong><p className="muted">A short chime when a new notification arrives. The message still shows when this is off.</p></div>
        <Switch checked={sound} onChange={next => void change(next)} label="Play a sound" disabled={busy} status={busy ? "Saving…" : ""} />
      </div>
      {problem && <Alert tone="error">{problem}</Alert>}
    </Card>
  );
}
