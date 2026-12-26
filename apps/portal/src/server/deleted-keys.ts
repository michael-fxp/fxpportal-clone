/*
 * Issue #163: the R2 keys of deleted CVs and withdrawn highlight submissions (`deleted_file_keys`). No other import, so the video modules can use it without a cycle.
 */
type Guard = { sql: string; values: unknown[] };
/** The keys go in as one JSON value: D1 binds at most 100 values per query, and a full send has 83 files next to its own values (issue #820). */
const IN_KEYS = "file_key IN (SELECT value FROM json_each(?))";

/** The keys of these files that were deleted earlier. */
export async function deletedKeys(database: D1Database, keys: readonly string[]): Promise<Set<string>> {
  if (!keys.length) return new Set();
  const { results } = await database.prepare(`SELECT file_key FROM deleted_file_keys WHERE ${IN_KEYS}`).bind(JSON.stringify(keys)).all<{ file_key: string }>();
  return new Set(results.map(row => row.file_key));
}
/** A SQL condition that none of these keys was deleted, for a batch that links them. Empty without keys. */
export const notDeletedSql = (keys: readonly string[]): Guard | undefined =>
  keys.length ? { sql: `NOT EXISTS (SELECT 1 FROM deleted_file_keys WHERE ${IN_KEYS})`, values: [JSON.stringify(keys)] } : undefined;
