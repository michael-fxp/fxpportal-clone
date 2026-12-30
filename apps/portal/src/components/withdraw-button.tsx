"use client";
import { useState } from "react";
import { Button, ConfirmModal } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";

/**
 * Issue #163: the player's Delete CV and Withdraw submission button. It opens a confirm dialog; Confirm sends `DELETE path` with `body`. A refusal shows in the dialog,
 * under its buttons. On success `onDone` reloads what the page shows, so the card's next state comes from the server.
 */
export function WithdrawButton({ path, body, label, confirm, onDone }: {
  path: string; body: Record<string, string>; label: string; confirm: { title: string; description: string; confirm: string }; onDone?: () => void;
}) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function run() {
    setBusy(true); setError("");
    try {
      const response = await fetch(path, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) { setError(await failureMessage(response, "This could not be done. Try again.")); return; }
      setOpen(false);
      onDone?.();
    } catch { setError("Unable to connect. Please try again."); }
    finally { setBusy(false); }
  }
  return (
    <>
      <Button type="button" variant="destructive" icon="trash" onClick={() => { setError(""); setOpen(true); }}>{label}</Button>
      {open && <ConfirmModal open tone="danger" title={confirm.title} description={confirm.description} confirmLabel={confirm.confirm} busy={busy} error={error} onConfirm={() => { void run(); }} onClose={() => setOpen(false)} />}
    </>
  );
}
