"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, ConfirmModal, DatePicker, Dropdown, FormField, Modal, RecordDataTable, StatusBadge } from "@fxp/design-system";
import { ALL_LEAGUES, ALL_LEAGUES_LABEL, WINDOWS, WINDOW_STATUSES, windowCountryLabel } from "@/lib/window-dates";
import type { WindowRow } from "@/lib/window-dates";
import { COUNTRIES } from "@/lib/payment-plan";
import { failureMessage } from "@/lib/http";

type Draft = { country: string; window: string; opensOn: string; closesOn: string; status: string };
const blank = (): Draft => ({ country: "", window: "Summer", opensOn: "", closesOn: "", status: "confirmed" });
const COUNTRY_OPTIONS = [{ value: ALL_LEAGUES, label: ALL_LEAGUES_LABEL }, ...COUNTRIES];
const WINDOW_OPTIONS = WINDOWS.map(window => ({ value: window, label: window }));
const STATUS_TONE = { confirmed: "success", estimate: "warning", default: "neutral" } as const;

/**
 * Window Dates (issue #179), admins only (LORE keeps it current): the transfer windows behind the countdown on an unpaid player's Home. Country, window, opens, closes (optional)
 * and status. A country missing from the table, or with no Summer row, uses the "All other leagues" Summer row.
 */
export function WindowDatesPage({ initial }: { initial: WindowRow[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft } | null>(null), [removing, setRemoving] = useState<WindowRow | null>(null);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), [pageSize, setPageSize] = useState(50), [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(initial.length / pageSize)), rows = initial.slice((page - 1) * pageSize, page * pageSize);
  async function send(url: string, method: string, body?: unknown) {
    setBusy(true); setError("");
    try {
      const response = await fetch(url, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      if (!response.ok) { setError(await failureMessage(response, "This could not be saved. Try again.")); return false; }
      router.refresh(); return true;
    } catch { setError("We could not reach the server. Try again."); return false; }
    finally { setBusy(false); }
  }
  async function save() {
    if (!editing) return;
    if (await send(editing.id ? `/api/window-dates/${editing.id}` : "/api/window-dates", editing.id ? "PATCH" : "POST", editing.draft)) setEditing(null);
  }
  const set = (patch: Partial<Draft>) => setEditing(current => current && { ...current, draft: { ...current.draft, ...patch } });
  return (
    <div className="admin-grid">
      <h1>Window Dates</h1>
      <p className="muted">The countdown on an unpaid player&apos;s Home uses the target country&apos;s rows. A country missing here, or with no Summer row, uses the {ALL_LEAGUES_LABEL} Summer row.</p>
      {error && !editing && !removing && <Alert tone="error">{error}</Alert>}
      <RecordDataTable label="Window Dates" rows={rows} rowKey={row => row.id} recordNoun={["window", "windows"]}
        onAdd={() => { setError(""); setEditing({ id: null, draft: blank() }); }} addLabel="Add window"
        pageSize={pageSize} onPageSizeChange={size => { setPageSize(size); setPage(1); }} page={page} pages={pages} total={initial.length} onPageChange={setPage}
        emptyMessage="No windows yet." stackOnMobile
        columns={[
          { key: "country", header: "Country", render: row => windowCountryLabel(row.country) },
          { key: "window", header: "Window", render: row => row.window },
          { key: "opens", header: "Opens", render: row => row.opensOn },
          { key: "closes", header: "Closes", render: row => row.closesOn ?? "No close date" },
          { key: "status", header: "Status", render: row => <StatusBadge tone={STATUS_TONE[row.status]}>{WINDOW_STATUSES.find(status => status.value === row.status)?.label ?? row.status}</StatusBadge> },
        ]}
        rowActions={row => <>
          <Button variant="secondary" size="small" disabled={busy} onClick={() => { setError(""); setEditing({ id: row.id, draft: { country: row.country, window: row.window, opensOn: row.opensOn, closesOn: row.closesOn ?? "", status: row.status } }); }}>Edit</Button>
          <Button variant="clear" size="small" disabled={busy} onClick={() => { setError(""); setRemoving(row); }}>Delete</Button>
        </>} />
      {editing && (
        <Modal open onClose={() => setEditing(null)} title={editing.id ? "Edit window" : "Add window"}
          footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button><Button disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</Button></>}>
          <div className="fxp-stack">
            <FormField label="Country" required><Dropdown name="country" options={COUNTRY_OPTIONS} placeholder="Choose a country" value={editing.draft.country} onChange={country => set({ country })} /></FormField>
            <FormField label="Window" required><Dropdown name="window" options={WINDOW_OPTIONS} value={editing.draft.window} onChange={window => set({ window })} /></FormField>
            <FormField label="Opens" required><DatePicker name="opensOn" value={editing.draft.opensOn} onChange={opensOn => set({ opensOn })} /></FormField>
            <FormField label="Closes" help="Leave empty when the window has no close date."><DatePicker name="closesOn" value={editing.draft.closesOn} onChange={closesOn => set({ closesOn })} /></FormField>
            <FormField label="Status" required><Dropdown name="status" options={WINDOW_STATUSES} value={editing.draft.status} onChange={status => set({ status })} /></FormField>
            {error && <Alert tone="error">{error}</Alert>}
          </div>
        </Modal>
      )}
      {removing && (
        <ConfirmModal open title="Delete this window?" tone="danger" confirmLabel="Delete" busy={busy} error={error || undefined}
          description={`${windowCountryLabel(removing.country)}, ${removing.window}, opens ${removing.opensOn}.`}
          onClose={() => setRemoving(null)} onConfirm={() => void send(`/api/window-dates/${removing.id}`, "DELETE").then(done => { if (done) setRemoving(null); })} />
      )}
    </div>
  );
}
