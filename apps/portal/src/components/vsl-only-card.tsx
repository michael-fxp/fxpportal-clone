"use client";
import { useState } from "react";
import { useRouter } from "@/lib/router";
import { ActionStack, Alert, Button, Card, ConfirmModal, StatusBadge } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";

/**
 * Issue #532 (decision 8): the "VSL only" mark on Player Detail (admins), shown while the player has it. Remove VSL only clears it when the player upgrades, behind a
 * confirm (`DELETE /api/players/[id]/vsl-only`, audited); no re-import is needed. The result shows under the button.
 */
export function VslOnlyCard({ contactId, playerName }: { contactId: string; playerName: string }) {
  const router = useRouter();
  const [marked, setMarked] = useState(true), [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function remove() {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/players/${encodeURIComponent(contactId)}/vsl-only`, { method: "DELETE" });
      if (!response.ok) throw new Error(await failureMessage(response, "The VSL only mark could not be removed. Try again."));
      setMarked(false); setConfirm(false); router.refresh();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "The VSL only mark could not be removed. Try again."); }
    finally { setBusy(false); }
  }
  return (
    <Card className="vsl-only-card">
      <h2 className="section-title">VSL only</h2>
      {marked ? <>
        <p><StatusBadge tone="warning">VSL only</StatusBadge></p>
        <p className="muted">Imported from a VSL only row. Remove the mark when the player upgrades; their status does not change.</p>
        <ActionStack notice={error && !confirm && <Alert tone="error">{error}</Alert>}>
          <Button type="button" variant="secondary" size="small" icon="x-circle" onClick={() => { setError(""); setConfirm(true); }}>Remove VSL only</Button>
        </ActionStack>
      </> : <p className="muted" role="status">The VSL only mark was removed from {playerName}.</p>}
      {confirm && <ConfirmModal open title="Remove VSL only" confirmLabel="Remove VSL only" busy={busy} error={error}
        description={`Remove the VSL only mark from ${playerName}? Their status stays as it is. The change is recorded in the audit log.`}
        onConfirm={() => void remove()} onClose={() => { setConfirm(false); setError(""); }} />}
    </Card>
  );
}
