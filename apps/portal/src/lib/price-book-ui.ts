import { programLabel } from "./price-book";
import type { FixedPrice, PriceCloser, PriceList, PriceProgram, PriceRow } from "./price-book";
import type { PriceMode } from "./fx";
import { normalizeAmount } from "./onboarding";
import type { PriceBook } from "@/server/price-book";

export type RowDraft = { id?: string; listName: string; program: string; full: string; first: string; second: string; status: "active" | "archived" };
export type FixedDraft = { rowId: string; currency: string; full: string; first: string; second: string; editing: boolean };
export type ProgramFilter = "all" | PriceProgram;
export type PriceBookPostResult = { ok: true; book: PriceBook } | { ok: false; error: string };
export type PriceBookPoster = (body: Record<string, unknown>) => Promise<PriceBookPostResult>;

const units = (minor: number) => normalizeAmount(String(minor / 100));

export const blankRowDraft = (): RowDraft => ({ listName: "", program: "", full: "", first: "", second: "", status: "active" });
export const rowDraftOf = (row: PriceRow): RowDraft => ({
  id: row.id, listName: row.listName, program: row.program,
  full: units(row.fullMinor), first: units(row.firstMinor), second: units(row.secondMinor),
  status: row.archived ? "archived" : "active",
});
export const blankFixedDraft = (): FixedDraft => ({ rowId: "", currency: "", full: "", first: "", second: "", editing: false });
export const fixedDraftOf = (item: FixedPrice): FixedDraft => ({
  rowId: item.rowId, currency: item.currency,
  full: units(item.fullMinor), first: units(item.firstMinor), second: units(item.secondMinor),
  editing: true,
});

export function findListByName(lists: readonly PriceList[], name: string): PriceList | undefined {
  const needle = name.trim().toLowerCase();
  if (!needle) return undefined;
  return lists.find(list => list.name.trim().toLowerCase() === needle);
}

export const closersForList = (closers: readonly PriceCloser[], listId: string): PriceCloser[] => closers.filter(closer => closer.listId === listId);
export const closerIdsForList = (closers: readonly PriceCloser[], listId: string | undefined): string[] =>
  listId ? closers.filter(closer => closer.listId === listId).map(closer => closer.id) : [];

/** Helper text under a closer's checkbox tile showing whether saving will move, assign or unassign them. */
export function closerOptionDescription(closer: PriceCloser, lists: readonly PriceList[], targetListId: string | undefined, checked: boolean): string {
  const currentList = closer.listId ? lists.find(list => list.id === closer.listId) : undefined;
  if (currentList && currentList.id !== targetListId) return checked ? `Moves from ${currentList.name}` : `On ${currentList.name}`;
  if (currentList && currentList.id === targetListId) return checked ? "On this list" : "Removed on save";
  return checked ? "Assigned on save" : "No list";
}

/**
 * Computes the minimal `assign` calls for `targetListId` under the one-list-per-closer model:
 * checking a closer currently on another list (or no list) moves them to `targetListId`;
 * unchecking a closer currently on `targetListId` removes their list assignment (`null`).
 */
export function planCloserAssignments(closers: readonly PriceCloser[], targetListId: string, selectedIds: readonly string[]): { accountId: string; listId: string | null }[] {
  const selected = new Set(selectedIds);
  const updates: { accountId: string; listId: string | null }[] = [];
  for (const closer of closers) {
    const wants = selected.has(closer.id);
    if (wants && closer.listId !== targetListId) updates.push({ accountId: closer.id, listId: targetListId });
    else if (!wants && closer.listId === targetListId) updates.push({ accountId: closer.id, listId: null });
  }
  return updates;
}

/** Filters Price Book rows by search query (list name, program, assigned closers, status) and program segmented filter. */
export function filterPriceRows(rows: readonly PriceRow[], closers: readonly PriceCloser[], filter: { query: string; program: ProgramFilter }): PriceRow[] {
  const q = filter.query.trim().toLowerCase();
  return rows.filter(row => {
    if (filter.program !== "all" && row.program !== filter.program) return false;
    if (!q) return true;
    const assigned = closers.filter(closer => closer.listId === row.listId).map(closer => `${closer.name} ${closer.email}`).join(" ");
    const haystack = `${row.listName} ${programLabel(row.program)} ${assigned} ${row.archived ? "archived" : "active"}`.toLowerCase();
    return haystack.includes(q);
  });
}

export function paginateItems<T>(items: readonly T[], page: number, pageSize: number): { page: number; pages: number; total: number; items: T[] } {
  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), pages);
  const start = (safePage - 1) * pageSize;
  return { page: safePage, pages, total, items: items.slice(start, start + pageSize) };
}

/** Saves a Price Book row and applies any closer assignment changes for that row's price list via existing `/api/price-book` actions. */
export async function savePriceRowFlow(
  post: PriceBookPoster,
  draft: RowDraft,
  selectedCloserIds: readonly string[],
  applyClosers: boolean,
  existingRowIds: ReadonlySet<string> = new Set(),
): Promise<{ ok: true; book: PriceBook } | { ok: false; error: string; book?: PriceBook; savedRowId?: string }> {
  const saved = await post({
    action: "save_row",
    row: {
      ...(draft.id ? { id: draft.id } : {}),
      listName: draft.listName,
      program: draft.program,
      full: draft.full,
      first: draft.first,
      second: draft.second,
      archived: draft.status === "archived",
    },
  });
  if (!saved.ok) return { ok: false, error: saved.error };
  let latestBook = saved.book;
  const targetList = findListByName(latestBook.lists, draft.listName);
  const savedRowId = draft.id ?? latestBook.rows.find(row => row.listId === targetList?.id && row.program === draft.program && !existingRowIds.has(row.id))?.id;
  if (applyClosers && targetList) {
    const updates = planCloserAssignments(latestBook.closers, targetList.id, selectedCloserIds);
    for (const update of updates) {
      const assigned = await post({ action: "assign", accountId: update.accountId, listId: update.listId });
      if (!assigned.ok) return { ok: false, book: latestBook, savedRowId, error: `Row saved, but closer assignment failed: ${assigned.error}` };
      latestBook = assigned.book;
    }
  }
  return { ok: true, book: latestBook };
}

export async function saveFixedPriceFlow(post: PriceBookPoster, draft: FixedDraft): Promise<PriceBookPostResult> {
  return post({
    action: "save_fixed",
    fixed: { rowId: draft.rowId, currency: draft.currency, full: draft.full, first: draft.first, second: draft.second },
  });
}

export async function switchCurrencyModeFlow(post: PriceBookPoster, currency: string, mode: PriceMode): Promise<PriceBookPostResult> {
  return post({ action: "set_mode", currency, mode });
}
