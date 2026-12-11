/**
 * The GHL contact sync's run record (plan 0083): one `ghl_sync_runs` row per finished run (migration 0025, written by PR C's scheduled sync and Sync now).
 * Shared by the server, the import page's "Sync history" table and PR C's "Last sync" card. `error` holds a short code, never contact data.
 */
export const SYNC_TRIGGERS = ["cron", "manual"] as const;
export type SyncTrigger = typeof SYNC_TRIGGERS[number];
export const SYNC_STATUSES = ["done", "failed", "skipped"] as const;
export type SyncStatus = typeof SYNC_STATUSES[number];
export const SYNC_ERRORS = ["not_seeded", "ghl_unconfigured", "ghl_denied", "ghl_incomplete", "ghl_error", "too_large", "write_failed"] as const;
export type SyncError = typeof SYNC_ERRORS[number];

/**
 * One finished run. `seen`: player-type contacts read; `added`: rows the run inserted (counted in SQL; always 0 since issue #532, kept for older runs); `refreshed`:
 * players whose name or email the run changed (issue #532; before it, names, list columns and the GHL copy); `skipped`: contacts that are not players in D1 (before
 * issue #532: contacts the GHL rule put in no tab).
 */
export type SyncRun = { id: string; trigger: SyncTrigger; startedAt: string; finishedAt: string; status: SyncStatus; seen: number; added: number; refreshed: number; skipped: number; error: SyncError | null };

export const syncTriggerLabels: Record<SyncTrigger, string> = { cron: "Scheduled sync", manual: "Sync now" };
export const syncStatusLabels: Record<SyncStatus, string> = { done: "Done", failed: "Failed", skipped: "Skipped" };
export const syncErrorText: Record<SyncError, string> = {
  not_seeded: "The seed has not been applied yet, so nothing was synced.",
  ghl_unconfigured: "GHL is not configured for this portal, so nothing was synced.",
  ghl_denied: "The GHL token cannot read contacts, so nothing was synced. Check the token's contact permissions.",
  ghl_incomplete: "GHL returned an incomplete list of players, so nothing was written. The next run tries again.",
  ghl_error: "GHL did not answer, so nothing was written. The next run tries again.",
  too_large: "The list of new players was too large to write at once, so nothing was written. Run an import instead.",
  write_failed: "Some players could not be written. Players already written stay; the next run tries again.",
};

/** The error in a few words, for the Sync history table; `syncErrorText` is the full sentence. */
export const syncErrorLabels: Record<SyncError, string> = {
  not_seeded: "Seed not applied yet",
  ghl_unconfigured: "GHL not configured",
  ghl_denied: "GHL token refused",
  ghl_incomplete: "Incomplete GHL list",
  ghl_error: "GHL did not answer",
  too_large: "Too many new players",
  write_failed: "Write failed",
};

/** A `ghl_sync_runs` row as D1 returns it. */
export type SyncRunRow = { id: string; trigger: SyncTrigger; started_at: string; finished_at: string; status: SyncStatus; seen: number; added: number; refreshed?: number | null; skipped: number; error: string | null };
export const syncRunOf = (row: SyncRunRow): SyncRun => ({
  id: row.id, trigger: row.trigger, startedAt: row.started_at, finishedAt: row.finished_at, status: row.status,
  seen: Number(row.seen) || 0, added: Number(row.added) || 0, refreshed: Number(row.refreshed) || 0, skipped: Number(row.skipped) || 0,
  error: (SYNC_ERRORS as readonly string[]).includes(row.error ?? "") ? row.error as SyncError : null,
});

/**
 * A time in Manila, 12-hour with the zone: "10 Nov 2026, 2:30 AM PHT" ("2:30:05 AM" with `seconds`). The Sync history table, and Player Detail's "Copied from GHL"
 * line (plan 0084) with seconds, so a Refresh within the same minute still shows a new time.
 */
export const manilaTime = (iso: string, seconds = false) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const day = date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Manila" });
  const time = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", ...(seconds ? { second: "2-digit" as const } : {}), hour12: true, timeZone: "Asia/Manila" });
  return `${day}, ${time} PHT`;
};

/** The import page's "Sync history" table: the trigger in a word, the page sizes it offers and one page of runs as the route answers it. */
export const syncHistoryTriggerLabels: Record<SyncTrigger, string> = { cron: "Scheduled", manual: "Manual" };
export const SYNC_HISTORY_PAGE_SIZES = [20, 50, 100] as const;
export type SyncRunPage = { rows: SyncRun[]; total: number; page: number; pageSize: number };
