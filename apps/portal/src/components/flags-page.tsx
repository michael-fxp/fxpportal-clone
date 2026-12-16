"use client";
import { useState } from "react";
import { useRouter } from "@/lib/router";
import { Alert, Button, Card, DataTable, EmptyState } from "@fxp/design-system";
import { playerDateTime } from "@/lib/dates";
import { failureMessage } from "@/lib/http";
import type { AdminFlagRow } from "@/server/admin-flags";
import { DeclineDecisionButtons } from "./decline-decision";

export const FLAGS_COPY = {
  intro: "Things the team has to look at: short payments, missed check-ins, declined opportunities and late payments. Resolve a flag once it is dealt with.",
  empty: "No open flags.",
  resolve: "Resolve",
  resolveFailed: "The flag could not be resolved. Try again.",
} as const;

const Details = ({ row }: { row: AdminFlagRow }) => (
  <>
    <strong>{row.title}</strong>
    {row.details.map(line => <div key={line} className="muted">{line}</div>)}
  </>
);

/** Issue #592: the staff Flags list (`flags.manage`): open flags oldest first, then the ones resolved lately. */
export function FlagsPage({ open, resolved, zone }: { open: readonly AdminFlagRow[]; resolved: readonly AdminFlagRow[]; zone?: string }) {
  const router = useRouter();
  return <FlagsView open={open} resolved={resolved} zone={zone} onChanged={() => router.refresh()} />;
}

/** The list without the router (rendered alone in tests). The error sits under the Resolve button of the row that failed. */
export function FlagsView({ open, resolved, zone, onChanged }: { open: readonly AdminFlagRow[]; resolved: readonly AdminFlagRow[]; zone?: string; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null), [failed, setFailed] = useState<{ id: string; text: string } | null>(null);
  async function resolve(row: AdminFlagRow) {
    setBusy(row.id); setFailed(null);
    try {
      const response = await fetch(`/api/flags/${encodeURIComponent(row.id)}/resolve`, { method: "POST" });
      if (!response.ok) { setFailed({ id: row.id, text: await failureMessage(response, FLAGS_COPY.resolveFailed) }); return; }
      onChanged();
    } catch { setFailed({ id: row.id, text: "We could not reach the server. Try again." }); }
    finally { setBusy(null); }
  }
  return (
    <div className="admin-grid">
      <Card>
        <h1>Flags</h1>
        <p className="muted">{FLAGS_COPY.intro}</p>
        {open.length === 0 ? <EmptyState>{FLAGS_COPY.empty}</EmptyState> : (
          <DataTable>
            <thead><tr><th scope="col">Player</th><th scope="col">What happened</th><th scope="col">When</th><th scope="col">Action</th></tr></thead>
            <tbody>
              {open.map(row => (
                <tr key={row.id}>
                  <td>{row.href ? <a href={row.href}>{row.name}</a> : row.name}</td>
                  <td><Details row={row} /></td>
                  <td>{playerDateTime(row.createdAt, zone)}</td>
                  <td>
                    {/* Issue #593: a decline waiting for review is decided (Reason accepted or Guarantee ended), which resolves the flag; every other flag is resolved. */}
                    {row.declineId ? <DeclineDecisionButtons declineId={row.declineId} onChanged={onChanged} /> : (
                      <Button type="button" size="small" variant="secondary" icon="check-circle" disabled={busy === row.id} onClick={() => void resolve(row)}>{FLAGS_COPY.resolve}</Button>
                    )}
                    {failed?.id === row.id && <Alert tone="error">{failed.text}</Alert>}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </Card>
      {resolved.length > 0 && (
        <Card>
          <h2>Resolved lately</h2>
          <DataTable>
            <thead><tr><th scope="col">Player</th><th scope="col">What happened</th><th scope="col">When</th><th scope="col">Resolved</th></tr></thead>
            <tbody>
              {resolved.map(row => (
                <tr key={row.id}>
                  <td>{row.name}</td>
                  <td><Details row={row} /></td>
                  <td>{playerDateTime(row.createdAt, zone)}</td>
                  <td>{row.resolvedAt ? playerDateTime(row.resolvedAt, zone) : ""}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </Card>
      )}
    </div>
  );
}
