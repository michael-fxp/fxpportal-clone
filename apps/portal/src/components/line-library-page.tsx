"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Checkbox, Dropdown, FormField, Input, Modal, RecordDataTable, StatusBadge, TextareaField } from "@fxp/design-system";
import { FIX_GROUPS, LINE_MAX, validateLineEdit } from "@/lib/line-library";
import type { StruggleLine } from "@/lib/line-library";
import { failureMessage } from "@/lib/http";

type Draft = { problemLine: string; fixLine: string; fixGroup: string; sortOrder: string; active: boolean };
const draftOf = (line: StruggleLine): Draft => ({ problemLine: line.problemLine, fixLine: line.fixLine, fixGroup: String(line.fixGroup), sortOrder: String(line.sortOrder), active: line.active });
const groupLabel = (group: number) => FIX_GROUPS.find(item => item.value === String(group))?.label ?? String(group);

/**
 * The Line library (issue #199, Addendum A4), admins only: the approved problem and fix line of each struggle the letter may print. Edit only: the 9 rows are fixed (no add, no
 * delete) and so are their labels. An inactive row is not offered on the closer form; saved player records keep it. Edits apply to new letters only.
 */
export function LineLibraryPage({ initial }: { initial: StruggleLine[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<{ line: StruggleLine; draft: Draft } | null>(null), [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), [pageSize, setPageSize] = useState(50);
  async function save() {
    if (!editing) return;
    const body = { ...editing.draft, fixGroup: Number(editing.draft.fixGroup), sortOrder: editing.draft.sortOrder.trim() === "" ? "" : Number(editing.draft.sortOrder) };
    const checked = validateLineEdit(body);
    setErrors(checked.errors); setError("");
    if (!checked.edit) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/line-library/${editing.line.key}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(checked.edit) });
      if (!response.ok) {
        const sent = await response.clone().json().catch(() => ({})) as { errors?: Record<string, string> };
        if (sent.errors) setErrors(sent.errors); else setError(await failureMessage(response, "This could not be saved. Try again."));
        return;
      }
      setEditing(null); router.refresh();
    } catch { setError("We could not reach the server. Try again."); }
    finally { setBusy(false); }
  }
  const set = (patch: Partial<Draft>) => setEditing(current => current && { ...current, draft: { ...current.draft, ...patch } });
  const open = (line: StruggleLine) => { setError(""); setErrors({}); setEditing({ line, draft: draftOf(line) }); };
  return (
    <div className="admin-grid">
      <h1>Line library</h1>
      <p className="muted">The approved lines the Acceptance Letter uses for each struggle. Write each line as the letter table prints it (capital letter first; a fix line ends with a full stop). The letter shows at most 3 struggles, the first in sort order. In the opening paragraph the lines go mid-sentence (lower case first, no full stop) and fixes print in group order (1, then 2, then 3); two fixes in the same group print in sort order. An inactive struggle is not offered on the closer form. Edits apply to new letters only: a letter already sent keeps its text.</p>
      {error && !editing && <Alert tone="error">{error}</Alert>}
      <RecordDataTable label="Line library" rows={initial} rowKey={row => row.key} recordNoun={["line", "lines"]} emptyMessage="No lines." stackOnMobile
        pageSize={pageSize} onPageSizeChange={setPageSize}
        columns={[
          { key: "order", header: "Order", render: row => row.sortOrder },
          { key: "label", header: "Struggle", render: row => row.label },
          { key: "problem", header: "Problem line", render: row => row.problemLine },
          { key: "fix", header: "Fix line", render: row => row.fixLine },
          { key: "group", header: "Group", render: row => groupLabel(row.fixGroup) },
          { key: "status", header: "Status", render: row => row.active ? <StatusBadge tone="success">Active</StatusBadge> : <StatusBadge>Inactive</StatusBadge> },
        ]}
        rowActions={row => <Button variant="secondary" size="small" disabled={busy} onClick={() => open(row)}>Edit</Button>} />
      {editing && (
        <Modal open onClose={() => setEditing(null)} title={`Edit: ${editing.line.label}`}
          footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button><Button disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</Button></>}>
          <div className="fxp-stack">
            <FormField label="Problem line" required error={errors.problemLine} help="As the letter table prints it, for example: Your passport limits some leagues">
              <TextareaField name="problemLine" rows={2} maxLength={LINE_MAX} value={editing.draft.problemLine} onChange={event => set({ problemLine: event.target.value })} />
            </FormField>
            <FormField label="Fix line" required error={errors.fixLine} help="As the letter table prints it, with the full stop.">
              <TextareaField name="fixLine" rows={2} maxLength={LINE_MAX} value={editing.draft.fixLine} onChange={event => set({ fixLine: event.target.value })} />
            </FormField>
            <FormField label="Fix order group" required error={errors.fixGroup}>
              <Dropdown name="fixGroup" options={FIX_GROUPS} value={editing.draft.fixGroup} onChange={fixGroup => set({ fixGroup })} />
            </FormField>
            <FormField label="Sort order" required error={errors.sortOrder} help="Lower numbers come first on the closer form and in the letter table, and first within a group in the opening.">
              <Input type="number" name="sortOrder" min={0} max={999} step={1} value={editing.draft.sortOrder} onChange={event => set({ sortOrder: event.target.value })} />
            </FormField>
            <Checkbox name="active" label="Active" description="Inactive struggles are not offered on the closer form. Saved player records keep them."
              checked={editing.draft.active} onChange={event => set({ active: event.target.checked })} />
            {error && <Alert tone="error">{error}</Alert>}
          </div>
        </Modal>
      )}
    </div>
  );
}
