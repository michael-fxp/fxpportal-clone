import type { CvVersion, CvVersionTrigger } from "@/lib/cv";
import type { CvAnswers } from "@/lib/cv-answers";
import { cvPhotoKey, readCvAnswers } from "@/lib/cv-answers";
import { fxpCvFileName } from "@/lib/cv-template";
import { newCvKey } from "./cv-files";
import { renderFxpCvPdf } from "./cv-pdf";
import type { CvPdfPhoto } from "./cv-pdf";
import { cvAdminNotices, cvPlayerNotice, writeCvNotices } from "./cv-notices";

/**
 * Issue #182: FXP-branded CV generation, regeneration on highlight video approval, and version history.
 * Every generated CV is stored as a new immutable object in R2 and recorded in `player_cv_versions`.
 * `player_cvs.file_key` is always updated to the newest version so every link (player, admin, hosted club link) shows the latest CV,
 * while earlier versions remain in `player_cv_versions` for admin inspection.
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

/** Latest approved highlight video link for a contact (admin passed final check -> player_review, or player approved -> done). */
export async function latestApprovedVideoUrl(database: D1Database, contactId: string): Promise<string> {
  const row = await database.prepare(`SELECT f.url FROM player_video_files f JOIN player_videos v ON v.id = f.video_id
    WHERE v.ghl_contact_id = ? AND v.status IN ('player_review', 'done') AND f.kind = 'final'
    ORDER BY v.updated_at DESC, v.rowid DESC, f.created_at DESC, f.rowid DESC LIMIT 1`).bind(contactId).first<{ url: string }>();
  return row?.url ?? "";
}

async function loadCvPhoto(files: Pick<R2Bucket, "get"> | undefined, contactId: string, photoFileId: string | null): Promise<CvPdfPhoto | null> {
  if (!files || !photoFileId) return null;
  try {
    const object = await files.get(cvPhotoKey(contactId, photoFileId));
    if (!object) return null;
    const mime = object.httpMetadata?.contentType ?? "";
    if (mime !== "image/jpeg" && mime !== "image/png") {
      await object.body.cancel().catch(() => undefined);
      return null;
    }
    return { bytes: new Uint8Array(await object.arrayBuffer()), mime };
  } catch {
    return null;
  }
}

export type StoredCvVersion = {
  id: string;
  versionNumber: number;
  fileKey: string;
  fileName: string;
  highlightVideoUrl: string | null;
};

/**
 * Generates an FXP-branded CV PDF from `answers`, stores it in R2, records a new row in `player_cv_versions`,
 * and updates `player_cvs.file_key` / `file_name` / `updated_at` so the new version replaces the old one everywhere.
 * `expectedFileKey` is the file the caller saw on the CV when it decided to render (null: no file yet). The version row and the update both need the CV to still have it, so a PDF an admin
 * uploaded after the caller looked, or while this one was rendering, is never overwritten: nothing is written, the render is removed again and the answer is null.
 */
export async function generateAndStoreFxpCv(
  database: D1Database,
  files: Pick<R2Bucket, "put" | "get" | "delete"> | undefined,
  input: { contactId: string; answers: CvAnswers; actorId: string; trigger: CvVersionTrigger; expectedFileKey: string | null; highlightVideoUrl?: string | null; at?: string },
): Promise<StoredCvVersion | null> {
  if (!files || typeof files.put !== "function") return null;
  const at = input.at ?? new Date().toISOString();
  const videoUrl = input.highlightVideoUrl !== undefined
    ? (input.highlightVideoUrl ?? "")
    : await latestApprovedVideoUrl(database, input.contactId);
  const photo = typeof files.get === "function" ? await loadCvPhoto(files, input.contactId, input.answers.photoFileId) : null;
  const { bytes } = await renderFxpCvPdf(input.answers, { highlightVideoUrl: videoUrl || null, photo });

  const latest = await database.prepare("SELECT COALESCE(MAX(version_number), 0) AS n FROM player_cv_versions WHERE contact_id = ?").bind(input.contactId).first<{ n: number }>();
  const versionNumber = (latest?.n ?? 0) + 1;
  const fileKey = newCvKey(input.contactId);
  const fileName = fxpCvFileName(input.answers.name, versionNumber);
  const id = crypto.randomUUID();

  await files.put(fileKey, bytes, { httpMetadata: { contentType: "application/pdf" } });
  let replaced = false;
  try {
    const [, update] = await database.batch([
      database.prepare("INSERT INTO player_cv_versions (id, contact_id, version_number, file_key, file_name, highlight_video_url, trigger, created_by, created_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM player_cvs WHERE contact_id = ? AND file_key IS ?)")
        .bind(id, input.contactId, versionNumber, fileKey, fileName, videoUrl || null, input.trigger, input.actorId, at, input.contactId, input.expectedFileKey),
      database.prepare("UPDATE player_cvs SET file_key = ?, file_name = ?, updated_at = ? WHERE contact_id = ? AND file_key IS ?")
        .bind(fileKey, fileName, at, input.contactId, input.expectedFileKey),
    ]);
    replaced = update.meta.changes === 1;
  } catch (error) {
    if (typeof files.delete === "function") await files.delete(fileKey).catch(() => undefined);
    throw error;
  }
  if (!replaced) {
    if (typeof files.delete === "function") await files.delete(fileKey).catch(() => undefined);
    return null;
  }

  return { id, versionNumber, fileKey, fileName, highlightVideoUrl: videoUrl || null };
}

/**
 * Issue #182: when an admin approves a highlight video (passes final check), its link fills the CV's highlight-video slot
 * and the CV regenerates automatically. Replaces `player_cvs.file_key` everywhere while keeping earlier versions in `player_cv_versions`.
 * Returns the new version when regenerated, or null when the player has no submitted CV answers yet or the CV's file is an admin's upload (the admin is told instead, see below).
 * Issue #269: the player is told in-app, once per approved video (the notice's key is the video), best effort after the new version is stored.
 */
export async function regenerateCvForApprovedVideo(
  database: D1Database,
  files: Pick<R2Bucket, "put" | "get" | "delete"> | undefined,
  videoId: string,
  actorId: string,
  at = new Date().toISOString(),
): Promise<StoredCvVersion | null> {
  const video = await database.prepare(`SELECT v.ghl_contact_id, (SELECT f.url FROM player_video_files f WHERE f.video_id = v.id AND f.kind = 'final' ORDER BY f.created_at DESC, f.rowid DESC LIMIT 1) AS final_url
    FROM player_videos v WHERE v.id = ?`).bind(videoId).first<{ ghl_contact_id: string; final_url: string | null }>();
  if (!video?.ghl_contact_id || !video.final_url) return null;

  const [cv, answersRow] = await Promise.all([
    database.prepare(`SELECT c.contact_id, c.player_account_id, c.player_name, c.file_key,
        (SELECT v.trigger FROM player_cv_versions v WHERE v.contact_id = c.contact_id AND v.file_key = c.file_key ORDER BY v.version_number DESC, v.rowid DESC LIMIT 1) AS file_trigger
      FROM player_cvs c WHERE c.contact_id = ?`).bind(video.ghl_contact_id).first<{ contact_id: string; player_account_id: string; player_name: string; file_key: string | null; file_trigger: string | null }>(),
    database.prepare("SELECT submitted_answers FROM player_cv_answers WHERE contact_id = ?").bind(video.ghl_contact_id).first<{ submitted_answers: string | null }>(),
  ]);
  if (!cv || !answersRow?.submitted_answers) return null;
  // Issue #653 (review): the PDF the admin made in the CV Generator and uploaded is the player's CV; the portal never replaces it with its own render (that would 409 the player's Approve, or swap
  // the file clubs see). The admin is told once per approved video to add the link in the generator and upload a new PDF.
  if (cv.file_trigger === "admin_upload") {
    await writeCvNotices(database, await cvAdminNotices(database, { kind: "cv_video_link_needed", eventKey: `video|${videoId}`, contactId: cv.contact_id, player: cv.player_name, at }));
    return null;
  }

  const answers = readCvAnswers(answersRow.submitted_answers);
  const stored = await generateAndStoreFxpCv(database, files, {
    contactId: video.ghl_contact_id,
    answers,
    actorId,
    trigger: "video_approved",
    expectedFileKey: cv.file_key,
    highlightVideoUrl: video.final_url,
    at,
  });
  if (stored) await writeCvNotices(database, [await cvPlayerNotice(database, { kind: "cv_regenerated", eventKey: `video|${videoId}`, accountId: cv.player_account_id, at })]);
  return stored;
}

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
