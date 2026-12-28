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
  search?: string; onSearchChange?: (value: string) => void; searchPlaceholder?: string; /** The most characters the search box takes. */ searchMaxLength?: number;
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
  /** With `selectable`: what each row is called, for its checkbox "Select <name>" (issue #153). Without it the checkbox says "Select row <key>". */
  rowName?: (row: T) => string;
  /** While `loading`, show this many placeholder rows (and cards) shaped like the columns instead of one "Loading records…" cell. The status text stays for screen readers. */
  skeletonRows?: number;
  /** With `selectable`: show "N selected" in the toolbar (default). Off when the page shows its own selection count (issue #153), so no empty toolbar shows. */
  selectedCount?: boolean;
  /**
   * Issue #473: a full-width line under a row (for example a declined opportunity's reason). Return null for none. It spans every column, moves with its row through
   * search and paging, and shows at the bottom of the row's card under 640px.
   */
  renderSubRow?: (row: T) => ReactNode;
  /** Issue #473: `"compact"` is the one-bar footer of `TablePagination` (summary, page buttons even on one page, Rows). Default: the older footer. */
  paginationVariant?: "default" | "compact";
};

const fromControl = (target: EventTarget | null, row: Element) => {
  const control = target instanceof Element ? target.closest("button,a,input,select,textarea,label,[role=menuitem]") : null;
  // Issue #862: a menu or dialog opened from the row sits outside it in the page, but React still sends its clicks through the row.
  return !row.contains(target as Node | null) || (control !== null && row.contains(control));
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

/** Placeholder rows while a table loads: one shimmer bar per cell, hidden from screen readers, with the "Loading records…" status kept for them in the first row. */
function SkeletonRows({ count, columns, selectable, actions }: { count: number; columns: readonly { key: string; className?: string }[]; selectable: boolean; actions: boolean }) {
  return <>{Array.from({ length: count }, (_, index) => <tr key={index} className="ds-table-skeleton" aria-hidden={index === 0 ? undefined : true}>
    {selectable && <td className="ds-table-check"><span className="ds-skeleton ds-skeleton--box" aria-hidden="true" /></td>}
    {columns.map((column, cell) => <td key={column.key} className={column.className}>
      {index === 0 && cell === 0 && <span className="sr-only" role="status">Loading records…</span>}
      <span className={cx("ds-skeleton", cell === 0 && "ds-skeleton--title")} aria-hidden="true" />
    </td>)}
    {actions && <td className="ds-table-actions"><span className="ds-skeleton ds-skeleton--box" aria-hidden="true" /></td>}
  </tr>)}</>;
}

const glyphs = { add: "plus", filter: "filter", sort: "sort", search: "search", left: "left", right: "right" } as const;
function Glyph({ type }: { type: keyof typeof glyphs }) { return <Icon name={glyphs[type]} size={18} />; }

/** Controlled remote-data table: the consumer owns filtering, sorting and pagination. */
export function RecordDataTable<T>({ label, columns, rows, rowKey, search = "", onSearchChange, searchPlaceholder = "Search", searchMaxLength, onAdd, addLabel = "Add record", filters, onFilterClick, activeFilters = 0, filterLabel = "Advanced filter", toolbarStart, pageSize, pageSizeOptions = [10, 20, 25, 50, 100], onPageSizeChange, recordNoun = ["record", "records"], sort, onSortChange, page = 1, pages = 1, total = rows.length, onPageChange, selectable = false, selectedKeys, onSelectionChange, isRowSelectable, rowActions, loading = false, error, onRetry, emptyMessage = "No records found.", stackOnMobile = false, onRowClick, rowLabel, rowName, skeletonRows = 0, selectedCount: showSelected = true, renderSubRow, paginationVariant = "default" }: DataTableProps<T>) {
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
  const toolbar = !!(toolbarStart || onAdd || onFilterClick || filters || (onSortChange && sortable) || (selectable && showSelected) || onSearchChange);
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
          {showSelected && selectedCount > 0 && <span className="ds-table-selected" role="status">{selectedCount} selected</span>}
        </div>
        {onSearchChange && <SearchField className="ds-table-search" variant="outline" label={`Search ${label}`} value={search} onChange={onSearchChange} placeholder={searchPlaceholder} maxLength={searchMaxLength} shortcut="mod+k" />}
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
          <tbody>{loading && skeletonRows > 0 ? <SkeletonRows count={skeletonRows} columns={columns} selectable={selectable} actions={!!rowActions} /> : loading || error || !rows.length ? <tr><td colSpan={span} className="ds-table-state">{loading ? <span role="status">Loading records…</span> : error ? <div role="alert">{error}{onRetry && <Button type="button" variant="clear" onClick={onRetry}>Try again</Button>}</div> : emptyMessage}</td></tr> : rows.map(row => {
            const key = rowKey(row);
            const open = onRowClick ? {
              tabIndex: 0, className: "ds-table-row--action", "aria-label": rowLabel?.(row),
              onClick: (event: MouseEvent<HTMLTableRowElement>) => { if (!fromControl(event.target, event.currentTarget)) onRowClick(row); },
              onKeyDown: (event: KeyboardEvent<HTMLTableRowElement>) => { if (event.key === "Enter" && event.target === event.currentTarget) { event.preventDefault(); onRowClick(row); } },
            } : {};
            const sub = renderSubRow?.(row);
            const main = <tr key={key} data-selected={selectable && selected.has(key) || undefined} data-has-subrow={sub ? true : undefined} {...open}>
              {selectable && <td className="ds-table-check">{canSelect(row) && <input type="checkbox" aria-label={rowName ? `Select ${rowName(row)}` : `Select row ${key}`} checked={selected.has(key)} onChange={() => toggle(key)} />}</td>}
              {columns.map(column => <td key={column.key} className={column.className}>{column.render(row)}</td>)}
              {rowActions && <td className="ds-table-actions">{rowActions(row)}</td>}
            </tr>;
            return sub ? [main, <tr key={`${key}-sub`} className="ds-table-subrow"><td colSpan={span}><div className="ds-table-subrow__body">{sub}</div></td></tr>] : main;
          })}</tbody>
        </table>
      </div>
      {stackOnMobile && <ul className="ds-table-cards" aria-label={`${label} rows`}>
        {loading && skeletonRows > 0 ? Array.from({ length: skeletonRows }, (_, index) => <li className="ds-table-card" key={index} aria-hidden="true">{index === 0 && <span className="sr-only" role="status">Loading records…</span>}<span className="ds-skeleton ds-skeleton--title" /><span className="ds-skeleton" /><span className="ds-skeleton ds-skeleton--short" /></li>)
          : loading || error || !rows.length
          ? <li className="ds-table-card ds-table-card--state">{loading ? <span role="status">Loading records…</span> : error ? <div role="alert">{error}{onRetry && <Button type="button" variant="clear" onClick={onRetry}>Try again</Button>}</div> : emptyMessage}</li>
          : rows.map(row => { const sub = renderSubRow?.(row); return <li className="ds-table-card" key={rowKey(row)}><dl>{columns.map(column => <div key={column.key}><dt>{column.header}</dt><dd>{column.render(row)}</dd></div>)}</dl>{sub && <div className="ds-table-card__sub">{sub}</div>}{rowActions && <div className="ds-table-card__actions">{rowActions(row)}</div>}</li>; })}
      </ul>}
      <TablePagination label={label} page={page} pages={pages} total={total} shown={rows.length} onPageChange={onPageChange} pageSize={pageSize} pageSizeOptions={pageSizeOptions}
        onPageSizeChange={onPageSizeChange} recordNoun={recordNoun} loading={loading} variant={paginationVariant} />
    </section>
    </Collapsible>
  );
}

/**
 * The pager and the "Showing 1–20 of 149" footer with the rows-per-page choice, as under `RecordDataTable`. Exported for lists that are not a table, such as the
 * Players cards (issue #153), so both share one pager. `shown` is the number of rows on this page.
 * `variant="compact"` renders one horizontal bar with the monospace summary, page buttons (even on one page) and the Rows dropdown.
 */
export function TablePagination({ label, page = 1, pages = 1, total = 0, shown, onPageChange, pageSize, pageSizeOptions = [10, 20, 25, 50, 100], onPageSizeChange, recordNoun = ["record", "records"], loading = false, variant = "default" }: {
  label: string; page?: number; pages?: number; total?: number; shown: number; onPageChange?: (page: number) => void;
  pageSize: number; pageSizeOptions?: readonly number[]; onPageSizeChange: (size: number) => void; recordNoun?: [string, string]; loading?: boolean;
  variant?: "default" | "compact";
}) {
  const noun = total === 1 ? recordNoun[0] : recordNoun[1];
  const sizeOptions = [...new Set([...pageSizeOptions, pageSize])].sort((a, b) => a - b).map(size => ({ value: String(size), label: String(size) }));
  if (variant === "compact") {
    const safePages = Math.max(1, pages);
    const summary = pageSize && total > 0 && shown > 0
      ? `Showing ${(page - 1) * pageSize + 1}–${(page - 1) * pageSize + shown} of ${total} ${noun}`
      : `Showing 0 of 0 ${recordNoun[1]}`;
    return (
      <div className="ds-table-footer ds-table-footer--compact">
        <p className="ds-table-count fxp-figure" role="status">{summary}</p>
        {onPageChange && (
          <nav className="ds-table-compact__pages" aria-label={`${label} pagination`}>
            {safePages > 1 && <button type="button" className="ds-table-compact__page" aria-label="Previous page" disabled={loading || page <= 1} onClick={() => onPageChange(page - 1)}><Glyph type="left" /></button>}
            {tablePageNumbers(page, safePages).map((value, index) => value === "gap"
              ? <span className="ds-table-gap" key={`gap-${index}`}>…</span>
              : <button type="button" key={value} className="ds-table-compact__page fxp-figure" aria-label={`Page ${value}`} aria-current={value === page ? "page" : undefined} disabled={loading} onClick={() => onPageChange(value)}>{value}</button>)}
            {safePages > 1 && <button type="button" className="ds-table-compact__page" aria-label="Next page" disabled={loading || page >= safePages} onClick={() => onPageChange(page + 1)}><Glyph type="right" /></button>}
          </nav>
        )}
        <div className="ds-table-size">
          <span>Rows</span>
          <Dropdown size="sm" aria-label={`${label} rows per page`} value={String(pageSize)} disabled={loading} menuClassName="ds-table-size__menu" options={sizeOptions} onChange={value => onPageSizeChange(Number(value))} />
        </div>
      </div>
    );
  }
  return (
    <>
      {/* One page needs no pager: the footer already says "Page 1 of 1". */}
      {onPageChange && pages > 1 && <nav className="ds-table-pagination" aria-label={`${label} pagination`}>
        {tablePageNumbers(page, pages).map((value, index) => value === "gap" ? <span className="ds-table-gap" key={`gap-${index}`}>…</span> : <button type="button" key={value} aria-label={`Page ${value}`} aria-current={value === page ? "page" : undefined} disabled={loading} onClick={() => onPageChange(value)}>{value}</button>)}
        <button type="button" aria-label="Previous page" disabled={loading || page <= 1} onClick={() => onPageChange(page - 1)}><Glyph type="left" /></button>
        <button type="button" aria-label="Next page" disabled={loading || page >= pages} onClick={() => onPageChange(page + 1)}><Glyph type="right" /></button>
      </nav>}
      {(() => {
        // One page (plan 0087, 4b): no "Page 1 of 1", and no rows-per-page choice while every record already fits in the smallest page size.
        const single = pages <= 1, sizeChoice = loading || !single || total > Math.min(...pageSizeOptions, pageSize);
        const split = !!(pageSize && onPageChange) && !single;
        const summary = pageSize && total > 0 && shown > 0 ? `Showing ${(page - 1) * pageSize + 1}–${(page - 1) * pageSize + shown} of ${total} ${noun}` : `${total} ${noun}`;
        return (
          <div className={cx("ds-table-footer", split && "is-split")}>
            <p className="ds-table-count" role="status">{summary}{onPageChange && !split && !single ? ` · Page ${page} of ${pages}` : ""}</p>
            {split && <p className="ds-table-page" aria-live="polite">Page {page} of {pages}</p>}
            {sizeChoice && <div className="ds-table-size">
              <span>Rows per page</span>
              <Dropdown aria-label={`${label} rows per page`} value={String(pageSize)} disabled={loading} menuClassName="ds-table-size__menu"
                options={sizeOptions}
                onChange={value => onPageSizeChange(Number(value))} />
            </div>}
          </div>
        );
      })()}
    </>
  );
}
