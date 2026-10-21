"use client";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Button, IconButton } from "./button";

export type TableSort = { key: string; direction: "asc" | "desc" };
export type DataTableColumn<T> = { key: string; header: string; render: (row: T) => ReactNode; sortable?: boolean; className?: string };
export type DataTableProps<T> = {
  label: string; columns: DataTableColumn<T>[]; rows: T[]; rowKey: (row: T) => string;
  search?: string; onSearchChange?: (value: string) => void; searchPlaceholder?: string;
  onAdd?: () => void; addLabel?: string; filters?: ReactNode;
  sort?: TableSort; onSortChange?: (value: TableSort) => void;
  page?: number; pages?: number; total?: number; onPageChange?: (page: number) => void;
  selectable?: boolean; selectedKeys?: ReadonlySet<string>; onSelectionChange?: (keys: Set<string>) => void;
  rowActions?: (row: T) => ReactNode; loading?: boolean; error?: string; onRetry?: () => void;
  emptyMessage?: string;
};

/** Includes endpoints and the current neighborhood without rendering thousands of buttons. */
export function tablePageNumbers(page: number, pages: number): (number | "gap")[] {
  const count = Math.max(1, Math.floor(pages));
  const current = Math.min(count, Math.max(1, page));
  if (count <= 5) return Array.from({ length: count }, (_, i) => i + 1);
  const values = new Set([1, count, current - 1, current, current + 1]);
  if (current <= 3) [2, 3, 4].forEach(n => values.add(n));
  if (current >= count - 2) [count - 3, count - 2, count - 1].forEach(n => values.add(n));
  const result: (number | "gap")[] = [];
  for (const value of [...values].filter(n => n >= 1 && n <= count).sort((a, b) => a - b)) {
    const previous = result.at(-1);
    if (typeof previous === "number" && value > previous + 1) result.push("gap");
    result.push(value);
  }
  return result;
}

function Glyph({ type }: { type: "add" | "filter" | "sort" | "search" | "left" | "right" }) {
  const paths = { add: "M12 5v14M5 12h14", filter: "M4 7h16M7 12h10M10 17h4", sort: "M8 4v16m-4-4 4 4 4-4M16 20V4m-4 4 4-4 4 4", search: "m20 20-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0", left: "m14 6-6 6 6 6", right: "m10 6 6 6-6 6" };
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[type]} /></svg>;
}

/** Controlled remote-data table: the consumer owns filtering, sorting and pagination. */
export function RecordDataTable<T>({ label, columns, rows, rowKey, search = "", onSearchChange, searchPlaceholder = "Search", onAdd, addLabel = "Add record", filters, sort, onSortChange, page = 1, pages = 1, total, onPageChange, selectable = false, selectedKeys, onSelectionChange, rowActions, loading = false, error, onRetry, emptyMessage = "No records found." }: DataTableProps<T>) {
  const id = useId();
  const searchRef = useRef<HTMLInputElement>(null), selectAllRef = useRef<HTMLInputElement>(null);
  const [filtersOpen, setFiltersOpen] = useState(false), [localSelection, setLocalSelection] = useState(new Set<string>());
  const selected = selectedKeys ?? localSelection;
  const visibleKeys = rows.map(rowKey), selectedCount = visibleKeys.filter(key => selected.has(key)).length;
  const allSelected = rows.length > 0 && selectedCount === rows.length;
  useEffect(() => { if (selectAllRef.current) selectAllRef.current.indeterminate = selectedCount > 0 && !allSelected; }, [selectedCount, allSelected]);
  useEffect(() => {
    if (!onSearchChange) return;
    const focus = (event: KeyboardEvent) => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" && document.getElementById(id)?.getBoundingClientRect().height) { event.preventDefault(); searchRef.current?.focus(); } };
    document.addEventListener("keydown", focus); return () => document.removeEventListener("keydown", focus);
  }, [onSearchChange, id]);
  function changeSelection(keys: Set<string>) { setLocalSelection(keys); onSelectionChange?.(keys); }
  function toggle(key: string) { const next = new Set(selected); if (next.has(key)) next.delete(key); else next.add(key); changeSelection(next); }
  function changeSort(key: string) { onSortChange?.({ key, direction: sort?.key === key && sort.direction === "asc" ? "desc" : "asc" }); }
  const sortable = columns.find(column => column.sortable);
  const span = columns.length + (selectable ? 1 : 0) + (rowActions ? 1 : 0);
  return (
    <section className="ds-data-table" id={id} aria-label={label} aria-busy={loading}>
      <div className="ds-table-toolbar">
        <div className="ds-table-tools">
          {onAdd && <IconButton className="ds-table-tool" aria-label={addLabel} onClick={onAdd}><Glyph type="add" /></IconButton>}
          {filters && <IconButton className="ds-table-tool" aria-label="Toggle filters" aria-expanded={filtersOpen} aria-controls={`${id}-filters`} onClick={() => setFiltersOpen(!filtersOpen)}><Glyph type="filter" /></IconButton>}
          {onSortChange && sortable && <IconButton className="ds-table-tool" aria-label={`Sort ${columns.find(c => c.key === sort?.key)?.header ?? sortable.header} ${sort?.direction === "asc" ? "descending" : "ascending"}`} onClick={() => changeSort(sort?.key ?? sortable.key)}><Glyph type="sort" /></IconButton>}
          {selectedCount > 0 && <span className="ds-table-selected" role="status">{selectedCount} selected</span>}
        </div>
        {onSearchChange && <label className="ds-table-search"><span className="sr-only">Search {label}</span><Glyph type="search" /><input ref={searchRef} type="search" value={search} placeholder={searchPlaceholder} onChange={event => onSearchChange(event.target.value)} /><kbd aria-hidden="true">⌘K</kbd></label>}
      </div>
      {filters && <div className="ds-table-filters" id={`${id}-filters`} hidden={!filtersOpen}>{filters}</div>}
      <div className="ds-table-scroll" role="region" aria-label={`${label} rows`} tabIndex={0}>
        <table className="ds-record-table">
          <caption className="sr-only">{label}</caption>
          <thead><tr>
            {selectable && <th className="ds-table-check"><input ref={selectAllRef} type="checkbox" aria-label="Select all rows on this page" checked={allSelected} disabled={loading || !rows.length} onChange={() => { const next = new Set(selected); visibleKeys.forEach(key => allSelected ? next.delete(key) : next.add(key)); changeSelection(next); }} /></th>}
            {columns.map(column => <th key={column.key} className={column.className} scope="col" aria-sort={column.sortable && sort?.key === column.key ? (sort.direction === "asc" ? "ascending" : "descending") : undefined}>{column.sortable && onSortChange ? <button type="button" onClick={() => changeSort(column.key)}>{column.header}<span aria-hidden="true">{sort?.key === column.key ? (sort.direction === "asc" ? " ↑" : " ↓") : ""}</span></button> : column.header}</th>)}
            {rowActions && <th scope="col" className="ds-table-actions"><span className="sr-only">Actions</span></th>}
          </tr></thead>
          <tbody>{loading || error || !rows.length ? <tr><td colSpan={span} className="ds-table-state">{loading ? <span role="status">Loading records…</span> : error ? <div role="alert">{error}{onRetry && <Button type="button" variant="text" onClick={onRetry}>Try again</Button>}</div> : emptyMessage}</td></tr> : rows.map(row => {
            const key = rowKey(row);
            return <tr key={key} data-selected={selectable && selected.has(key) || undefined}>
              {selectable && <td className="ds-table-check"><input type="checkbox" aria-label={`Select row ${key}`} checked={selected.has(key)} onChange={() => toggle(key)} /></td>}
              {columns.map(column => <td key={column.key} className={column.className}>{column.render(row)}</td>)}
              {rowActions && <td className="ds-table-actions">{rowActions(row)}</td>}
            </tr>;
          })}</tbody>
        </table>
      </div>
      {onPageChange && <nav className="ds-table-pagination" aria-label={`${label} pagination`}>
        {tablePageNumbers(page, pages).map((value, index) => value === "gap" ? <span className="ds-table-gap" key={`gap-${index}`}>…</span> : <button type="button" key={value} aria-label={`Page ${value}`} aria-current={value === page ? "page" : undefined} disabled={loading} onClick={() => onPageChange(value)}>{value}</button>)}
        <button type="button" aria-label="Previous page" disabled={loading || page <= 1} onClick={() => onPageChange(page - 1)}><Glyph type="left" /></button>
        <button type="button" aria-label="Next page" disabled={loading || page >= pages} onClick={() => onPageChange(page + 1)}><Glyph type="right" /></button>
      </nav>}
      {total !== undefined && <p className="ds-table-count" role="status">{total} {total === 1 ? "record" : "records"}{onPageChange ? ` · Page ${page} of ${pages}` : ""}</p>}
    </section>
  );
}
