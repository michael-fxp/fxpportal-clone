import { CV_PHOTO_ID, CV_PUBLIC_PHOTO_DIR, CV_PUBLIC_PHOTO_FILE, cvPhotoKey, isPublicPhotoKey, newPublicPhotoKey } from "@/lib/cv-answers";
import { footageType } from "@/lib/video-files";

/*
 * Issue #695 (epic #703): the public copy of the CV form photo, for the CV Generator `?cv=` link. The private photo (`cvs/<contact>/answers-photo-<id>`) is never served without a session; the copy under
 * `cv-photos/<uuid>.<ext>` is served to anyone who has the random address, because the generator page (another site) loads it as an image. The key is stored on the answers row
 * (`player_cv_answers.public_photo_key`), set by the server only. It is deleted when the player replaces the photo, on Anonymise and when the player's CV is deleted. Logs carry an event name only.
 */

/** Copies the player's form photo to a new public key and answers the key; null when there is no photo, it is not in the bucket or it is not an image. Nothing is written to D1 here. */
export async function copyPublicPhoto(files: Pick<R2Bucket, "get" | "put"> | undefined, contactId: string, photoFileId: string | null): Promise<string | null> {
  if (!files || !photoFileId || !CV_PHOTO_ID.test(photoFileId)) return null;
  try {
    const source = await files.get(cvPhotoKey(contactId, photoFileId));
    if (!source) return null;
    const type = footageType(source.httpMetadata?.contentType ?? "");
    if (!type || type.kind !== "photo") { await source.body.cancel().catch(() => undefined); return null; }
    const key = newPublicPhotoKey(type.ext);
    await files.put(key, await source.arrayBuffer(), { httpMetadata: { contentType: type.mime } });
    return key;
  } catch { console.error(JSON.stringify({ event: "cv_public_photo_copy_failed" })); return null; }
}

/** The public key on a contact's answers row, or null (none, or not of the right shape). */
export async function readPublicPhotoKey(database: D1Database, contactId: string): Promise<string | null> {
  const row = await database.prepare("SELECT public_photo_key FROM player_cv_answers WHERE contact_id = ?").bind(contactId).first<{ public_photo_key: string | null }>();
  return isPublicPhotoKey(row?.public_photo_key) ? row.public_photo_key : null;
}

/** Deletes public objects, never throws: a failure is logged and answers false (the key stays on the row, so a later pass can try again). */
export async function deletePublicPhotos(files: Pick<R2Bucket, "delete"> | undefined, keys: readonly (string | null | undefined)[]): Promise<boolean> {
  const valid = keys.filter(isPublicPhotoKey);
  if (!valid.length) return true;
  try { if (!files) throw new Error("no bucket"); await files.delete(valid); return true; } catch { console.error(JSON.stringify({ event: "cv_public_photo_delete_failed" })); return false; }
}

/**
 * Removes a contact's public copy: the object first, then the key on the row (only while it is still the key that was deleted, so a copy made meanwhile by a new submission stays).
 * When the object cannot be deleted the key stays on the row and the answer is false.
 */
export async function dropPublicPhoto(database: D1Database, files: Pick<R2Bucket, "delete"> | undefined, contactId: string): Promise<boolean> {
  const key = await readPublicPhotoKey(database, contactId);
  if (!key) return true;
  if (!(await deletePublicPhotos(files, [key]))) return false;
  await database.prepare("UPDATE player_cv_answers SET public_photo_key = NULL WHERE contact_id = ? AND public_photo_key = ?").bind(contactId, key).run();
  return true;
}

const HEADERS = {
  "cache-control": "no-store", "x-robots-tag": "noindex, nofollow, noarchive", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
  "content-security-policy": "default-src 'none'; img-src 'self'", "access-control-allow-origin": "*", "cross-origin-resource-policy": "cross-origin",
} as const;
const notFound = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store", "x-robots-tag": "noindex", "content-type": "text/plain; charset=utf-8" } });

/**
 * GET /cv-photos/<uuid>.<ext>: the public copy, with no cookie. Only a file name of the exact shape is looked up, and only an image is served. Never cached, so a deleted copy stops loading at once.
 * Any failure is the same 404.
 */
export async function servePublicPhoto(files: Pick<R2Bucket, "get"> | undefined, file: string): Promise<Response> {
  if (!files || !CV_PUBLIC_PHOTO_FILE.test(file)) return notFound();
  let object: R2ObjectBody | null;
  try { object = await files.get(`${CV_PUBLIC_PHOTO_DIR}${file}`); } catch { console.error(JSON.stringify({ event: "cv_public_photo_read_failed" })); return notFound(); }
  if (!object) return notFound();
  const type = footageType(object.httpMetadata?.contentType ?? "");
  if (!type || type.kind !== "photo") { await object.body.cancel().catch(() => undefined); return notFound(); }
  return new Response(object.body, { headers: { ...HEADERS, "content-type": type.mime, "content-length": String(object.size), "content-disposition": "inline" } });
}
