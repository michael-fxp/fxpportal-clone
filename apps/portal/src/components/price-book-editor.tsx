"use client";
import { useState } from "react";
import { ActionGroup, ActionStack, Alert, Button, Card, DataTable, Dropdown, FormField, Input, MoneyInput, StatusBadge } from "@fxp/design-system";
import { PRICE_PROGRAMS, bookEuro, programLabel } from "@/lib/price-book";
import type { PriceRow } from "@/lib/price-book";
import { normalizeAmount } from "@/lib/onboarding";
import type { PriceBook } from "@/server/price-book";

type Draft = { id?: string; listName: string; program: string; full: string; first: string; second: string; status: "active" | "archived" };
const blank = (): Draft => ({ listName: "", program: "", full: "", first: "", second: "", status: "active" });
const units = (minor: number) => normalizeAmount(String(minor / 100));
const draftOf = (row: PriceRow): Draft => ({ id: row.id, listName: row.listName, program: row.program, full: units(row.fullMinor), first: units(row.firstMinor), second: units(row.secondMinor), status: row.archived ? "archived" : "active" });
const STATUS_OPTIONS = [{ value: "active", label: "Active" }, { value: "archived", label: "Archived" }];

/**
 * The Price Book (issue #174), for admins: every row (price list, the closers assigned to it, program, full price, first and second payment, active or archived), a form to add
 * or edit a row, and each closer's list. Saved with POST /api/price-book; the server checks the admin and every value. Editing a row never changes a live offer.
 */
export function PriceBookEditor({ initial }: { initial: PriceBook }) {
  const [book, setBook] = useState(initial), [draft, setDraft] = useState<Draft>(blank());
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string; at: "row" | "closers" } | null>(null), [busy, setBusy] = useState(false);
  const closersOf = (listId: string) => book.closers.filter(closer => closer.listId === listId).map(closer => closer.name || closer.email);
  async function post(body: Record<string, unknown>, done: string, at: "row" | "closers") {
    setBusy(true); setMessage(null);
    try {
      const response = await fetch("/api/price-book", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({})) as { book?: PriceBook; error?: string };
      if (response.ok && data.book) { setBook(data.book); setMessage({ tone: "success", text: done, at }); if (at === "row") setDraft(blank()); }
      else setMessage({ tone: "error", text: data.error || "The Price Book could not be saved. Try again.", at });
    } catch { setMessage({ tone: "error", text: "We could not reach the server. Try again.", at }); }
    finally { setBusy(false); }
  }
  const save = () => post({ action: "save_row", row: { ...(draft.id ? { id: draft.id } : {}), listName: draft.listName, program: draft.program, full: draft.full, first: draft.first, second: draft.second, archived: draft.status === "archived" } },
    draft.id ? "Row saved. Live offers keep the price they were made with." : "Row added.", "row");
  const money = (key: "full" | "first" | "second", label: string) => (
    <FormField label={label} required>
      <MoneyInput name={`price-${key}`} value={draft[key]} maxLength={16} currency="EUR" currencies={["EUR"]} onCurrencyChange={() => undefined} onChange={value => setDraft({ ...draft, [key]: value })} />
    </FormField>
  );
  const notice = (at: "row" | "closers") => message?.at === at ? <Alert tone={message.tone}>{message.text}</Alert> : null;
  return (
    <div className="admin-grid">
      <Card>
        <h2>Price Book</h2>
        <p className="muted">Each closer offers only the active rows of their price list. Prices are in EUR. The split total may be higher than the full price.</p>
        <DataTable>
          <thead><tr><th>Price list</th><th>Closers</th><th>Program</th><th>Full price</th><th>First payment</th><th>Second payment</th><th>Status</th><th><span className="sr-only">Edit</span></th></tr></thead>
          <tbody>
            {book.rows.map(row => (
              <tr key={row.id}>
                <td>{row.listName}</td>
                <td>{closersOf(row.listId).join(", ") || <span className="muted">None</span>}</td>
                <td>{programLabel(row.program)}</td>
                <td className="fxp-figure">{bookEuro(row.fullMinor)}</td>
                <td className="fxp-figure">{bookEuro(row.firstMinor)}</td>
                <td className="fxp-figure">{bookEuro(row.secondMinor)}</td>
                <td><StatusBadge tone={row.archived ? "neutral" : "success"}>{row.archived ? "Archived" : "Active"}</StatusBadge></td>
                <td><Button type="button" variant="clear" size="small" icon="edit" disabled={busy} aria-label={`Edit ${row.listName} ${programLabel(row.program)}`} onClick={() => { setDraft(draftOf(row)); setMessage(null); }}>Edit</Button></td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      </Card>
      <Card>
        <h2>{draft.id ? "Edit row" : "Add row"}</h2>
        <form className="fxp-stack" aria-label={draft.id ? "Edit price row" : "Add price row"} onSubmit={event => { event.preventDefault(); void save(); }}>
          <div className="wizard-grid">
            <FormField label="Price list name" required help="A new name makes a new price list.">
              <Input name="listName" value={draft.listName} maxLength={80} list="price-list-names" placeholder="Main" onChange={event => setDraft({ ...draft, listName: event.target.value })} />
            </FormField>
            <datalist id="price-list-names">{book.lists.map(list => <option key={list.id} value={list.name} />)}</datalist>
            <FormField label="Program" required><Dropdown name="program" options={PRICE_PROGRAMS} placeholder="Choose a program" value={draft.program} onChange={value => setDraft({ ...draft, program: value })} /></FormField>
            {money("full", "Full price")}
            {money("first", "First payment")}
            {money("second", "Second payment")}
            <FormField label="Status" required><Dropdown name="status" options={STATUS_OPTIONS} value={draft.status} onChange={value => setDraft({ ...draft, status: value as Draft["status"] })} /></FormField>
          </div>
          <ActionStack notice={notice("row")}>
            <ActionGroup label="Row actions">
              <Button type="submit" disabled={busy} icon={draft.id ? "check" : "plus"}>{busy ? "Saving…" : draft.id ? "Save row" : "Add row"}</Button>
              {draft.id && <Button type="button" variant="secondary" disabled={busy} onClick={() => { setDraft(blank()); setMessage(null); }}>Cancel</Button>}
            </ActionGroup>
          </ActionStack>
        </form>
      </Card>
      <Card>
        <h2>Closers</h2>
        <p className="muted">Assign each closer to one price list. A closer with no list cannot send an offer.</p>
        <div className="fxp-stack">
          {book.closers.map(closer => (
            <FormField key={closer.id} label={closer.name || closer.email} help={closer.name ? closer.email : undefined}>
              <Dropdown name={`list-${closer.id}`} options={[{ value: "", label: "No list" }, ...book.lists.map(list => ({ value: list.id, label: list.name }))]} value={closer.listId ?? ""} disabled={busy}
                onChange={value => void post({ action: "assign", accountId: closer.id, listId: value || null }, `${closer.name || closer.email} now uses ${book.lists.find(list => list.id === value)?.name ?? "no list"}.`, "closers")} />
            </FormField>
          ))}
          {notice("closers")}
        </div>
      </Card>
    </div>
  );
}
