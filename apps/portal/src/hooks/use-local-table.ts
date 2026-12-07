"use client";
import { useMemo, useState } from "react";

export type LocalSort = { key: string; direction: "asc" | "desc" };
type Matcher<T> = (row: T, value: string) => boolean;
type Compare<T> = (a: T, b: T) => number;

/**
 * The rows that pass the search, the single filter (`matches`, the older pages) and every named filter, sorted. Pure, so the tests run it without React.
 * A filter value "" passes every row. An unknown sort key keeps the order; the sort is stable, so ties keep the rows' order.
 */
export function localTableRows<T>(rows: readonly T[], options: {
  text: (row: T) => string; search?: string; filter?: string; matches?: Matcher<T>;
  filters?: Readonly<Record<string, Matcher<T>>>; values?: Readonly<Record<string, string>>; sorts?: Readonly<Record<string, Compare<T>>>; sort?: LocalSort | null;
}): T[] {
  const needle = (options.search ?? "").trim().toLowerCase(), named = Object.entries(options.values ?? {}).filter(([key, value]) => value && options.filters?.[key]);
  const matched = rows.filter(row => (!needle || options.text(row).toLowerCase().includes(needle))
    && (!options.filter || !options.matches || options.matches(row, options.filter))
    && named.every(([key, value]) => options.filters![key](row, value)));
  const compare = options.sort ? options.sorts?.[options.sort.key] : undefined;
  if (!compare || !options.sort) return matched;
  const sign = options.sort.direction === "desc" ? -1 : 1;
  return matched.map((row, index) => ({ row, index })).sort((a, b) => sign * compare(a.row, b.row) || a.index - b.index).map(item => item.row);
}

/**
 * Search, filters, sorting and paging over rows already in the page (UI refresh: the evidence log and the card requests), with the same controls as the Players table.
 * `text` is what the search matches; `matches` says whether a row passes the one chosen filter ("" = all rows pass).
 * Issue #462 (Opportunity Bank): `filters` names several filters (each value "" passes every row; `initialFilters` sets the defaults) and `sorts` the sortable columns.
 */
export function useLocalTable<T>(rows: readonly T[], { text, matches, filters, initialFilters = {}, sorts, initialSort = null, pageSizes = [10, 25, 50] }: {
  text: (row: T) => string; matches?: Matcher<T>; filters?: Readonly<Record<string, Matcher<T>>>; initialFilters?: Readonly<Record<string, string>>;
  sorts?: Readonly<Record<string, Compare<T>>>; initialSort?: LocalSort | null; pageSizes?: readonly number[];
}) {
  const [search, setSearch] = useState(""), [filter, setFilterValue] = useState(""), [page, setPage] = useState(1), [pageSize, setPageSizeValue] = useState(pageSizes[0]);
  const [values, setValues] = useState<Record<string, string>>({ ...initialFilters }), [sort, setSort] = useState<LocalSort | null>(initialSort);
  const matched = useMemo(() => localTableRows(rows, { text, search, filter, matches, filters, values, sorts, sort }), [rows, search, filter, text, matches, filters, values, sorts, sort]);
  const pages = Math.max(1, Math.ceil(matched.length / pageSize)), current = Math.min(page, pages);
  return {
    rows: matched.slice((current - 1) * pageSize, current * pageSize), total: matched.length, page: current, pages, pageSize, pageSizes,
    search, onSearchChange: (value: string) => { setSearch(value); setPage(1); },
    filter, setFilter: (value: string) => { setFilterValue(value); setPage(1); },
    /** The named filters' values, one setter, and how many differ from their defaults. */
    values, setValue: (key: string, value: string) => { setValues(current => ({ ...current, [key]: value })); setPage(1); },
    activeFilters: Object.entries(values).filter(([key, value]) => value !== (initialFilters[key] ?? "")).length,
    resetFilters: () => { setValues({ ...initialFilters }); setPage(1); },
    sort, onSortChange: (next: LocalSort) => { setSort(next); setPage(1); },
    onPageChange: setPage, onPageSizeChange: (size: number) => { setPageSizeValue(size); setPage(1); },
  };
}
