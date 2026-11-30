import { FOOTAGE_FILE_PATH, PART_BYTES, ZIP_TYPE, editKey, editType, footageIdOf, footageKey, footageType, footageUrl, headMatches, isFootageId, kindOfId, maxBytesOf, maxEditBytes, maxParts, servedType, zipMatches } from "@/lib/video-files";
import type { EditKind, EditUpload, EditUploadStart, FootageUpload } from "@/lib/video-files";
import { CAPCUT_STATUSES, finalLinkVisible } from "@/lib/video";
import type { VideoActor, VideoStatus, VideoSubmission } from "@/lib/video";
import { VideoError } from "./videos";
import { notHeldSql } from "./held-players";
import { deletedKeys } from "./deleted-keys";

/**
 * The player's uploaded photos and clips in the private bucket (issue #88), under `videos/<contact id>/`. The upload stores the object with no D1 row: the submission links it.
 * An object uploaded but never submitted stays in the bucket, unserved to anyone but its player (no lifecycle rule on `videos/` yet).
 */
const HEADERS = {
  "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow, noarchive", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
  // media-src and img-src 'self' (QA of PR #100): without them a clip or photo opened in its own tab is blocked by the browser's own media viewer; scripts stay off.
  "content-security-policy": "default-src 'none'; media-src 'self'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'",
} as const;
export const UPLOAD_MESSAGES = {
  type: "Choose a JPG, PNG or WebP image, or an MP4, MOV or WebM video.",
  content: "This file's content does not match its type. Choose a valid image or video file.",
  empty: "Choose a file that is not empty.",
  length: "The request needs a length.",
  tooLarge: (kind: "photo" | "clip") => (kind === "clip" ? "Choose a video up to 100 MB." : "Choose an image up to 10 MB."),
  unavailable: "Files cannot be uploaded right now. Try again later.",
  gone: "An uploaded file could not be found. Upload it again.",
} as const;

export const footageNotFound = () => new Response("Not found", { status: 404, headers: { "cache-control": "private, no-store", "x-robots-tag": "noindex", "content-type": "text/plain; charset=utf-8" } });

/** The first `size` bytes of a stream, and a stream of everything (those bytes included) that errors once it passes `limit`. */
async function headAndRest(body: ReadableStream<Uint8Array>, size: number, limit: number) {
  const reader = body.getReader(), chunks: Uint8Array[] = [];
  let read = 0;
  while (read < size) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); read += value.byteLength;
  }
  const head = new Uint8Array(read);
  let at = 0;
  for (const chunk of chunks) { head.set(chunk, at); at += chunk.byteLength; }
  let total = read;
  const rest = new ReadableStream<Uint8Array>({
    start(controller) { if (head.byteLength) controller.enqueue(head); },
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) return controller.close();
      total += value.byteLength;
      if (total > limit) { await reader.cancel().catch(() => undefined); return controller.error(new VideoError("The file is larger than its stated length.", 413)); }
      controller.enqueue(value);
    },
    cancel() { return reader.cancel(); },
  });
  return { head, rest };
}

/**
 * One raw file in the request body (`content-type` is the file's type), checked before and while it is read: a declared type of the list, a length within that kind's limit (413 before reading),
 * then the first bytes must show that type. The body streams to R2, so a 100 MB clip is never held in memory on the Worker.
 */
export async function storeFootage(files: R2Bucket | undefined, contactId: string, request: Request): Promise<FootageUpload> {
  const type = footageType(request.headers.get("content-type") ?? "");
  if (!type) throw new VideoError(UPLOAD_MESSAGES.type, 415);
  const length = Number(request.headers.get("content-length") ?? NaN);
  if (!request.headers.get("content-length") || !Number.isInteger(length) || length < 0) throw new VideoError(UPLOAD_MESSAGES.length, 411);
  if (length > maxBytesOf(type.kind)) throw new VideoError(UPLOAD_MESSAGES.tooLarge(type.kind), 413);
  if (length === 0 || !request.body) throw new VideoError(UPLOAD_MESSAGES.empty, 400);
  const { head, rest } = await headAndRest(request.body, 16, length);
  if (!headMatches(type, head)) { await rest.cancel().catch(() => undefined); throw new VideoError(UPLOAD_MESSAGES.content, 415); }
  if (!files) { console.error(JSON.stringify({ event: "video_storage_unconfigured" })); throw new VideoError(UPLOAD_MESSAGES.unavailable, 503); }
  const id = `${crypto.randomUUID().replaceAll("-", "")}.${type.ext}`, key = footageKey(contactId, id), meta = { httpMetadata: { contentType: type.mime } };
  // On Workers a stream of a stated length goes straight to R2; elsewhere (the local tests) it is read first.
  const Fixed = (globalThis as { FixedLengthStream?: new (length: number) => TransformStream<Uint8Array, Uint8Array> }).FixedLengthStream;
  if (Fixed) {
    const fixed = new Fixed(length);
    const piped = rest.pipeTo(fixed.writable);
    await Promise.all([files.put(key, fixed.readable, meta), piped]);
  } else {
    const bytes = new Uint8Array(await new Response(rest).arrayBuffer());
    if (bytes.byteLength !== length) throw new VideoError("The file is not the length stated.", 400);
    await files.put(key, bytes, meta);
  }
  return { id, url: footageUrl(id), kind: type.kind };
}

/** A photo or clip row as the submission stores it: the R2 key of an uploaded file, else null. Every uploaded file must be the player's own and still in the bucket. */
export type StoredFootage = { photos: { url: string; fileKey: string | null }[]; clips: (VideoSubmission["clips"][number] & { fileKey: string | null })[] };
/** Issue #163: with `database`, a file of a deleted CV or withdrawn submission (`deleted_file_keys`) is refused as missing, even if its R2 object is still there. */
export async function resolveFootage(files: Pick<R2Bucket, "head"> | undefined, contactId: string, input: Pick<VideoSubmission, "photos" | "clips">, database?: D1Database): Promise<StoredFootage> {
  const keyOf = async (url: string) => {
    const id = footageIdOf(url);
    if (!id) return null;
    const key = footageKey(contactId, id);
    if (!files || !(await files.head(key).catch(() => null))) throw new VideoError(UPLOAD_MESSAGES.gone, 400);
    return key;
  };
  const stored = {
    photos: await Promise.all(input.photos.map(async url => ({ url, fileKey: await keyOf(url) }))),
    clips: await Promise.all(input.clips.map(async clip => ({ ...clip, fileKey: await keyOf(clip.url) }))),
  };
  const keys = [...stored.photos, ...stored.clips].flatMap(item => (item.fileKey ? [item.fileKey] : []));
  if (database && (await deletedKeys(database, keys)).size) throw new VideoError(UPLOAD_MESSAGES.gone, 400);
  return stored;
}

/** Who may open an uploaded file: the owning player (their own folder), an admin, or the video's assigned editor. Anything else, and anything not of the exact shape, answers 404. */
export type FootageViewer = { kind: "player"; contactId: string } | { kind: "admin" } | { kind: "editor"; id: string };
/** Issue #163: a file of a withdrawn submission (`deleted_file_keys`) answers 404 to everyone, even if its R2 delete failed. */
export async function footageKeyFor(database: D1Database, viewer: FootageViewer, id: string): Promise<string | undefined> {
  const key = await viewableKey(database, viewer, id);
  return key && !(await deletedKeys(database, [key])).size ? key : undefined;
}
async function viewableKey(database: D1Database, viewer: FootageViewer, id: string): Promise<string | undefined> {
  if (!isFootageId(id)) return undefined;
  if (viewer.kind === "player") {
    // Never a CapCut zip (plan 0094). A final video under `edits/` only through its `final` row of the player's own video, and only once it passed the admin's check.
    if (kindOfId(id) === "capcut") return undefined;
    const key = editKey(viewer.contactId, id);
    const final = await database.prepare("SELECT v.status FROM player_video_files f JOIN player_videos v ON v.id = f.video_id WHERE f.file_key = ? AND f.kind = 'final' AND v.ghl_contact_id = ? LIMIT 1")
      .bind(key, viewer.contactId).first<{ status: VideoStatus }>();
    if (final) return finalLinkVisible(final.status) ? key : undefined;
    return footageKey(viewer.contactId, id);
  }
  // The ID is 32 hex characters and an extension, so it holds no LIKE wildcard.
  // A held player's files stay closed to staff until Funds received (review round 5, item 2).
  const row = await database.prepare(`SELECT f.file_key, v.assigned_editor_id FROM player_video_files f JOIN player_videos v ON v.id = f.video_id WHERE f.file_key LIKE ? AND f.url = ? AND ${notHeldSql("v.ghl_contact_id")} LIMIT 1`)
    .bind(`videos/%/${id}`, FOOTAGE_FILE_PATH + id).first<{ file_key: string; assigned_editor_id: string | null }>();
  if (row) return viewer.kind === "editor" && row.assigned_editor_id !== viewer.id ? undefined : row.file_key;
  // Issue #230: a player's extra clips (sent for a club feedback card) open for admins only.
  if (viewer.kind !== "admin") return undefined;
  const extra = await database.prepare(`SELECT file_key FROM player_extra_clips WHERE file_key LIKE ? AND url = ? AND ${notHeldSql("contact_id")} LIMIT 1`)
    .bind(`videos/%/${id}`, FOOTAGE_FILE_PATH + id).first<{ file_key: string }>();
  return extra?.file_key;
}

/** The object, inline, with its stored type; a single `Range` is answered with 206 so a video can seek. */
export async function serveFootage(files: Pick<R2Bucket, "get"> | undefined, key: string | undefined, request: Request): Promise<Response> {
  if (!files || !key) return footageNotFound();
  const ranged = /^bytes=(\d+-\d*|-\d+)$/.test(request.headers.get("range") ?? "");
  let object: R2ObjectBody | R2Object | null;
  try { object = await files.get(key, ranged ? { range: request.headers } : undefined); } catch { console.error(JSON.stringify({ event: "video_file_read_failed" })); return footageNotFound(); }
  if (!object || !("body" in object)) return footageNotFound();
  const type = servedType(object.httpMetadata?.contentType ?? "");
  if (!type) { await object.body.cancel().catch(() => undefined); return footageNotFound(); }
  // A CapCut zip is always a download (plan 0094); photos and videos open inline.
  const disposition = type.mime === ZIP_TYPE.mime ? 'attachment; filename="capcut-project.zip"' : "inline";
  const headers: Record<string, string> = { ...HEADERS, "content-type": type.mime, "content-disposition": disposition, "accept-ranges": "bytes" };
  const range = object.range as { offset?: number; length?: number } | undefined;
  if (ranged && range && range.offset !== undefined) {
    const length = range.length ?? object.size - range.offset;
    return new Response(object.body, { status: 206, headers: { ...headers, "content-range": `bytes ${range.offset}-${range.offset + length - 1}/${object.size}`, "content-length": String(length) } });
  }
  return new Response(object.body, { headers: { ...headers, "content-length": String(object.size) } });
}

/**
 * The editor's final video and CapCut zip (plan 0094), sent in parts through R2 multipart under `videos/<contact id>/edits/`. Every step first checks the video: the assigned editor
 * or an admin, while it is being worked on. The file stays unlinked until the final form is sent. An upload that is cancelled or fails a check is aborted.
 */
export const EDIT_MESSAGES = {
  type: (kind: EditKind) => (kind === "final" ? "Choose an MP4, MOV or WebM video." : "Choose a ZIP file of the CapCut project, or paste its link."),
  content: (kind: EditKind) => (kind === "final" ? "This file's content does not match its type. Choose a valid video file." : "This file is not a valid ZIP file."),
  tooLarge: (kind: EditKind) => (kind === "final" ? "Choose a final video up to 2 GB." : "Choose a CapCut ZIP file up to 500 MB."),
  part: "The upload could not continue. Start it again.",
} as const;
const editKindOf = (id: string): EditKind => (kindOfId(id) === "capcut" ? "capcut" : "final");

/** The contact folder of a video this actor may upload to: 404 for a missing video or another editor's, 409 outside the editing steps. */
export async function editTarget(database: D1Database, videoId: string, actor: VideoActor): Promise<string> {
  const row = await database.prepare(`SELECT ghl_contact_id, status, assigned_editor_id FROM player_videos WHERE id = ? AND ${notHeldSql("player_videos.ghl_contact_id")}`).bind(videoId).first<{ ghl_contact_id: string; status: VideoStatus; assigned_editor_id: string | null }>();
  if (!row || (actor.kind !== "admin" && row.assigned_editor_id !== actor.id)) throw new VideoError("Video not found.", 404);
  if (!CAPCUT_STATUSES.includes(row.status)) throw new VideoError("This video is not at that step any more. Reload the board.", 409);
  return row.ghl_contact_id;
}

function bucket(files: R2Bucket | undefined): R2Bucket {
  if (!files) { console.error(JSON.stringify({ event: "video_storage_unconfigured" })); throw new VideoError(UPLOAD_MESSAGES.unavailable, 503); }
  return files;
}

/** Starts an upload: the type from the name's extension (415) and the declared size within the kind's limit (413), before anything is stored. */
export async function startEditUpload(files: R2Bucket | undefined, contactId: string, kind: EditKind, input: { size: number; name: string }): Promise<EditUploadStart> {
  const type = editType(kind, input.name);
  if (!type) throw new VideoError(EDIT_MESSAGES.type(kind), 415);
  if (input.size > maxEditBytes(kind)) throw new VideoError(EDIT_MESSAGES.tooLarge(kind), 413);
  const id = `${crypto.randomUUID().replaceAll("-", "")}.${type.ext}`;
  const upload = await bucket(files).createMultipartUpload(editKey(contactId, id), { httpMetadata: { contentType: type.mime } });
  return { id, uploadId: upload.uploadId, partSize: PART_BYTES };
}

function editFile(id: string) {
  if (!isFootageId(id) || kindOfId(id) === "photo") throw new VideoError("Not found.", 404);
  return editKindOf(id);
}

/** One part, at most 50 MB. Part 1's first bytes must show the kind (a video, or a zip); a bad part 1 aborts the whole upload. Answers the part's ETag. */
export async function uploadEditPart(files: R2Bucket | undefined, contactId: string, id: string, partNumber: number, uploadId: string, request: Request): Promise<R2UploadedPart> {
  const kind = editFile(id), store = bucket(files);
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > maxParts(kind) || !uploadId) throw new VideoError(EDIT_MESSAGES.part, 400);
  const length = Number(request.headers.get("content-length") ?? NaN);
  if (!request.headers.get("content-length") || !Number.isInteger(length) || length < 0) throw new VideoError(UPLOAD_MESSAGES.length, 411);
  if (length > PART_BYTES) throw new VideoError(EDIT_MESSAGES.tooLarge(kind), 413);
  if (length === 0 || !request.body) throw new VideoError(UPLOAD_MESSAGES.empty, 400);
  const upload = store.resumeMultipartUpload(editKey(contactId, id), uploadId);
  const { head, rest } = await headAndRest(request.body, partNumber === 1 ? 16 : 0, length);
  if (partNumber === 1) {
    const type = editType(kind, `x.${id.split(".").pop()}`);
    const fits = kind === "capcut" ? zipMatches(head) : !!type && headMatches({ ...type, kind: "clip" }, head);
    if (!fits) {
      await rest.cancel().catch(() => undefined);
      await upload.abort().catch(() => undefined);
      throw new VideoError(EDIT_MESSAGES.content(kind), 415);
    }
  }
  try {
    const Fixed = (globalThis as { FixedLengthStream?: new (length: number) => TransformStream<Uint8Array, Uint8Array> }).FixedLengthStream;
    if (Fixed) {
      const fixed = new Fixed(length), piped = rest.pipeTo(fixed.writable);
      const [part] = await Promise.all([upload.uploadPart(partNumber, fixed.readable), piped]);
      return part;
    }
    const bytes = new Uint8Array(await new Response(rest).arrayBuffer());
    if (bytes.byteLength !== length) throw new VideoError("The file is not the length stated.", 400);
    return await upload.uploadPart(partNumber, bytes);
  } catch (error) {
    if (error instanceof VideoError) throw error;
    console.error(JSON.stringify({ event: "video_part_failed" }));
    throw new VideoError(EDIT_MESSAGES.part, 400);
  }
}

/** Joins the parts, then checks the stored size against the declared one and the kind's limit; a mismatch deletes the object (413). */
export async function completeEditUpload(files: R2Bucket | undefined, contactId: string, id: string, input: { uploadId: string; size: number; parts: R2UploadedPart[] }): Promise<EditUpload> {
  const kind = editFile(id), store = bucket(files), key = editKey(contactId, id), upload = store.resumeMultipartUpload(key, input.uploadId);
  if (input.size > maxEditBytes(kind)) { await upload.abort().catch(() => undefined); throw new VideoError(EDIT_MESSAGES.tooLarge(kind), 413); }
  try { await upload.complete([...input.parts].sort((a, b) => a.partNumber - b.partNumber)); } catch {
    await upload.abort().catch(() => undefined);
    throw new VideoError(EDIT_MESSAGES.part, 400);
  }
  const stored = await store.head(key).catch(() => null);
  if (!stored || stored.size !== input.size || stored.size > maxEditBytes(kind)) {
    await store.delete(key).catch(() => undefined);
    throw new VideoError(EDIT_MESSAGES.tooLarge(kind), 413);
  }
  return { id, url: footageUrl(id), kind };
}

/** Cancel: aborts the multipart upload, so nothing is stored. An unknown or finished upload changes nothing. */
export async function abortEditUpload(files: R2Bucket | undefined, contactId: string, id: string, uploadId: string) {
  editFile(id);
  if (!uploadId) throw new VideoError(EDIT_MESSAGES.part, 400);
  await bucket(files).resumeMultipartUpload(editKey(contactId, id), uploadId).abort().catch(() => undefined);
}
