"use client";
import { useState } from "react";
import { Button, ConfirmModal, useBusyAction } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";

/**
 * Issue #163: the player's Delete CV and Withdraw submission button. It opens a confirm dialog; Confirm sends `DELETE path` with `body`. A refusal shows in the dialog,
 * under its buttons. On success `onDone` reloads what the page shows, so the card's next state comes from the server.
 */
export function WithdrawButton({ path, body, label, confirm, onDone }: {
  path: string; body: Record<string, string>; label: string; confirm: { title: string; description: string; confirm: string }; onDone?: () => unknown;
}) {
  const [open, setOpen] = useState(false), [error, setError] = useState("");
  const deleting = useBusyAction();
  const run = () => deleting.run(async () => {
    setError("");
    try {
      const response = await fetch(path, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) { setError(await failureMessage(response, "This could not be done. Try again.")); return; }
      // Issue #898: the window stays, its button off, until the screen is redrawn.
      await onDone?.();
      setOpen(false);
    } catch { setError("Unable to connect. Please try again."); }
  });
  return (
    <>
      <Button type="button" variant="destructive" icon="trash" onClick={() => { setError(""); setOpen(true); }}>{label}</Button>
      {open && <ConfirmModal open tone="danger" title={confirm.title} description={confirm.description} confirmLabel={confirm.confirm} busy={deleting.busy} error={error} onConfirm={() => { void run(); }} onClose={() => setOpen(false)} />}
    </>
  );
}
