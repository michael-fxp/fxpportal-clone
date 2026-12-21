"use client";
import { useState } from "react";
import { useRouter } from "@/lib/router";
import { Alert, Button, Card, Checkbox, ConfirmModal, DataTable, EmptyState, StatusBadge } from "@fxp/design-system";
import { playerDate } from "@/lib/dates";
import { failureMessage } from "@/lib/http";
import { STATE_LABEL, STATE_TONE, WHATSAPP_MANUAL } from "@/lib/checkins";
import type { CheckinRow } from "@/server/checkins";

/** The words of the list's actions and their confirm dialogs. */
export const CHECKINS_COPY = {
  intro: "Live players' bi-weekly check-ins. A player is flagged after two missed check-ins in a row with no opportunity request in 30 days.",
  flaggedOnly: "Flagged only",
  finalNotice: "Send final notice",
  finalTitle: "Send the final notice?",
  finalBody: "The player gets an in-app notice and an email saying their program status may change. Nothing else changes.",
  finalDone: "Final notice sent.",
  complete: "Mark complete",
  completeTitle: "Mark this player complete?",
  completeBody: "This moves the player to Completed Players, as Mark complete on the Players list does. Check-ins stop.",
  completeDone: "Player marked complete.",
} as const;

type Pending = { row: CheckinRow; action: "final-notice" | "complete" };

/** Issue #265: the staff Check-ins list (`checkins.manage`): one row per live player, flagged first; the final notice and Mark complete behind a confirm dialog. */
export function CheckinsPage({ rows, zone }: { rows: readonly CheckinRow[]; zone?: string }) {
  const router = useRouter();
  return <CheckinsView rows={rows} zone={zone} onChanged={() => router.refresh()} />;
}

/** The list without the router (rendered alone in tests). Each notice sits under the button of the row that triggered it. */
export function CheckinsView({ rows, zone, onChanged, initialFlagged = false }: { rows: readonly CheckinRow[]; zone?: string; onChanged: () => void; initialFlagged?: boolean }) {
  const [flaggedOnly, setFlaggedOnly] = useState(initialFlagged), [pending, setPending] = useState<Pending | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [done, setDone] = useState<{ accountId: string; text: string } | null>(null);
  const shown = flaggedOnly ? rows.filter(row => row.flagged) : rows;

  async function runPending() {
    if (!pending) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/checkins/${encodeURIComponent(pending.row.accountId)}/${pending.action}`, { method: "POST" });
      if (!response.ok) { setError(await failureMessage(response, "The change could not be saved. Try again.")); return; }
      const body = await response.json().catch(() => ({})) as { emailStatus?: string };
      const text = pending.action === "complete" ? CHECKINS_COPY.completeDone : `${CHECKINS_COPY.finalDone}${body.emailStatus && body.emailStatus !== "sent" ? " The email was not sent: check the address or send it by hand." : ""}`;
      setDone({ accountId: pending.row.accountId, text }); setPending(null); onChanged();
    } catch { setError("We could not reach the server. Try again."); }
    finally { setBusy(false); }
  }

  return (
    <div className="admin-grid">
      <Card>
        <h1>Check-ins</h1>
        <p className="muted">{CHECKINS_COPY.intro}</p>
        <Checkbox label={CHECKINS_COPY.flaggedOnly} checked={flaggedOnly} onChange={event => setFlaggedOnly(event.target.checked)} />
        {shown.length === 0 ? <EmptyState>{flaggedOnly ? "No flagged players." : "No live players yet."}</EmptyState> : (
          <DataTable>
            <thead><tr><th scope="col">Player</th><th scope="col">Last answer</th><th scope="col">Misses in a row</th><th scope="col">State</th><th scope="col">Action</th></tr></thead>
            <tbody>
              {shown.map(row => (
                <tr key={row.accountId}>
                  <td>{row.contactId ? <a href={`/players/${encodeURIComponent(row.contactId)}`}>{row.name}</a> : row.name}{row.email && <><br /><span className="muted">{row.email}</span></>}</td>
                  <td>{row.lastAnsweredAt ? playerDate(row.lastAnsweredAt, zone) : "Never"}</td>
                  <td>{row.misses}</td>
                  <td>
                    <StatusBadge tone={STATE_TONE[row.state]}>{STATE_LABEL[row.state]}</StatusBadge>
                    {row.state === "on_hold" && row.hold && <><br /><span className="muted">Until {playerDate(`${row.hold.endsOn}T12:00:00Z`)}</span></>}
                    {row.state === "final_notice_sent" && row.finalNoticeAt && <><br /><span className="muted">{playerDate(row.finalNoticeAt, zone)}</span></>}
                  </td>
                  <td>
                    {(row.state === "final_notice_due" || row.state === "final_notice_sent") && (
                      <div className="fxp-stack">
                        {row.state === "final_notice_due" && <Button type="button" size="small" icon="paper-plane" onClick={() => { setError(""); setPending({ row, action: "final-notice" }); }}>{CHECKINS_COPY.finalNotice}</Button>}
                        <span className="muted">{WHATSAPP_MANUAL}</span>
                        <Button type="button" size="small" variant="secondary" icon="check-circle" onClick={() => { setError(""); setPending({ row, action: "complete" }); }}>{CHECKINS_COPY.complete}</Button>
                      </div>
                    )}
                    {done?.accountId === row.accountId && <Alert tone="success">{done.text}</Alert>}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </Card>
      {pending && <ConfirmModal open tone={pending.action === "complete" ? "danger" : "brand"} busy={busy} error={error} onConfirm={() => void runPending()} onClose={() => setPending(null)}
        title={pending.action === "complete" ? CHECKINS_COPY.completeTitle : CHECKINS_COPY.finalTitle}
        description={pending.action === "complete" ? CHECKINS_COPY.completeBody : CHECKINS_COPY.finalBody}
        confirmLabel={pending.action === "complete" ? CHECKINS_COPY.complete : CHECKINS_COPY.finalNotice}>
        <p><strong>{pending.row.name}</strong>{pending.row.email ? ` · ${pending.row.email}` : ""}</p>
      </ConfirmModal>}
    </div>
  );
}
