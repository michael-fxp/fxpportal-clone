"use client";
import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useRouter } from "@/lib/router";
import { ActionStack, Alert, Button, ChoiceGroup, QuietPrimaries, UrgentText } from "@fxp/design-system";
import { WINDOW_DATES_NOTE } from "@/lib/pathway";
import { FIRST_WINDOW_DONE, WINDOW_QUESTION, WINDOW_SEND_FAILED, WINDOW_SENT, preferredLabel } from "@/lib/player-windows";
import type { WindowAlert } from "@/lib/player-windows";

/**
 * Issue #141: the Double Window alert at the top of every Home (the wizard, the Window ready score and the live Home), in the player frame's neutral notice.
 * "Your first window is done." with the days left to the program end in red with a dot, then the question with the next two windows and "Not sure yet" and **Send**. The
 * closer's planned window 2 starts selected when it is an option; nothing is saved until the player sends. After sending: the answer and **Change** while days remain.
 * At 0 days: the answer (or "No answer yet") read only. While the question shows, Send is the screen's one solid-gold button: the Home under it steps its primaries down.
 */
export function DoubleWindowAlert({ alert, children }: { alert: WindowAlert; children: ReactNode }) {
  const router = useRouter();
  const [editing, setEditing] = useState(alert.state === "ask"), [value, setValue] = useState(alert.selected);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [sent, setSent] = useState("");
  const asking = editing && alert.state !== "closed";
  async function send(event: FormEvent) {
    event.preventDefault();
    if (!value || busy) return;
    setBusy(true); setError(""); setSent("");
    try {
      const response = await fetch("/api/player/window", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ submissionId: alert.submissionId, window: value }) });
      const body = await response.json().catch(() => ({})) as { error?: string; window?: string };
      if (!response.ok) setError(body.error ?? WINDOW_SEND_FAILED);
      else { setSent(body.window ?? value); setEditing(false); router.refresh(); }
    } catch { setError(WINDOW_SEND_FAILED); }
    finally { setBusy(false); }
  }
  const answer = sent ? preferredLabel(sent) : alert.preferredLabel;
  return (
    <>
      <Alert tone="info" title={FIRST_WINDOW_DONE}>
        <p><UrgentText>{alert.daysText}</UrgentText> in your program.</p>
        {alert.plannedLabel && asking && <p>Planned: {alert.plannedLabel}</p>}
        {asking ? (
          <form className="fxp-stack" onSubmit={send}>
            <ChoiceGroup label={WINDOW_QUESTION} name="preferred-window" options={alert.options} helper={WINDOW_DATES_NOTE} value={value} onChange={setValue} required />
            <ActionStack notice={error && <Alert tone="error">{error}</Alert>}>
              <Button type="submit" icon="paper-plane" motion="nudge" loading={busy} disabled={!value}>Send</Button>
            </ActionStack>
          </form>
        ) : alert.state === "closed" ? (
          <p>Preferred next window: {answer}</p>
        ) : (
          <ActionStack notice={sent && <Alert tone="success">{WINDOW_SENT}</Alert>}>
            <p>Preferred next window: {answer}</p>
            <Button type="button" variant="clear" size="small" icon="edit" onClick={() => { setValue(sent || alert.preferred || alert.selected); setSent(""); setEditing(true); }}>Change</Button>
          </ActionStack>
        )}
      </Alert>
      <QuietPrimaries active={asking}>{children}</QuietPrimaries>
    </>
  );
}
