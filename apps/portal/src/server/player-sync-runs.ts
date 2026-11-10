import { syncRunOf } from "@/lib/player-sync";
import type { SyncRunPage, SyncRunRow } from "@/lib/player-sync";

/**
 * One page of `ghl_sync_runs` for the import page's "Sync history" table (plan 0083): newest first (`started_at`, then `id` so equal times keep one order),
 * paged in SQL. Read only. The table holds counts and short error codes, no contact data.
 */
export async function syncRunPage(database: D1Database, page: number, pageSize: number): Promise<SyncRunPage> {
  const [counted, listed] = await database.batch([
    database.prepare("SELECT count(*) AS n FROM ghl_sync_runs"),
    database.prepare(`SELECT id, "trigger", started_at, finished_at, status, seen, added, refreshed, skipped, error FROM ghl_sync_runs ORDER BY started_at DESC, id DESC LIMIT ? OFFSET ?`)
      .bind(pageSize, (page - 1) * pageSize),
  ]);
  const total = Number((counted.results[0] as { n: number } | undefined)?.n ?? 0);
  return { rows: (listed.results as SyncRunRow[]).map(syncRunOf), total, page, pageSize };
}
