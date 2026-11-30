/**
 * Issue #85: an application put On hold (stored status `rejected`) is anonymised 180 days after the decision. A soft delete (owner decision, 12 Nov 2026): the row
 * stays as an audit record with its id, status, dates and decision history, but the answers, both emails and the receipt list are blanked and the receipt files deleted and `purged_at` is set,
 * which takes it out of the Approvals queue and the closer lists. GHL is never touched: the contact stays there. Runs from the daily sync cron.
 */
export const ON_HOLD_DAYS = 180;

/** The receipt store: only listing and deleting are needed. */
export type ReceiptFiles = Pick<R2Bucket, "list" | "delete">;

/** Deletes every object under `prefix`, page by page. Throws when a list or delete fails (the caller then keeps the row for another try). Shared with the admin's anonymise (#279). */
export async function deleteFilesUnder(files: ReceiptFiles, prefix: string) {
  for (let cursor: string | undefined, more = true; more;) {
    const page = await files.list({ prefix, cursor });
    if (page.objects.length) await files.delete(page.objects.map(object => object.key));
    more = page.truncated; cursor = page.truncated ? page.cursor : undefined;
  }
}

/**
 * The soft delete of one registration (#85): answers, both emails, the receipt list and the decision reason blanked, `purged_at` set; id, status, dates and decision history
 * stay. `where` narrows it (the On hold purge adds its status rule). Shared with the admin's "Anonymise player" (#279).
 */
export const anonymiseSubmissionStatement = (database: D1Database, id: string, at: string, where = "") =>
  database.prepare(`UPDATE onboarding_submissions SET answers_json = '{}', player_email = '', guardian_email = NULL, files_json = '[]', decision_reason = NULL,
    purged_at = ?, updated_at = ? WHERE id = ? ${where}`).bind(at, at, id);

/**
 * Anonymises every on-hold registration decided at least 180 days before `now`. Returns how many rows it changed.
 * Its receipts (every object under `submissions/<id>/`, including replaced ones) are deleted from R2 first; a row is blanked only after that succeeds, so the keys are
 * never lost while a file remains (sol-loop review of PR #98). A failed delete leaves the row for the next daily run. Without the bucket nothing is anonymised.
 */
export async function purgeOnHold(database: D1Database, files: ReceiptFiles | undefined, now: number = Date.now()): Promise<number> {
  if (!files) { console.error(JSON.stringify({ event: "on_hold_purge_no_bucket" })); return 0; }
  const at = new Date(now).toISOString(), cutoff = new Date(now - ON_HOLD_DAYS * 86_400_000).toISOString();
  const { results } = await database.prepare("SELECT id FROM onboarding_submissions WHERE status = 'rejected' AND purged_at IS NULL AND decided_at IS NOT NULL AND decided_at <= ?")
    .bind(cutoff).all<{ id: string }>();
  let changed = 0;
  for (const { id } of results) {
    try { await deleteFilesUnder(files, `submissions/${id}/`); } catch { console.error(JSON.stringify({ event: "on_hold_receipt_delete_failed" })); continue; }
    const result = await anonymiseSubmissionStatement(database, id, at, "AND status = 'rejected' AND purged_at IS NULL").run();
    changed += result.meta.changes ?? 0;
  }
  return changed;
}
