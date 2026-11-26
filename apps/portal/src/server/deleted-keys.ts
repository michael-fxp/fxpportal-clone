/*
 * Issue #163: the R2 keys of deleted CVs and withdrawn highlight submissions (`deleted_file_keys`). No other import, so the video modules can use it without a cycle.
 */
type Guard = { sql: string; values: unknown[] };

/** The keys of these files that were deleted earlier. */
export async function deletedKeys(database: D1Database, keys: readonly string[]): Promise<Set<string>> {
  if (!keys.length) return new Set();
  const { results } = await database.prepare(`SELECT file_key FROM deleted_file_keys WHERE file_key IN (${keys.map(() => "?").join(",")})`).bind(...keys).all<{ file_key: string }>();
  return new Set(results.map(row => row.file_key));
}
/** A SQL condition that none of these keys was deleted, for a batch that links them. Empty without keys. */
export const notDeletedSql = (keys: readonly string[]): Guard | undefined =>
  keys.length ? { sql: `NOT EXISTS (SELECT 1 FROM deleted_file_keys WHERE file_key IN (${keys.map(() => "?").join(",")}))`, values: [...keys] } : undefined;
