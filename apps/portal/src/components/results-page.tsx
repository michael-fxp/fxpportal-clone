"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Checkbox, Dropdown, FormField, Input, Modal, RecordDataTable, StatusBadge } from "@fxp/design-system";
import { LEVEL_OPTIONS } from "@/lib/registration";
import { RESULT_OUTCOMES, outcomeLabel, resultMonth } from "@/lib/results";
import type { Result } from "@/lib/results";
import { COUNTRIES, countryName } from "@/lib/payment-plan";
import { failureMessage } from "@/lib/http";

type Draft = { label: string; country: string; levelTier: string; outcome: string; month: string; permissionConfirmed: boolean };
const blank = (): Draft => ({ label: "", country: "", levelTier: "", outcome: "signed", month: "", permissionConfirmed: false });

/**
 * The Results list (issue #184), admins only: the source of the "Results from FXP players" an unpaid player sees. Create, edit and archive; no delete.
 * First name or initials only: the form has no field for a surname, club, salary or contact. Permission is unticked by default; only confirmed, live rows are shown.
 */
export function ResultsPage({ initial }: { initial: Result[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft } | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [pageSize, setPageSize] = useState(50), [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(initial.length / pageSize)), rows = initial.slice((page - 1) * pageSize, page * pageSize);
  async function send(url: string, method: string, body: unknown) {
    setBusy(true); setError("");
    try {
      const response = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) { setError(await failureMessage(response, "This could not be saved. Try again.")); return false; }
      router.refresh(); return true;
    } catch { setError("We could not reach the server. Try again."); return false; }
    finally { setBusy(false); }
  }
  async function save() {
    if (!editing) return;
    if (await send(editing.id ? `/api/results/${editing.id}` : "/api/results", editing.id ? "PATCH" : "POST", editing.draft)) setEditing(null);
  }
  const set = (patch: Partial<Draft>) => setEditing(current => current && { ...current, draft: { ...current.draft, ...patch } });
  return (
    <div className="admin-grid">
      <h1>Results</h1>
      <p className="muted">Unpaid players see up to 3 results: from their region when it has 3 or more, otherwise FXP&apos;s 3 strongest. Only results with the player&apos;s permission confirmed are shown. Enter a first name or initials only; never a surname, a club or a salary.</p>
      {error && !editing && <Alert tone="error">{error}</Alert>}
      <RecordDataTable label="Results" rows={rows} rowKey={row => row.id} recordNoun={["result", "results"]}
        onAdd={() => { setError(""); setEditing({ id: null, draft: blank() }); }} addLabel="Add result"
        pageSize={pageSize} onPageSizeChange={size => { setPageSize(size); setPage(1); }} page={page} pages={pages} total={initial.length} onPageChange={setPage}
        emptyMessage="No results yet." stackOnMobile
        columns={[
          { key: "month", header: "Month", render: row => resultMonth(row.month) },
          { key: "label", header: "Player", render: row => row.label },
          { key: "country", header: "Country", render: row => countryName(row.country) },
          { key: "level", header: "Level tier", render: row => row.levelTier },
          { key: "outcome", header: "Outcome", render: row => outcomeLabel(row.outcome) },
          { key: "permission", header: "Permission", render: row => row.permissionConfirmed ? <StatusBadge tone="success">Confirmed</StatusBadge> : <StatusBadge tone="warning">Not confirmed</StatusBadge> },
          { key: "status", header: "Status", render: row => row.archived ? <StatusBadge>Archived</StatusBadge> : <StatusBadge tone="success">Live</StatusBadge> },
        ]}
        rowActions={row => <>
          <Button variant="secondary" size="small" disabled={busy} onClick={() => { setError(""); setEditing({ id: row.id, draft: { label: row.label, country: row.country, levelTier: row.levelTier, outcome: row.outcome, month: row.month, permissionConfirmed: row.permissionConfirmed } }); }}>Edit</Button>
          <Button variant="clear" size="small" disabled={busy} onClick={() => void send(`/api/results/${row.id}`, "PATCH", { archived: !row.archived })}>{row.archived ? "Restore" : "Archive"}</Button>
        </>} />
      {editing && (
        <Modal open onClose={() => setEditing(null)} title={editing.id ? "Edit result" : "Add result"}
          footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button><Button disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</Button></>}>
          <div className="fxp-stack">
            <FormField label="First name or initials" required><Input name="label" value={editing.draft.label} maxLength={20} autoComplete="off" onChange={event => set({ label: event.target.value })} /></FormField>
            <FormField label="Country" required><Dropdown name="country" options={COUNTRIES} placeholder="Choose a country" value={editing.draft.country} onChange={country => set({ country })} /></FormField>
            <FormField label="Level tier" required><Dropdown name="levelTier" options={LEVEL_OPTIONS} placeholder="Choose a tier" value={editing.draft.levelTier} onChange={levelTier => set({ levelTier })} /></FormField>
            <FormField label="Outcome" required><Dropdown name="outcome" options={RESULT_OUTCOMES} value={editing.draft.outcome} onChange={outcome => set({ outcome })} /></FormField>
            <FormField label="Month" required><Input type="month" name="month" value={editing.draft.month} onChange={event => set({ month: event.target.value })} /></FormField>
            <Checkbox name="permissionConfirmed" label="The player gave permission to show this result" description="Unticked results are never shown to players."
              checked={editing.draft.permissionConfirmed} onChange={event => set({ permissionConfirmed: event.target.checked })} />
            {error && <Alert tone="error">{error}</Alert>}
          </div>
        </Modal>
      )}
    </div>
  );
}
