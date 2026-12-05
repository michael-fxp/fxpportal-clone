"use client";
import { useMemo, useState } from "react";
import { Alert, Button, CheckboxGroup, DashboardHeader, DataTable, Dropdown, FormField, FormGroup, FormSection, Input, Modal, ModalFooter, MoneyInput, SearchField, SegmentedControl, TablePagination, ToneChip } from "@fxp/design-system";
import { FIXED_CURRENCIES, MODE_OPTIONS, PRICE_PROGRAMS, bookEuro, bookMoney, modeLabel, programLabel, rowPriceLabel } from "@/lib/price-book";
import type { FixedPrice, PriceCloser, PriceList, PriceRow } from "@/lib/price-book";
import type { PriceMode } from "@/lib/fx";
import { blankFixedDraft, blankRowDraft, closerIdsForList, closerOptionDescription, closersForList, filterPriceRows, findListByName, fixedDraftOf, paginateItems, rowDraftOf, saveFixedPriceFlow, savePriceRowFlow, switchCurrencyModeFlow } from "@/lib/price-book-ui";
import type { FixedDraft, PriceBookPoster, ProgramFilter, RowDraft } from "@/lib/price-book-ui";
import type { PriceBook } from "@/server/price-book";

const STATUS_OPTIONS = [{ value: "active", label: "Active" }, { value: "archived", label: "Archived" }];
const PROGRAM_FILTER_OPTIONS: readonly { value: ProgramFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "one_window", label: "One Window" },
  { value: "two_window", label: "Two Window" },
];
const CURRENCY_OPTIONS = FIXED_CURRENCIES.map(currency => ({ value: currency, label: currency }));
const PAGE_SIZE_OPTIONS = [10, 20, 50] as const;
const changedText = (at: string, by: string | null) => at ? `${by ? `${by}, ` : ""}${new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}` : "";
type NoticeArea = "row" | "currencies" | "fixed";

/** Modal for creating or editing a EUR Price Book row and managing its price list's closer assignments. */
export function PriceRowModal({ open, draft, lists, closers, selectedClosers, busy, error, onDraftChange, onListNameChange, onToggleCloser, onSubmit, onClose }: {
  open: boolean; draft: RowDraft; lists: readonly PriceList[]; closers: readonly PriceCloser[]; selectedClosers: readonly string[];
  busy: boolean; error: string;
  onDraftChange: (patch: Partial<RowDraft>) => void;
  onListNameChange: (name: string) => void;
  onToggleCloser: (accountId: string, checked: boolean) => void;
  onSubmit: () => void; onClose: () => void;
}) {
  const targetList = findListByName(lists, draft.listName);
  const closerOptions = closers.map(closer => ({
    value: closer.id,
    label: closer.name || closer.email,
    description: closerOptionDescription(closer, lists, targetList?.id, selectedClosers.includes(closer.id)),
  }));
  const money = (key: "full" | "first" | "second", label: string) => (
    <FormField label={label} required>
      <MoneyInput name={`price-${key}`} value={draft[key]} maxLength={16} currency="EUR" disabled={busy} onChange={value => onDraftChange({ [key]: value })} />
    </FormField>
  );
  return (
    <Modal open={open} size="xl" onClose={() => { if (!busy) onClose(); }}
      title={draft.id ? `Edit row — ${draft.listName || "Price row"}` : "New price row"}
      description={draft.id ? "Edit EUR amounts, status, or assigned closers. Live offers keep the price they were made with." : "Add a EUR price row and assign closers to its list."}>
      <form className="fxp-stack price-book-modal-form" aria-label={draft.id ? "Edit price row" : "Add price row"} onSubmit={event => { event.preventDefault(); onSubmit(); }}>
        <div className="price-book-modal__grid">
          <FormField label="Price list name" required help="A new name creates a new price list.">
            <Input name="listName" value={draft.listName} maxLength={80} list="price-list-names" placeholder="Main" disabled={busy} onChange={event => onListNameChange(event.target.value)} />
          </FormField>
          <datalist id="price-list-names">{lists.map(list => <option key={list.id} value={list.name} />)}</datalist>
          <FormField label="Program" required>
            <Dropdown name="program" options={PRICE_PROGRAMS} placeholder="Choose a program" value={draft.program} disabled={busy} onChange={value => onDraftChange({ program: value })} />
          </FormField>
          {money("full", "Full price")}
          {money("first", "First payment")}
          {money("second", "Second payment")}
          <FormField label="Status" required>
            <Dropdown name="status" options={STATUS_OPTIONS} value={draft.status} disabled={busy} onChange={value => onDraftChange({ status: value as RowDraft["status"] })} />
          </FormField>
          <div className="price-book-modal__wide">
            {closerOptions.length > 0 ? (
              <CheckboxGroup label="Assigned closers" aside="One list per closer" variant="cards" columns={3}
                help="Checking a closer on another list moves them to this list on save."
                options={closerOptions} value={selectedClosers} disabledValues={busy ? closers.map(closer => closer.id) : []}
                onChange={onToggleCloser} />
            ) : <p className="field-help">No active closers to assign.</p>}
          </div>
        </div>
        <ModalFooter className="modal__footer--split price-book-modal__footer">
          <span className="modal__spacer" />
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy} icon={draft.id ? "check" : "plus"}>{busy ? "Saving…" : draft.id ? "Save row" : "Add row"}</Button>
        </ModalFooter>
        {error && <Alert tone="error">{error}</Alert>}
      </form>
    </Modal>
  );
}

/** Modal for adding or editing a per-row fixed price in a foreign currency. */
export function FixedPriceModal({ open, draft, rows, busy, error, onDraftChange, onSubmit, onClose }: {
  open: boolean; draft: FixedDraft; rows: readonly PriceRow[]; busy: boolean; error: string;
  onDraftChange: (patch: Partial<FixedDraft>) => void; onSubmit: () => void; onClose: () => void;
}) {
  const fixedRow = rows.find(row => row.id === draft.rowId);
  const fixedMoney = (key: "full" | "first" | "second", label: string, wide = false) => (
    <FormField label={label} required wide={wide} className={wide ? "price-book-modal__wide" : undefined}>
      <MoneyInput name={`fixed-${key}`} value={draft[key]} maxLength={16} currency={draft.currency || undefined} disabled={busy}
        onChange={value => onDraftChange({ [key]: value })} aria-label={`${label}${draft.currency ? ` in ${draft.currency}` : ""}`} />
    </FormField>
  );
  return (
    <Modal open={open} size="xl" onClose={() => { if (!busy) onClose(); }}
      title={draft.editing ? "Edit fixed price" : "Add fixed price"}
      description="Set exact amounts per row and currency. Offers already sent keep their price.">
      <form className="fxp-stack price-book-modal-form" aria-label={draft.editing ? "Edit fixed price" : "Add fixed price"} onSubmit={event => { event.preventDefault(); onSubmit(); }}>
        <div className="price-book-modal__grid">
          <FormField label="Row" required help={fixedRow ? `EUR price: ${rowPriceLabel(fixedRow)}` : undefined}>
            <Dropdown name="fixed-row" placeholder="Choose a row" value={draft.rowId} disabled={draft.editing || busy}
              options={rows.map(row => ({ value: row.id, label: `${row.listName} ${programLabel(row.program)} (${bookEuro(row.fullMinor)})${row.archived ? ", archived" : ""}` }))}
              onChange={value => onDraftChange({ rowId: value })} />
          </FormField>
          <FormField label="Currency" required>
            <Dropdown name="fixed-currency" placeholder="Choose a currency" value={draft.currency} disabled={draft.editing || busy} options={CURRENCY_OPTIONS}
              onChange={value => onDraftChange({ currency: value })} />
          </FormField>
          {fixedMoney("full", "Full price")}
          {fixedMoney("first", "First payment")}
          {fixedMoney("second", "Second payment", true)}
        </div>
        <ModalFooter className="modal__footer--split price-book-modal__footer">
          <span className="modal__spacer" />
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy} icon={draft.editing ? "check" : "plus"}>{busy ? "Saving…" : draft.editing ? "Save fixed price" : "Add fixed price"}</Button>
        </ModalFooter>
        {error && <Alert tone="error">{error}</Alert>}
      </form>
    </Modal>
  );
}

/**
 * The Price Book (issue #174 & #257), for admins: collapsible numbered sections for EUR Price Lists (with search, program filter, pagination and closer assignments)
 * and Currency & Fixed Pricing (live rate vs fixed price per currency, plus per-row fixed amounts). Saved via POST /api/price-book; editing a row never changes a live offer.
 */
export function PriceBookEditor({ initial, canManage = true }: { initial: PriceBook; canManage?: boolean }) {
  const [book, setBook] = useState(initial);
  const [open, setOpen] = useState({ lists: true, currencies: true });
  const [query, setQuery] = useState("");
  const [programFilter, setProgramFilter] = useState<ProgramFilter>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);

  const [rowModalOpen, setRowModalOpen] = useState(false);
  const [draft, setDraft] = useState<RowDraft>(blankRowDraft());
  const [selectedClosers, setSelectedClosers] = useState<string[]>([]);
  const [closersTouched, setClosersTouched] = useState(false);
  const [rowModalError, setRowModalError] = useState("");

  const [fixedModalOpen, setFixedModalOpen] = useState(false);
  const [fixedDraft, setFixedDraft] = useState<FixedDraft>(blankFixedDraft());
  const [fixedModalError, setFixedModalError] = useState("");

  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string; at: NoticeArea } | null>(null);
  const [busy, setBusy] = useState(false);

  const anyExpanded = open.lists || open.currencies;
  const activeCount = useMemo(() => book.rows.filter(row => !row.archived).length, [book.rows]);
  const filteredRows = useMemo(() => filterPriceRows(book.rows, book.closers, { query, program: programFilter }), [book.rows, book.closers, query, programFilter]);
  const paged = useMemo(() => paginateItems(filteredRows, page, pageSize), [filteredRows, page, pageSize]);
  const fixedModeCount = useMemo(() => book.currencies.filter(item => item.mode === "fixed").length, [book.currencies]);

  const rowName = (rowId: string) => {
    const row = book.rows.find(item => item.id === rowId);
    return row ? `${row.listName} ${programLabel(row.program)}` : rowId;
  };
  const closerNamesOf = (listId: string) => closersForList(book.closers, listId).map(closer => closer.name || closer.email);

  const post: PriceBookPoster = async body => {
    try {
      const response = await fetch("/api/price-book", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({})) as { book?: PriceBook; error?: string };
      if (response.ok && data.book) return { ok: true, book: data.book };
      return { ok: false, error: data.error || "The Price Book could not be saved. Try again." };
    } catch {
      return { ok: false, error: "We could not reach the server. Try again." };
    }
  };

  function openNewRow() {
    setDraft(blankRowDraft());
    setSelectedClosers([]);
    setClosersTouched(false);
    setRowModalError("");
    setRowModalOpen(true);
  }

  function openEditRow(row: PriceRow) {
    setDraft(rowDraftOf(row));
    setSelectedClosers(closerIdsForList(book.closers, row.listId));
    setClosersTouched(false);
    setRowModalError("");
    setRowModalOpen(true);
  }

  function handleListNameChange(nextName: string) {
    setDraft(current => ({ ...current, listName: nextName }));
    if (!closersTouched) {
      const matched = findListByName(book.lists, nextName);
      setSelectedClosers(closerIdsForList(book.closers, matched?.id));
    }
  }

  function handleToggleCloser(accountId: string, checked: boolean) {
    setClosersTouched(true);
    setSelectedClosers(current => checked ? (current.includes(accountId) ? current : [...current, accountId]) : current.filter(id => id !== accountId));
  }

  async function submitRow() {
    setBusy(true);
    setRowModalError("");
    const editing = Boolean(draft.id);
    const result = await savePriceRowFlow(post, draft, selectedClosers, closersTouched || selectedClosers.length > 0, new Set(book.rows.map(row => row.id)));
    setBusy(false);
    if (result.ok) {
      setBook(result.book);
      setRowModalOpen(false);
      setDraft(blankRowDraft());
      setSelectedClosers([]);
      setClosersTouched(false);
      setNotice({ tone: "success", text: editing ? "Row saved. Live offers keep the price they were made with." : "Row added.", at: "row" });
      return;
    }
    if (result.book) setBook(result.book);
    if (result.savedRowId && !draft.id) setDraft(current => ({ ...current, id: result.savedRowId }));
    setRowModalError(result.error);
  }

  function openNewFixed() {
    setFixedDraft(blankFixedDraft());
    setFixedModalError("");
    setFixedModalOpen(true);
  }

  function openEditFixed(item: FixedPrice) {
    setFixedDraft(fixedDraftOf(item));
    setFixedModalError("");
    setFixedModalOpen(true);
  }

  async function submitFixed() {
    setBusy(true);
    setFixedModalError("");
    const result = await saveFixedPriceFlow(post, fixedDraft);
    setBusy(false);
    if (result.ok) {
      setBook(result.book);
      setFixedModalOpen(false);
      const label = rowName(fixedDraft.rowId);
      const currency = fixedDraft.currency;
      setFixedDraft(blankFixedDraft());
      setNotice({ tone: "success", text: `Fixed ${currency} price saved for ${label}. Offers already sent keep their price.`, at: "fixed" });
      return;
    }
    setFixedModalError(result.error);
  }

  async function switchMode(currency: string, mode: PriceMode) {
    setBusy(true);
    setNotice(null);
    const result = await switchCurrencyModeFlow(post, currency, mode);
    setBusy(false);
    if (result.ok) {
      setBook(result.book);
      setNotice({ tone: "success", text: `${currency} now uses ${modeLabel(mode).toLowerCase()}. Offers already sent keep their price.`, at: "currencies" });
    } else {
      setNotice({ tone: "error", text: result.error, at: "currencies" });
    }
  }

  const hasFilters = Boolean(query.trim()) || programFilter !== "all";
  const section2Notice = notice && (notice.at === "currencies" || (notice.at === "fixed" && notice.tone === "success")) ? notice : null;

  return (
    <div className="admin-grid price-book-page">
      <DashboardHeader
        title="Price Book"
        subtitle="EUR price lists, closers, and currency rules."
        aside={
          <Button type="button" variant="secondary" icon={anyExpanded ? "collapse-all" : "expand-all"} aria-controls="price-lists currency-pricing"
            onClick={() => setOpen({ lists: !anyExpanded, currencies: !anyExpanded })}>
            {anyExpanded ? "Collapse all" : "Expand all"}
          </Button>
        }
      />

      <div className="form-sections">
        <FormSection
          id="price-lists"
          collapsible
          number={1}
          title="Price Lists"
          tag={<ToneChip tone="success" mono>{activeCount} active</ToneChip>}
          description="Active EUR rows per closer; split totals may exceed full price."
          open={open.lists}
          onOpenChange={next => setOpen(current => ({ ...current, lists: next }))}
        >
          <div className="price-book__toolbar">
            <div className="price-book__filters">
              <SearchField className="price-book__search" variant="outline" label="Search price book rows" placeholder="Search list or program" shortcut={null} hint={null}
                value={query} onChange={value => { setQuery(value); setPage(1); }} />
              <SegmentedControl size="sm" label="Filter by program" options={PROGRAM_FILTER_OPTIONS} value={programFilter} clearable={false}
                onChange={value => { if (value) { setProgramFilter(value); setPage(1); } }} />
            </div>
            {canManage && (
              <div className="price-book__actions">
                <Button type="button" variant="primary" size="small" icon="plus" disabled={busy} onClick={openNewRow}>New row</Button>
              </div>
            )}
          </div>

          {notice?.at === "row" && <Alert tone={notice.tone}>{notice.text}</Alert>}

          <DataTable bordered className="price-book__table">
            <thead>
              <tr>
                <th scope="col">Price list</th>
                <th scope="col">Program</th>
                <th scope="col">Full price</th>
                <th scope="col">First payment</th>
                <th scope="col">Second payment</th>
                <th scope="col">Status</th>
                {canManage && <th scope="col" className="price-book__col-right"><span className="sr-only">Actions</span></th>}
              </tr>
            </thead>
            <tbody>
              {paged.items.length > 0 ? paged.items.map(row => {
                const assigned = closerNamesOf(row.listId);
                return (
                  <tr key={row.id}>
                    <td>
                      <div className="price-book__list-cell">
                        <span className="price-book__list-name">{row.listName}</span>
                        <span className="price-book__list-closers">Closers: {assigned.length ? assigned.join(", ") : "None"}</span>
                      </div>
                    </td>
                    <td>
                      <ToneChip tone={row.program === "two_window" ? "gold" : "neutral"}>{programLabel(row.program)}</ToneChip>
                    </td>
                    <td className="fxp-figure price-book__amount price-book__amount--strong">{bookEuro(row.fullMinor)}</td>
                    <td className="fxp-figure price-book__amount">{bookEuro(row.firstMinor)}</td>
                    <td className="fxp-figure price-book__amount">{bookEuro(row.secondMinor)}</td>
                    <td>
                      <ToneChip tone={row.archived ? "neutral" : "success"}>{row.archived ? "Archived" : "Active"}</ToneChip>
                    </td>
                    {canManage && (
                      <td className="price-book__col-right">
                        <Button type="button" variant="clear" size="small" icon="edit" disabled={busy}
                          aria-label={`Edit ${row.listName} ${programLabel(row.program)}`}
                          onClick={() => openEditRow(row)}>Edit</Button>
                      </td>
                    )}
                  </tr>
                );
              }) : (
                <tr>
                  <td colSpan={canManage ? 7 : 6} className="price-book__empty">
                    <span>{hasFilters ? "No price rows match your filter." : "No price rows yet."}</span>
                    {hasFilters && <Button type="button" variant="clear" size="small" onClick={() => { setQuery(""); setProgramFilter("all"); setPage(1); }}>Clear filters</Button>}
                  </td>
                </tr>
              )}
            </tbody>
          </DataTable>

          <TablePagination
            variant="compact"
            label="Price lists"
            page={paged.page}
            pages={paged.pages}
            total={paged.total}
            shown={paged.items.length}
            pageSize={pageSize}
            pageSizeOptions={PAGE_SIZE_OPTIONS}
            recordNoun={["row", "rows"]}
            onPageChange={setPage}
            onPageSizeChange={size => { setPageSize(size); setPage(1); }}
          />
        </FormSection>

        <FormSection
          id="currency-pricing"
          collapsible
          number={2}
          title="Currency & Fixed Pricing"
          tag={<ToneChip tone="neutral" mono>{book.currencies.length} {book.currencies.length === 1 ? "currency" : "currencies"}</ToneChip>}
          description="Live rate uses Airwallex on send; fixed uses per-row amounts."
          open={open.currencies}
          onOpenChange={next => setOpen(current => ({ ...current, currencies: next }))}
        >
          {canManage && (
            <div className="price-book__toolbar price-book__toolbar--end">
              <Button type="button" variant="secondary" size="small" icon="plus" disabled={busy} onClick={openNewFixed}>Add fixed price</Button>
            </div>
          )}

          {section2Notice && <Alert tone={section2Notice.tone}>{section2Notice.text}</Alert>}

          <DataTable bordered className="price-book__table">
            <thead>
              <tr>
                <th scope="col">Currency</th>
                <th scope="col">Pricing</th>
                <th scope="col" className="price-book__col-right">Last changed</th>
              </tr>
            </thead>
            <tbody>
              {book.currencies.map(item => (
                <tr key={item.currency}>
                  <td className="fxp-figure price-book__currency">{item.currency}</td>
                  <td>
                    <SegmentedControl size="sm" label={`${item.currency} pricing`} options={MODE_OPTIONS} value={item.mode} clearable={false} disabled={busy || !canManage}
                      onChange={value => { if (value && value !== item.mode) void switchMode(item.currency, value); }} />
                  </td>
                  <td className="price-book__col-right price-book__changed">
                    {item.updatedBy ? changedText(item.updatedAt, item.updatedBy) : <span className="muted">Default</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>

          {book.fixed.length > 0 && (
            <FormGroup title="Fixed prices" aside={`${book.fixed.length} ${book.fixed.length === 1 ? "entry" : "entries"}`}>
              <DataTable bordered className="price-book__table">
                <thead>
                  <tr>
                    <th scope="col">Row</th>
                    <th scope="col">Currency</th>
                    <th scope="col">Full price</th>
                    <th scope="col">First payment</th>
                    <th scope="col">Second payment</th>
                    <th scope="col">In use</th>
                    <th scope="col">Last changed</th>
                    {canManage && <th scope="col" className="price-book__col-right"><span className="sr-only">Actions</span></th>}
                  </tr>
                </thead>
                <tbody>
                  {book.fixed.map(item => (
                    <tr key={`${item.rowId}-${item.currency}`}>
                      <td className="price-book__list-name">{rowName(item.rowId)}</td>
                      <td className="fxp-figure price-book__currency">{item.currency}</td>
                      <td className="fxp-figure price-book__amount price-book__amount--strong">{bookMoney(item.fullMinor, item.currency)}</td>
                      <td className="fxp-figure price-book__amount">{bookMoney(item.firstMinor, item.currency)}</td>
                      <td className="fxp-figure price-book__amount">{bookMoney(item.secondMinor, item.currency)}</td>
                      <td>
                        {book.currencies.find(mode => mode.currency === item.currency)?.mode === "fixed"
                          ? <ToneChip tone="success">Fixed price</ToneChip>
                          : <ToneChip tone="neutral">Live rate</ToneChip>}
                      </td>
                      <td className="price-book__changed">{changedText(item.updatedAt, item.updatedBy)}</td>
                      {canManage && (
                        <td className="price-book__col-right">
                          <Button type="button" variant="clear" size="small" icon="edit" disabled={busy}
                            aria-label={`Edit ${rowName(item.rowId)} ${item.currency}`}
                            onClick={() => openEditFixed(item)}>Edit</Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            </FormGroup>
          )}

          <p className="price-book__summary">
            <span className="fxp-figure">{book.currencies.length} {book.currencies.length === 1 ? "currency" : "currencies"}</span>
            {" · "}
            {book.fixed.length === 0
              ? "No fixed prices yet. Required before switching to Fixed."
              : `${book.fixed.length} fixed ${book.fixed.length === 1 ? "price" : "prices"} configured${fixedModeCount > 0 ? ` (${fixedModeCount} in fixed mode)` : ""}.`}
          </p>
        </FormSection>
      </div>

      {canManage && (
        <>
          <PriceRowModal
            open={rowModalOpen}
            draft={draft}
            lists={book.lists}
            closers={book.closers}
            selectedClosers={selectedClosers}
            busy={busy}
            error={rowModalError}
            onDraftChange={patch => setDraft(current => ({ ...current, ...patch }))}
            onListNameChange={handleListNameChange}
            onToggleCloser={handleToggleCloser}
            onSubmit={() => void submitRow()}
            onClose={() => { setRowModalOpen(false); setRowModalError(""); }}
          />
          <FixedPriceModal
            open={fixedModalOpen}
            draft={fixedDraft}
            rows={book.rows}
            busy={busy}
            error={fixedModalError}
            onDraftChange={patch => setFixedDraft(current => ({ ...current, ...patch }))}
            onSubmit={() => void submitFixed()}
            onClose={() => { setFixedModalOpen(false); setFixedModalError(""); }}
          />
        </>
      )}
    </div>
  );
}
