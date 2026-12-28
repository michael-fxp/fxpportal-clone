"use client";
import { useEffect, useRef, useState } from "react";
import { Alert, Button, ConfirmModal } from "@fxp/design-system";
import { playerDate } from "@/lib/dates";
import { failureMessage } from "@/lib/http";
import { TOO_FEW_CLIPS_BUTTON, TOO_FEW_CLIPS_CONFIRM, TOO_FEW_CLIPS_FAILED, TOO_FEW_CLIPS_PATH } from "@/lib/too-few-clips";

/**
 * Issue #822: "I don't have enough clips yet" on the video step, above the footage form and outside its guide lock. Once confirmed, what happens next stands in its place; the form
 * stays open under it.
 */
export function TooFewClips({ markedAt, onDone }: { markedAt?: string; onDone: () => unknown }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const notice = useRef<HTMLDivElement>(null), confirmed = useRef(false);
  // The button that had the focus is gone after the confirm.
  useEffect(() => { if (markedAt && confirmed.current) { confirmed.current = false; notice.current?.focus(); } }, [markedAt]);
  async function run() {
    setBusy(true); setError("");
    try {
      const response = await fetch(TOO_FEW_CLIPS_PATH, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tooFewClips: true }) });
      if (!response.ok) { setError(await failureMessage(response, TOO_FEW_CLIPS_FAILED)); return; }
      confirmed.current = true;
      await onDone();
      setOpen(false);
    } catch { setError("Unable to connect. Please try again."); }
    finally { setBusy(false); }
  }
  if (markedAt) return (
    <div ref={notice} tabIndex={-1}>
      <Alert tone="info">{`On ${playerDate(markedAt)} you told us that you don't have enough clips yet. The team will contact you. You can still send your footage below at any time.`}</Alert>
    </div>
  );
  return (
    <div>
      <Button type="button" variant="secondary" onClick={() => { setError(""); setOpen(true); }}>{TOO_FEW_CLIPS_BUTTON}</Button>
      {open && <ConfirmModal open title={TOO_FEW_CLIPS_CONFIRM.title} description={TOO_FEW_CLIPS_CONFIRM.description} confirmLabel={TOO_FEW_CLIPS_CONFIRM.confirm} busy={busy} error={error} onConfirm={() => { void run(); }} onClose={() => setOpen(false)} />}
    </div>
  );
}
