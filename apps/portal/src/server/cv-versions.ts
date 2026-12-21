import type { CvVersion, CvVersionTrigger } from "@/lib/cv";

/**
 * Issue #182, changed by issue #695: the version history of a CV. Every PDF an admin uploads is recorded in `player_cv_versions` as the next version, and `player_cvs.file_key` is the newest one, so every link
 * (player, admin, hosted club link) shows the latest CV. The portal no longer makes a PDF itself: versions made earlier by its renderer (`form_submit`, `video_approved`, `admin_regenerate`) stay in the table
 * and in History, and open like any other version.
 */
export type CvVersionRow = {
  id: string;
  contact_id: string;
  version_number: number;
  file_key: string;
  file_name: string;
  highlight_video_url: string | null;
  trigger: CvVersionTrigger;
  created_by: string;
  created_at: string;
};

/**
 * The statement that records an admin-uploaded PDF in `player_cv_versions` as the next version, so earlier versions remain available to admin. It belongs in the batch of the move that
 * stores the PDF (`after` of `applyMove`): it writes only when that file is now the CV's, stored at `at`, so a move that did not happen leaves no version row and a retry cannot add a second.
 */
export function adminUploadVersionStatement(database: D1Database, contactId: string, fields: { file_key: string; file_name: string }, actorId: string, at: string): D1PreparedStatement {
  return database.prepare(`INSERT INTO player_cv_versions (id, contact_id, version_number, file_key, file_name, highlight_video_url, trigger, created_by, created_at)
    SELECT ?, ?, (SELECT COALESCE(MAX(version_number), 0) + 1 FROM player_cv_versions WHERE contact_id = ?), ?, ?, NULL, 'admin_upload', ?, ?
    WHERE EXISTS (SELECT 1 FROM player_cvs WHERE contact_id = ? AND file_key = ? AND updated_at = ?)`)
    .bind(crypto.randomUUID(), contactId, contactId, fields.file_key, fields.file_name, actorId, at, contactId, fields.file_key, at);
}

/** Lists all stored CV versions for a contact, newest first (for admin review). */
export async function listCvVersions(database: D1Database, contactId: string): Promise<CvVersion[]> {
  const { results } = await database.prepare("SELECT id, version_number, file_name, highlight_video_url, trigger, created_at FROM player_cv_versions WHERE contact_id = ? ORDER BY version_number DESC, rowid DESC")
    .bind(contactId).all<Pick<CvVersionRow, "id" | "version_number" | "file_name" | "highlight_video_url" | "trigger" | "created_at">>();
  return results.map(row => ({
    id: row.id,
    versionNumber: row.version_number,
    fileName: row.file_name,
    highlightVideoUrl: row.highlight_video_url,
    trigger: row.trigger,
    createdAt: row.created_at,
  }));
}

/** Reads a specific stored version row for admin download/preview. */
export async function readCvVersion(database: D1Database, contactId: string, versionId: string) {
  return database.prepare("SELECT contact_id, file_key, file_name FROM player_cv_versions WHERE contact_id = ? AND id = ?")
    .bind(contactId, versionId).first<{ contact_id: string; file_key: string; file_name: string }>();
}
