"use client";
import { useState } from "react";
import { useRouter } from "@/lib/router";
import { Alert, Button, Card, DataTable, DatePicker, EmptyState, FieldGrid, FormField, Input, StatusBadge } from "@fxp/design-system";
import { playerDate, playerDateTime } from "@/lib/dates";
import { failureMessage } from "@/lib/http";
import { CHECKIN_QUESTIONS, HOLD_REASON_MAX, OUTCOME_LABEL, STATE_LABEL, STATE_TONE } from "@/lib/checkins";
import type { CheckinOutcome } from "@/lib/checkins";
import type { AdminCheckins, AdminCycle } from "@/server/checkins";

const OUTCOME_TONE: Record<CheckinOutcome, "neutral" | "success" | "warning" | "danger" | "info"> = {
  open: "info", answered: "success", missed: "danger", skipped_engaged: "success", skipped_hold: "neutral",
};
const day = (value: string) => playerDate(`${value}T12:00:00Z`);

/** The answers of one cycle in words: "Games 2 · Minutes 160 · News: … · Needs: …". */
export function answersText(cycle: Pick<AdminCycle, "answers">): string {
  if (!cycle.answers) return "";
  return CHECKIN_QUESTIONS.map(question => {
    const value = cycle.answers![question.key];
    return value === "" ? "" : `${question.label}: ${value}`;
  }).filter(Boolean).join(" · ");
}

/**
 * Issue #265: the Check-ins card on /players/<contact id> (`checkins.manage`): the state and misses in a row, past cycles with their answers, holds (add one, end one early)
 * and the final notices sent. Each notice sits under the button that triggered it.
 * Player Detail Stitch mockup (portal 0.118.0): `part="checkins"` is the state, cycles and final notices; `part="holds"` is the holds and the Add hold form, as its own card
 * under Check-ins and Manager. The default shows both, as before.
 */
export function CheckinsAdminCard({ data, today, part = "all" }: { data: AdminCheckins; today: string; part?: "all" | "checkins" | "holds" }) {
  const router = useRouter();
  const [form, setForm] = useState({ startsOn: today, endsOn: "", reason: "" }), [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ at: string; tone: "error" | "success"; text: string } | null>(null);
  async function send(at: string, method: "POST" | "PATCH", body: unknown, done: string) {
    setBusy(at); setNotice(null);
    try {
      const response = await fetch(`/api/checkins/${encodeURIComponent(data.accountId)}/holds`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) { setNotice({ at, tone: "error", text: await failureMessage(response, "The change could not be saved. Try again.") }); return; }
      setNotice({ at, tone: "success", text: done });
      if (method === "POST") setForm({ startsOn: today, endsOn: "", reason: "" });
      router.refresh();
    } catch { setNotice({ at, tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(""); }
  }
  const noticeAt = (at: string) => (notice?.at === at ? <Alert tone={notice.tone}>{notice.text}</Alert> : null);
  const row = data.row;
  const checkins = part !== "holds", holds = part !== "checkins";
  return (
    <Card>
      {checkins && <>
      <h2 className="section-title">Check-ins</h2>
      {row
        ? <p><StatusBadge tone={STATE_TONE[row.state]}>{STATE_LABEL[row.state]}</StatusBadge> <span className="muted">Misses in a row: {row.misses}. Last answer: {row.lastAnsweredAt ? playerDate(row.lastAnsweredAt) : "never"}.</span></p>
        : <p className="muted">Check-ins start 14 days after a new-flow player&apos;s profile goes live.</p>}
      {data.cycles.length === 0 ? <EmptyState>No check-ins yet.</EmptyState> : (
        <DataTable>
          <thead><tr><th scope="col">Cycle</th><th scope="col">Outcome</th><th scope="col">Answers</th></tr></thead>
          <tbody>
            {data.cycles.map(cycle => (
              <tr key={cycle.id}>
                <td>{day(cycle.cycleOn)}</td>
                <td><StatusBadge tone={OUTCOME_TONE[cycle.outcome]}>{OUTCOME_LABEL[cycle.outcome]}</StatusBadge>{cycle.answeredAt && <><br /><span className="muted">{playerDateTime(cycle.answeredAt)}</span></>}</td>
                <td>{answersText(cycle) || <span className="muted">None</span>}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
      </>}
      {holds && <>
      {part === "holds" ? <h2 className="section-title">Holds</h2> : <h3 className="section-title">Holds</h3>}
      {data.holds.length === 0 ? <p className="muted">No holds.</p> : (
        <div className="fxp-stack">
          {data.holds.map(hold => (
            <div key={hold.id}>
              <p>{day(hold.startsOn)} to {day(hold.endsOn)}: {hold.reason} <span className="muted">({hold.endedAt ? `ended ${playerDate(hold.endedAt)}` : hold.active ? "active" : hold.endsOn < today ? "over" : "upcoming"}{hold.createdBy ? `, added by ${hold.createdBy}` : ""})</span></p>
              {!hold.endedAt && hold.endsOn >= today && <Button type="button" size="small" variant="secondary" loading={busy === hold.id} disabled={!!busy} onClick={() => void send(hold.id, "PATCH", { holdId: hold.id }, "Hold ended.")}>End hold</Button>}
              {noticeAt(hold.id)}
            </div>
          ))}
        </div>
      )}
      <div className="fxp-stack">
        <FieldGrid columns={3}>
          <FormField label="Hold from" required><DatePicker value={form.startsOn} onChange={value => setForm(current => ({ ...current, startsOn: value }))} /></FormField>
          <FormField label="Hold to" required><DatePicker value={form.endsOn} min={form.startsOn || today} onChange={value => setForm(current => ({ ...current, endsOn: value }))} /></FormField>
          <FormField label="Reason" required><Input value={form.reason} maxLength={HOLD_REASON_MAX} onChange={event => setForm(current => ({ ...current, reason: event.target.value }))} /></FormField>
        </FieldGrid>
        <div><Button type="button" size="small" icon="pause" loading={busy === "add"} disabled={!!busy || !form.startsOn || !form.endsOn || !form.reason.trim()} onClick={() => void send("add", "POST", form, "Hold added.")}>Add hold</Button></div>
        {noticeAt("add")}
      </div>
      </>}
      {checkins && data.finalNotices.length > 0 && (
        <>
          <h3 className="section-title">Final notices</h3>
          <ul>{data.finalNotices.map(item => <li key={item.sentAt}>{playerDateTime(item.sentAt)}{item.by ? ` by ${item.by}` : ""} · email {item.emailStatus}</li>)}</ul>
        </>
      )}
    </Card>
  );
}
