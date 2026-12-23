"use client";
import { useState } from "react";
import { useRouter } from "@/lib/router";
import { Alert, Button, Card, ConfirmModal, DataTable, EmptyState, StatusBadge } from "@fxp/design-system";
import { playerDateTime } from "@/lib/dates";
import { failureMessage } from "@/lib/http";
import { DELETION_STATUS_LABEL } from "@/lib/privacy";
import { NavLink } from "./nav-link";
import type { DeletionRequestRow } from "@/server/privacy";

/** What the admin confirms before anonymising (issue #279). The dialog lists what goes and what stays, and that GHL is not changed. */
export const ANONYMISE_COPY = {
  title: "Anonymise this player?",
  description: "This cannot be undone. The player's personal data is removed and their login stops working.",
  removed: "Removed: name, email, phone, registration answers, CV answers, guardian, CV files, photos, clips, the letter and receipts.",
  kept: "Kept: payment amounts, invoices, payment proofs and every date.",
  ghl: "GHL is not changed: update or delete the contact there by hand.",
  confirm: "Anonymise player",
  keptTitle: "Contacts left as is",
  keptLine: "These contacts may belong to someone else, such as a parent or a sibling, so nothing on them was changed. Check each one in Player Detail and in GHL, and remove any of this player's data by hand:",
} as const;

/**
 * Issue #279: the admin's list of "Ask to delete my account" requests. An open request has "Anonymise player" behind a confirm dialog (the only way data is removed: by hand,
 * never automatically). The notice sits under the button of the row that triggered it.
 */
export function PrivacyRequestsPage({ rows }: { rows: readonly DeletionRequestRow[] }) {
  const router = useRouter();
  return <PrivacyRequestsView rows={rows} onChanged={() => router.refresh()} />;
}

/**
 * Issue #722: contacts on the player's registrations that are not provably theirs (a guardian or phone match), left as is. The admin checks each one by hand.
 * Shown under the table, one per anonymised request, so it keeps the card's full width on a phone, where the table scrolls sideways.
 */
export function KeptContacts({ ids, requestedAt }: { ids: readonly string[]; requestedAt: string }) {
  return (
    <Alert tone="warning" title={`${ANONYMISE_COPY.keptTitle}: request of ${playerDateTime(requestedAt)}`}>
      {ANONYMISE_COPY.keptLine} {ids.map((id, index) => <span key={id}>{index ? ", " : ""}<NavLink href={`/players/${encodeURIComponent(id)}`}>{id}</NavLink></span>)}
    </Alert>
  );
}

/** The list and the confirm dialog, without the router (rendered alone in tests). `onChanged` reloads the rows after an anonymise. */
export function PrivacyRequestsView({ rows, onChanged }: { rows: readonly DeletionRequestRow[]; onChanged: () => void }) {
  const [target, setTarget] = useState<DeletionRequestRow | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [done, setDone] = useState("");

  async function anonymise() {
    if (!target) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/privacy-requests/${encodeURIComponent(target.id)}/anonymise`, { method: "POST" });
      if (!response.ok) { setError(await failureMessage(response, "The player could not be anonymised. Try again.")); return; }
      setDone(target.id); setTarget(null); onChanged();
    } catch { setError("We could not reach the server. Try again."); }
    finally { setBusy(false); }
  }

  return (
    <div className="admin-grid">
      <Card>
        <h1>Privacy requests</h1>
        <p className="muted">Players who asked to delete their account. Anonymise a player by hand once the request is checked; nothing is deleted automatically.</p>
        {rows.length === 0 ? <EmptyState>No deletion requests.</EmptyState> : (
          <DataTable>
            <thead><tr><th scope="col">Player</th><th scope="col">Requested</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.id}>
                  <td>{row.name}<br /><span className="muted">{row.email}</span></td>
                  <td>{playerDateTime(row.requestedAt)}</td>
                  <td><StatusBadge tone={row.status === "open" ? "warning" : "success"}>{DELETION_STATUS_LABEL[row.status]}</StatusBadge></td>
                  <td>
                    {row.status === "open"
                      ? <Button type="button" variant="destructive" size="small" icon="trash" onClick={() => { setError(""); setTarget(row); }}>{ANONYMISE_COPY.confirm}</Button>
                      : <span className="muted">{row.handledAt ? `${playerDateTime(row.handledAt)}${row.handledBy ? ` by ${row.handledBy}` : ""}` : ""}</span>}
                    {done === row.id && <Alert tone="success">Player anonymised.</Alert>}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
        {rows.filter(row => row.keptContacts.length > 0).map(row => <KeptContacts key={row.id} ids={row.keptContacts} requestedAt={row.requestedAt} />)}
      </Card>
      {target && <ConfirmModal open tone="danger" title={ANONYMISE_COPY.title} description={ANONYMISE_COPY.description} confirmLabel={ANONYMISE_COPY.confirm} busy={busy} error={error}
        onConfirm={() => void anonymise()} onClose={() => setTarget(null)}>
        <p><strong>{target.name}</strong> · {target.email}</p>
        <p>{ANONYMISE_COPY.removed}</p>
        <p>{ANONYMISE_COPY.kept}</p>
        <p>{ANONYMISE_COPY.ghl}</p>
      </ConfirmModal>}
    </div>
  );
}
