"use client";
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { Button, IconButton } from "./button";
import { Icon } from "./icons";
import { cx } from "./utils";
import { Dropdown } from "./dropdown";
import { SearchField } from "./search-field";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";

export type TableSort = { key: string; direction: "asc" | "desc" };
export type DataTableColumn<T> = { key: string; header: string; render: (row: T) => ReactNode; sortable?: boolean; className?: string };
export type DataTableProps<T> = {
  label: string; columns: DataTableColumn<T>[]; rows: T[]; rowKey: (row: T) => string;
  search?: string; onSearchChange?: (value: string) => void; searchPlaceholder?: string;
  onAdd?: () => void; addLabel?: string; filters?: ReactNode;
  /** Make the filter button call this (for example to open a modal) instead of toggling `filters`. `activeFilters` shows a count on it. */
  onFilterClick?: () => void; activeFilters?: number; filterLabel?: string;
  /** Content at the left of the toolbar, before the tool buttons (for example `Tabs`). */
  toolbarStart?: ReactNode;
  /** Required pagination controls. Consumers apply page size to their data and reset the current page. */
  pageSize: number; pageSizeOptions?: readonly number[]; onPageSizeChange: (size: number) => void; recordNoun?: [string, string];
  sort?: TableSort; onSortChange?: (value: TableSort) => void;
  page?: number; pages?: number; total?: number; onPageChange?: (page: number) => void;
  selectable?: boolean; selectedKeys?: ReadonlySet<string>; onSelectionChange?: (keys: Set<string>) => void;
  /** With `selectable`: rows this returns false for get no checkbox and are left out of select all. All rows are selectable by default. */
  isRowSelectable?: (row: T) => boolean;
  rowActions?: (row: T) => ReactNode; loading?: boolean; error?: string; onRetry?: () => void;
  emptyMessage?: ReactNode;
  /** Under 640px, show each row as a card of label and value pairs instead of the sideways-scrolling table, and give the search its own row. */
  stackOnMobile?: boolean;
  /** Makes each row open something (plan 0101): a click on the row (not on a button, link or input in it) or Enter on the focused row calls this. Rows join the Tab order. */
  onRowClick?: (row: T) => void;
  /** With `onRowClick`: the accessible name of each row, for example "Open User management". */
  rowLabel?: (row: T) => string;
};

const fromControl = (target: EventTarget | null, row: Element) => {
  const control = target instanceof Element ? target.closest("button,a,input,select,textarea,label,[role=menuitem]") : null;
  return control !== null && row.contains(control);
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

const glyphs = { add: "plus", filter: "filter", sort: "sort", search: "search", left: "left", right: "right" } as const;
function Glyph({ type }: { type: keyof typeof glyphs }) { return <Icon name={glyphs[type]} size={18} />; }

/** Controlled remote-data table: the consumer owns filtering, sorting and pagination. */
export function RecordDataTable<T>({ label, columns, rows, rowKey, search = "", onSearchChange, searchPlaceholder = "Search", onAdd, addLabel = "Add record", filters, onFilterClick, activeFilters = 0, filterLabel = "Advanced filter", toolbarStart, pageSize, pageSizeOptions = [10, 20, 25, 50, 100], onPageSizeChange, recordNoun = ["record", "records"], sort, onSortChange, page = 1, pages = 1, total = rows.length, onPageChange, selectable = false, selectedKeys, onSelectionChange, isRowSelectable, rowActions, loading = false, error, onRetry, emptyMessage = "No records found.", stackOnMobile = false, onRowClick, rowLabel }: DataTableProps<T>) {
  const id = useId();
  const selectAllRef = useRef<HTMLInputElement>(null);
  const [filtersOpen, setFiltersOpen] = useState(false), [localSelection, setLocalSelection] = useState(new Set<string>());
  const selected = selectedKeys ?? localSelection;
  const canSelect = (row: T) => !isRowSelectable || isRowSelectable(row);
  const visibleKeys = rows.filter(canSelect).map(rowKey), selectedCount = visibleKeys.filter(key => selected.has(key)).length;
  const allSelected = visibleKeys.length > 0 && selectedCount === visibleKeys.length;
  useEffect(() => { if (selectAllRef.current) selectAllRef.current.indeterminate = selectedCount > 0 && !allSelected; }, [selectedCount, allSelected]);
  function changeSelection(keys: Set<string>) { setLocalSelection(keys); onSelectionChange?.(keys); }
  function toggle(key: string) { const next = new Set(selected); if (next.has(key)) next.delete(key); else next.add(key); changeSelection(next); }
  function changeSort(key: string) { onSortChange?.({ key, direction: sort?.key === key && sort.direction === "asc" ? "desc" : "asc" }); }
  const sortable = columns.find(column => column.sortable);
  const span = columns.length + (selectable ? 1 : 0) + (rowActions ? 1 : 0);
  // A table with no tools, search or start content (a read-only history, say) has no empty toolbar band above it.
  const toolbar = !!(toolbarStart || onAdd || onFilterClick || filters || (onSortChange && sortable) || selectable || onSearchChange);
  return (
    <Collapsible asChild open={filtersOpen} onOpenChange={setFiltersOpen}>
    <section className={cx("ds-data-table", stackOnMobile && "ds-data-table--stack")} id={id} aria-label={label} aria-busy={loading}>
      {toolbar && <div className="ds-table-toolbar">
        {toolbarStart && <div className="ds-table-start">{toolbarStart}</div>}
        <div className="ds-table-tools">
          {onAdd && <IconButton className="ds-table-tool" aria-label={addLabel} onClick={onAdd}><Glyph type="add" /></IconButton>}
          {onFilterClick
            ? <button type="button" className="ds-table-filter-btn" aria-label={activeFilters ? `${filterLabel} (${activeFilters} active)` : filterLabel} onClick={onFilterClick}><Glyph type="filter" /><span>{filterLabel}</span>{activeFilters > 0 && <span className="ds-table-filter__count" aria-hidden="true">{activeFilters}</span>}</button>
            : filters && <CollapsibleTrigger asChild><IconButton className="ds-table-tool" aria-label="Toggle filters" aria-expanded={filtersOpen} aria-controls={`${id}-filters`}><Glyph type="filter" /></IconButton></CollapsibleTrigger>}
          {onSortChange && sortable && <IconButton className="ds-table-tool" aria-label={`Sort ${columns.find(c => c.key === sort?.key)?.header ?? sortable.header} ${sort?.direction === "asc" ? "descending" : "ascending"}`} onClick={() => changeSort(sort?.key ?? sortable.key)}><Glyph type="sort" /></IconButton>}
          {selectedCount > 0 && <span className="ds-table-selected" role="status">{selectedCount} selected</span>}
        </div>
        {onSearchChange && <SearchField className="ds-table-search" variant="outline" label={`Search ${label}`} value={search} onChange={onSearchChange} placeholder={searchPlaceholder} shortcut="mod+k" />}
      </div>}
      {/* Kept mounted while closed (as before), so filter inputs keep what was typed; the hidden attribute hides the closed panel. */}
      {filters && <CollapsibleContent forceMount className="ds-table-filters" id={`${id}-filters`} hidden={!filtersOpen}>{filters}</CollapsibleContent>}
      <div className="ds-table-scroll" role="region" aria-label={`${label} rows`} tabIndex={0}>
        <table className="ds-record-table">
          <caption className="sr-only">{label}</caption>
          <thead><tr>
            {selectable && <th className="ds-table-check"><input ref={selectAllRef} type="checkbox" aria-label="Select all rows on this page" checked={allSelected} disabled={loading || !visibleKeys.length} onChange={() => { const next = new Set(selected); visibleKeys.forEach(key => allSelected ? next.delete(key) : next.add(key)); changeSelection(next); }} /></th>}
            {columns.map(column => <th key={column.key} className={column.className} scope="col" aria-sort={column.sortable && sort?.key === column.key ? (sort.direction === "asc" ? "ascending" : "descending") : undefined}>{column.sortable && onSortChange ? <button type="button" onClick={() => changeSort(column.key)}>{column.header}<span aria-hidden="true">{sort?.key === column.key ? (sort.direction === "asc" ? " ↑" : " ↓") : ""}</span></button> : column.header}</th>)}
            {rowActions && <th scope="col" className="ds-table-actions"><span className="sr-only">Actions</span></th>}
          </tr></thead>
          <tbody>{loading || error || !rows.length ? <tr><td colSpan={span} className="ds-table-state">{loading ? <span role="status">Loading records…</span> : error ? <div role="alert">{error}{onRetry && <Button type="button" variant="clear" onClick={onRetry}>Try again</Button>}</div> : emptyMessage}</td></tr> : rows.map(row => {
            const key = rowKey(row);
            const open = onRowClick ? {
              tabIndex: 0, className: "ds-table-row--action", "aria-label": rowLabel?.(row),
              onClick: (event: MouseEvent<HTMLTableRowElement>) => { if (!fromControl(event.target, event.currentTarget)) onRowClick(row); },
              onKeyDown: (event: KeyboardEvent<HTMLTableRowElement>) => { if (event.key === "Enter" && event.target === event.currentTarget) { event.preventDefault(); onRowClick(row); } },
            } : {};
            return <tr key={key} data-selected={selectable && selected.has(key) || undefined} {...open}>
              {selectable && <td className="ds-table-check">{canSelect(row) && <input type="checkbox" aria-label={`Select row ${key}`} checked={selected.has(key)} onChange={() => toggle(key)} />}</td>}
              {columns.map(column => <td key={column.key} className={column.className}>{column.render(row)}</td>)}
              {rowActions && <td className="ds-table-actions">{rowActions(row)}</td>}
            </tr>;
          })}</tbody>
        </table>
      </div>
      {stackOnMobile && <ul className="ds-table-cards" aria-label={`${label} rows`}>
        {loading || error || !rows.length
          ? <li className="ds-table-card ds-table-card--state">{loading ? <span role="status">Loading records…</span> : error ? <div role="alert">{error}{onRetry && <Button type="button" variant="clear" onClick={onRetry}>Try again</Button>}</div> : emptyMessage}</li>
          : rows.map(row => <li className="ds-table-card" key={rowKey(row)}><dl>{columns.map(column => <div key={column.key}><dt>{column.header}</dt><dd>{column.render(row)}</dd></div>)}</dl>{rowActions && <div className="ds-table-card__actions">{rowActions(row)}</div>}</li>)}
      </ul>}
      {/* One page needs no pager: the footer already says "Page 1 of 1". */}
      {onPageChange && pages > 1 && <nav className="ds-table-pagination" aria-label={`${label} pagination`}>
        {tablePageNumbers(page, pages).map((value, index) => value === "gap" ? <span className="ds-table-gap" key={`gap-${index}`}>…</span> : <button type="button" key={value} aria-label={`Page ${value}`} aria-current={value === page ? "page" : undefined} disabled={loading} onClick={() => onPageChange(value)}>{value}</button>)}
        <button type="button" aria-label="Previous page" disabled={loading || page <= 1} onClick={() => onPageChange(page - 1)}><Glyph type="left" /></button>
        <button type="button" aria-label="Next page" disabled={loading || page >= pages} onClick={() => onPageChange(page + 1)}><Glyph type="right" /></button>
      </nav>}
      {(() => {
        const noun = total === 1 ? recordNoun[0] : recordNoun[1];
        // One page (plan 0087, 4b): no "Page 1 of 1", and no rows-per-page choice while every record already fits in the smallest page size.
        const single = pages <= 1, sizeChoice = loading || !single || total > Math.min(...pageSizeOptions, pageSize);
        const split = !!(pageSize && onPageChange) && !single;
        const shown = pageSize && total > 0 && rows.length > 0 ? `Showing ${(page - 1) * pageSize + 1}–${(page - 1) * pageSize + rows.length} of ${total} ${noun}` : `${total} ${noun}`;
        return (
          <div className={cx("ds-table-footer", split && "is-split")}>
            <p className="ds-table-count" role="status">{shown}{onPageChange && !split && !single ? ` · Page ${page} of ${pages}` : ""}</p>
            {split && <p className="ds-table-page" aria-live="polite">Page {page} of {pages}</p>}
            {sizeChoice && <div className="ds-table-size">
              <span>Rows per page</span>
              <Dropdown aria-label={`${label} rows per page`} value={String(pageSize)} disabled={loading}
                options={[...new Set([...pageSizeOptions, pageSize])].sort((a, b) => a - b).map(size => ({ value: String(size), label: String(size) }))}
                onChange={value => onPageSizeChange(Number(value))} />
            </div>}
          </div>
        );
      })()}
    </section>
    </Collapsible>
  );
}
