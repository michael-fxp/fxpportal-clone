import { actorIdOf } from "@/lib/portal-context";
import { videoActorId } from "@/lib/video";
import { WITHDRAW_MESSAGES, cvDeletable, cvDeleteSchema, videoWithdrawSchema, videoWithdrawable } from "@/lib/withdrawals";
import type { VideoActor, VideoStatus } from "@/lib/video";
import { CvError, ownContact, readCv } from "./cv";
import { dropPublicPhoto } from "./cv-public-photo";
import type { GhlConfig } from "./ghl";
import { footageOpenSql } from "./held-players";
import type { OwnAccount } from "./own-contact";
import { VideoError } from "./videos";

/*
 * Issue #163: a player deletes their own uploaded CV, or withdraws their own highlight submission, before the team starts work on it.
 * The rows are deleted, not marked: a CHECK rebuild of `player_videos` would erase its cascading children, and every read path, the one-open-video index and the
 * `NOT EXISTS` guard of a new submission stay correct with no change. `player_asset_deletions` keeps the audit record (who, when, from which status, a snapshot).
 *
 * Each delete is one D1 batch (one transaction). Every statement is guarded by the row exactly as it was read (status, file, `updated_at`), and the snapshot and key list
 * are built inside the batch from the rows being deleted, never from the read, so they match what was deleted. The last statement is the DELETE: when it deleted nothing (and so no audit row was written) the answer is a 409.
 * The R2 objects go after the commit, from the keys in the committed audit row. A failed R2 delete is logged and the request still succeeds: the keys are in
 * `deleted_file_keys`, so they are never served or linked again.
 * The admins get one in-app notice per deletion, in the same batch and only when the audit row was written.
 */

type Guard = { sql: string; values: unknown[] };
type Removal = { id: string; contactId: string; at: string };
const now = () => new Date().toISOString();
/**
 * Issue #820: D1 takes at most 2,000,000 bytes in one row. A link of 2,000 characters is stored percent-encoded, up to 18,000, so 80 of them with their titles and timestamps went over it
 * and the withdrawal failed. The snapshot keeps the first 8,000 characters of a link: every link of plain text is whole, and the largest submission is about 1.4 MB.
 */
const SNAPSHOT_LINK_MAX = 8000;

/** The admins' notice, written only if the batch wrote the audit row `deletionId`, so a lost race or a retry tells nobody. */
function adminNotice(database: D1Database, input: { deletionId: string; kind: string; title: string; body: string; href: string; at: string; /** Issue #819: none while this contact's footage waits for funds. */ footageOf?: string }) {
  return database.prepare(`INSERT OR IGNORE INTO notifications (id, account_id, kind, title, body, href, created_at)
    SELECT 'wd-' || lower(hex(randomblob(16))), a.id, ?, ?, ?, ?, ? FROM account a WHERE a.role = 'admin' AND a.status = 'active' AND EXISTS (SELECT 1 FROM player_asset_deletions WHERE id = ?)${input.footageOf ? ` AND ${footageOpenSql("?")}` : ""}`)
    .bind(input.kind, input.title, input.body, input.href, input.at, input.deletionId, ...(input.footageOf ? [input.footageOf] : []));
}
const playerHref = (contactId: string) => `/players/${encodeURIComponent(contactId)}`;
const nameOf = (name: string | null | undefined) => name?.trim() || "A player";

/** Deletes the R2 objects named in the committed audit row. Never throws: a failure is logged by event name. */
async function dropFiles(database: D1Database, files: Pick<R2Bucket, "delete"> | undefined, deletionId: string, event: string) {
  try {
    const row = await database.prepare("SELECT file_keys FROM player_asset_deletions WHERE id = ?").bind(deletionId).first<{ file_keys: string }>();
    const keys = (JSON.parse(row?.file_keys ?? "[]") as unknown[]).filter((key): key is string => typeof key === "string" && key.length > 0);
    if (!keys.length) return;
    if (!files) throw new Error("no bucket");
    await files.delete(keys);
  } catch { console.error(JSON.stringify({ event })); }
}

/**
 * DELETE /api/player/cv: the signed-in player's own uploaded CV, while it is `own_check` or `own_failed`. `fileId` is the file the page showed; the key is rebuilt from the
 * session's contact. The CV's events go too (their copy is in the snapshot), so a new CV starts a clean history with no old note.
 */
export async function deleteOwnCv(config: GhlConfig, database: D1Database, files: Pick<R2Bucket, "delete"> | undefined, account: OwnAccount, body: unknown, at = now()): Promise<Removal> {
  const input = cvDeleteSchema.safeParse(body);
  if (!input.success) throw new CvError(WITHDRAW_MESSAGES.bad, 400);
  const own = await ownContact(config, database, account), contactId = own.contactId, key = `cv/${contactId}/${input.data.fileId}`;
  const row = await readCv(database, contactId);
  if (!row || !cvDeletable({ status: row.status, source: row.source, hasFile: Boolean(row.file_key) }) || row.file_key !== key) throw new CvError(WITHDRAW_MESSAGES.cvChanged, 409);
  const id = crypto.randomUUID();
  const guard: Guard = { sql: "contact_id = ? AND source = 'own' AND status = ? AND file_key = ? AND updated_at = ?", values: [contactId, row.status, key, row.updated_at] };
  const cvExists = `EXISTS (SELECT 1 FROM player_cvs WHERE ${guard.sql})`;
  const results = await database.batch([
    database.prepare(`INSERT INTO player_asset_deletions (id, contact_id, actor_account_id, kind, from_status, snapshot, file_keys, created_at)
      SELECT ?, c.contact_id, ?, 'cv', c.status,
        json_object('cv', json_object('contact_id', c.contact_id, 'player_account_id', c.player_account_id, 'player_name', c.player_name, 'source', c.source, 'status', c.status, 'file_key', c.file_key,
            'file_name', c.file_name, 'review_url', c.review_url, 'approved_at', c.approved_at, 'created_at', c.created_at, 'updated_at', c.updated_at),
          'events', (SELECT json_group_array(json_object('actor_account_id', e.actor_account_id, 'from_status', e.from_status, 'to_status', e.to_status, 'note', e.note, 'created_at', e.created_at))
            FROM (SELECT * FROM player_cv_events WHERE contact_id = ? ORDER BY created_at, rowid) e)),
        json_array(c.file_key), ?
      FROM player_cvs c WHERE c.contact_id = ? AND c.source = 'own' AND c.status = ? AND c.file_key = ? AND c.updated_at = ?`).bind(id, actorIdOf(account), contactId, at, ...guard.values),
    database.prepare(`INSERT OR IGNORE INTO deleted_file_keys (file_key, created_at) SELECT file_key, ? FROM player_cvs WHERE ${guard.sql}`).bind(at, ...guard.values),
    adminNotice(database, { deletionId: id, kind: "cv_deleted", title: `${nameOf(row.player_name)} deleted their uploaded CV`, body: "There is nothing to check now. The deletion is in the player's activity.", href: playerHref(contactId), at }),
    database.prepare(`DELETE FROM player_cv_events WHERE contact_id = ? AND ${cvExists}`).bind(contactId, ...guard.values),
    database.prepare(`DELETE FROM player_cvs WHERE ${guard.sql}`).bind(...guard.values),
  ]);
  if ((results.at(-1)?.meta.changes ?? 0) !== 1) throw new CvError(WITHDRAW_MESSAGES.cvChanged, 409);
  await dropFiles(database, files, id, "cv_file_cleanup_failed");
  // Issue #695: a deleted CV takes the public copy of the form photo with it, so the CV Generator link stops showing it. Best effort, like the file cleanup.
  await dropPublicPhoto(database, files, contactId).catch(() => { console.error(JSON.stringify({ event: "cv_public_photo_cleanup_failed" })); });
  return { id, contactId, at };
}

/**
 * DELETE /api/player/video: the player's own submission, by its ID, while it is `admin_review` or `files_missing` with no editor. The contact comes from the session, so another
 * player's ID is a 404. An ID this player already withdrew is a 409, even when a new video exists.
 */
export async function withdrawPlayerVideo(database: D1Database, files: Pick<R2Bucket, "delete"> | undefined, contactId: string, actor: VideoActor, body: unknown, at = now()): Promise<Removal> {
  const input = videoWithdrawSchema.safeParse(body);
  if (!input.success) throw new VideoError(WITHDRAW_MESSAGES.bad, 400);
  const videoId = input.data.id;
  const row = await database.prepare("SELECT id, player_name, status, assigned_editor_id, updated_at FROM player_videos WHERE id = ? AND ghl_contact_id = ?").bind(videoId, contactId)
    .first<{ id: string; player_name: string; status: VideoStatus; assigned_editor_id: string | null; updated_at: string }>();
  if (!row) {
    const withdrawn = await database.prepare("SELECT 1 AS found FROM player_asset_deletions WHERE contact_id = ? AND kind = 'video' AND json_extract(snapshot, '$.video.id') = ?").bind(contactId, videoId).first();
    throw withdrawn ? new VideoError(WITHDRAW_MESSAGES.videoChanged, 409) : new VideoError("Video not found.", 404);
  }
  if (!videoWithdrawable({ status: row.status, assignedEditorId: row.assigned_editor_id })) throw new VideoError(WITHDRAW_MESSAGES.videoChanged, 409);
  const id = crypto.randomUUID();
  // `updated_at` changes on every submit and correction, so footage swapped between the read and this batch is a 409.
  const guard: Guard = { sql: "id = ? AND ghl_contact_id = ? AND status = ? AND assigned_editor_id IS NULL AND updated_at = ?", values: [videoId, contactId, row.status, row.updated_at] };
  const videoExists = `EXISTS (SELECT 1 FROM player_videos WHERE ${guard.sql})`;
  const results = await database.batch([
    database.prepare(`INSERT INTO player_asset_deletions (id, contact_id, actor_account_id, kind, from_status, snapshot, file_keys, created_at)
      SELECT ?, v.ghl_contact_id, ?, 'video', v.status,
        json_object('video', json_object('id', v.id, 'ghl_contact_id', v.ghl_contact_id, 'player_name', v.player_name, 'status', v.status, 'assigned_editor_id', v.assigned_editor_id,
            'assigned_at', v.assigned_at, 'on_screen_label', v.on_screen_label, 'clip_note', v.clip_note, 'missing_files_note', v.missing_files_note, 'revision_count', v.revision_count,
            'review_sent_at', v.review_sent_at, 'last_reminder_at', v.last_reminder_at, 'approved_at', v.approved_at, 'cv_url', v.cv_url, 'created_at', v.created_at, 'updated_at', v.updated_at),
          'events', (SELECT json_group_array(json_object('id', e.id, 'actor_id', e.actor_id, 'from_status', e.from_status, 'to_status', e.to_status, 'note', e.note, 'created_at', e.created_at,
              'event_kind', e.event_kind, 'previous_editor_id', e.previous_editor_id, 'new_editor_id', e.new_editor_id))
            FROM (SELECT * FROM player_video_events WHERE video_id = ? ORDER BY created_at, rowid) e),
          'files', (SELECT json_group_array(json_object('id', f.id, 'kind', f.kind, 'url', substr(f.url, 1, ${SNAPSHOT_LINK_MAX}), 'title', f.title, 'timestamps', f.timestamps, 'duration_seconds', f.duration_seconds,
              'link_kind', f.link_kind, 'file_key', f.file_key, 'created_at', f.created_at))
            FROM (SELECT * FROM player_video_files WHERE video_id = ? ORDER BY created_at, rowid) f)),
        (SELECT json_group_array(file_key) FROM (SELECT file_key FROM player_video_files WHERE video_id = ? AND file_key IS NOT NULL ORDER BY created_at, rowid)), ?
      FROM player_videos v WHERE v.id = ? AND v.ghl_contact_id = ? AND v.status = ? AND v.assigned_editor_id IS NULL AND v.updated_at = ?`).bind(id, videoActorId(actor), videoId, videoId, videoId, at, ...guard.values),
    database.prepare(`INSERT OR IGNORE INTO deleted_file_keys (file_key, created_at) SELECT file_key, ? FROM player_video_files WHERE video_id = ? AND file_key IS NOT NULL AND ${videoExists}`).bind(at, videoId, ...guard.values),
    // Issue #819: the admins never heard of footage that waits for funds.
    adminNotice(database, { deletionId: id, kind: "video_withdrawn", title: `${nameOf(row.player_name)} withdrew their highlight submission`, body: "Their photos and clips were deleted. They can send a new submission.", href: playerHref(contactId), at, footageOf: contactId }),
    // The files and events cascade (`ON DELETE CASCADE`); their copy is in the snapshot.
    database.prepare(`DELETE FROM player_videos WHERE ${guard.sql}`).bind(...guard.values),
  ]);
  // D1 counts the cascaded file and event rows in the DELETE's changes, so the audit row (same guard, same transaction) says whether the video was deleted.
  if ((results[0]?.meta.changes ?? 0) !== 1 || (results.at(-1)?.meta.changes ?? 0) < 1) throw new VideoError(WITHDRAW_MESSAGES.videoChanged, 409);
  await dropFiles(database, files, id, "video_file_cleanup_failed");
  return { id, contactId, at };
}

/** The player's deletions, for the activity on Player Detail: when and what. */
export async function playerWithdrawals(database: D1Database, contactId: string) {
  return (await database.prepare("SELECT id, kind, created_at AS at FROM player_asset_deletions WHERE contact_id = ? ORDER BY created_at").bind(contactId).all<{ id: string; kind: "cv" | "video"; at: string }>()).results;
}
