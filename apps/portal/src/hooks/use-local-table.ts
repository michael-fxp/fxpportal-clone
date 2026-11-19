"use client";
import { useMemo, useState } from "react";

/**
 * Search, one filter and paging over rows already in the page (UI refresh: the evidence log and the card requests), with the same controls as the Players table.
 * `text` is what the search matches; `matches` says whether a row passes the chosen filter ("" = all rows pass).
 */
export function useLocalTable<T>(rows: readonly T[], { text, matches, pageSizes = [10, 25, 50] }: { text: (row: T) => string; matches?: (row: T, filter: string) => boolean; pageSizes?: readonly number[] }) {
  const [search, setSearch] = useState(""), [filter, setFilterValue] = useState(""), [page, setPage] = useState(1), [pageSize, setPageSizeValue] = useState(pageSizes[0]);
  const matched = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows.filter(row => (!needle || text(row).toLowerCase().includes(needle)) && (!filter || !matches || matches(row, filter)));
  }, [rows, search, filter, text, matches]);
  const pages = Math.max(1, Math.ceil(matched.length / pageSize)), current = Math.min(page, pages);
  return {
    rows: matched.slice((current - 1) * pageSize, current * pageSize), total: matched.length, page: current, pages, pageSize, pageSizes,
    search, onSearchChange: (value: string) => { setSearch(value); setPage(1); },
    filter, setFilter: (value: string) => { setFilterValue(value); setPage(1); },
    onPageChange: setPage, onPageSizeChange: (size: number) => { setPageSizeValue(size); setPage(1); },
  };
}
