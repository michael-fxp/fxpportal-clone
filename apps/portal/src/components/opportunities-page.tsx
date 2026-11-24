"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, DatePicker, Dropdown, FormField, Modal, RecordDataTable, StatusBadge } from "@fxp/design-system";
import { LEVEL_OPTIONS } from "@/lib/registration";
import { OPPORTUNITY_KINDS, PASSPORT_REQUIREMENTS } from "@/lib/opportunities";
import type { Opportunity } from "@/lib/opportunities";
import { COUNTRIES, countryName } from "@/lib/payment-plan";
import { POSITION_OPTIONS, positionName } from "@/lib/player-detail";
import { failureMessage } from "@/lib/http";

type Draft = { country: string; levelTier: string; position: string; kind: string; opportunityOn: string; passport: string };
const blank = (): Draft => ({ country: "", levelTier: "", position: "", kind: "trial", opportunityOn: "", passport: "any" });
const label = (options: readonly { value: string; label: string }[], value: string) => options.find(option => option.value === value)?.label ?? value;

/**
 * The Opportunities log (issue #179), admins only: the source of the "Recent opportunities" an unpaid player sees. Create, edit and archive; no delete.
 * No club name and no salary: the form has no field for either.
 */
export function OpportunitiesPage({ initial }: { initial: Opportunity[] }) {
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
    if (await send(editing.id ? `/api/opportunities/${editing.id}` : "/api/opportunities", editing.id ? "PATCH" : "POST", editing.draft)) setEditing(null);
  }
  const set = (patch: Partial<Draft>) => setEditing(current => current && { ...current, draft: { ...current.draft, ...patch } });
  return (
    <div className="admin-grid">
      <h1>Opportunities log</h1>
      <p className="muted">Unpaid players see up to 3 opportunities from the last 60 days that match their position, level tier and passport. Never enter a club name or a salary.</p>
      {error && !editing && <Alert tone="error">{error}</Alert>}
      <RecordDataTable label="Opportunities log" rows={rows} rowKey={row => row.id} recordNoun={["opportunity", "opportunities"]}
        onAdd={() => { setError(""); setEditing({ id: null, draft: blank() }); }} addLabel="Add opportunity"
        pageSize={pageSize} onPageSizeChange={size => { setPageSize(size); setPage(1); }} page={page} pages={pages} total={initial.length} onPageChange={setPage}
        emptyMessage="No opportunities yet." stackOnMobile
        columns={[
          { key: "date", header: "Date", render: row => row.opportunityOn },
          { key: "country", header: "Country", render: row => countryName(row.country) },
          { key: "level", header: "Level tier", render: row => row.levelTier },
          { key: "position", header: "Position", render: row => positionName(row.position) },
          { key: "kind", header: "Trial or signing", render: row => label(OPPORTUNITY_KINDS, row.kind) },
          { key: "passport", header: "Passport", render: row => label(PASSPORT_REQUIREMENTS, row.passport) },
          { key: "status", header: "Status", render: row => row.archived ? <StatusBadge>Archived</StatusBadge> : <StatusBadge tone="success">Live</StatusBadge> },
        ]}
        rowActions={row => <>
          <Button variant="secondary" size="small" disabled={busy} onClick={() => { setError(""); setEditing({ id: row.id, draft: { country: row.country, levelTier: row.levelTier, position: row.position, kind: row.kind, opportunityOn: row.opportunityOn, passport: row.passport } }); }}>Edit</Button>
          <Button variant="clear" size="small" disabled={busy} onClick={() => void send(`/api/opportunities/${row.id}`, "PATCH", { archived: !row.archived })}>{row.archived ? "Restore" : "Archive"}</Button>
        </>} />
      {editing && (
        <Modal open onClose={() => setEditing(null)} title={editing.id ? "Edit opportunity" : "Add opportunity"}
          footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button><Button disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</Button></>}>
          <div className="fxp-stack">
            <FormField label="Country" required><Dropdown name="country" options={COUNTRIES} placeholder="Choose a country" value={editing.draft.country} onChange={country => set({ country })} /></FormField>
            <FormField label="Level tier" required><Dropdown name="levelTier" options={LEVEL_OPTIONS} placeholder="Choose a tier" value={editing.draft.levelTier} onChange={levelTier => set({ levelTier })} /></FormField>
            <FormField label="Position" required><Dropdown name="position" options={POSITION_OPTIONS} placeholder="Choose a position" value={editing.draft.position} onChange={position => set({ position })} /></FormField>
            <FormField label="Trial or signing" required><Dropdown name="kind" options={OPPORTUNITY_KINDS} value={editing.draft.kind} onChange={kind => set({ kind })} /></FormField>
            <FormField label="Opportunity date" required><DatePicker name="opportunityOn" value={editing.draft.opportunityOn} onChange={opportunityOn => set({ opportunityOn })} /></FormField>
            <FormField label="Passport requirement" required><Dropdown name="passport" options={PASSPORT_REQUIREMENTS} value={editing.draft.passport} onChange={passport => set({ passport })} /></FormField>
            {error && <Alert tone="error">{error}</Alert>}
          </div>
        </Modal>
      )}
    </div>
  );
}
