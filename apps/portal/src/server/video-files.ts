import { FOOTAGE_FILE_PATH, footageIdOf, footageKey, footageType, footageUrl, headMatches, isFootageId, maxBytesOf } from "@/lib/video-files";
import type { FootageUpload } from "@/lib/video-files";
import type { VideoSubmission } from "@/lib/video";
import { VideoError } from "./videos";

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
export async function resolveFootage(files: Pick<R2Bucket, "head"> | undefined, contactId: string, input: VideoSubmission): Promise<StoredFootage> {
  const keyOf = async (url: string) => {
    const id = footageIdOf(url);
    if (!id) return null;
    const key = footageKey(contactId, id);
    if (!files || !(await files.head(key).catch(() => null))) throw new VideoError(UPLOAD_MESSAGES.gone, 400);
    return key;
  };
  return {
    photos: await Promise.all(input.photos.map(async url => ({ url, fileKey: await keyOf(url) }))),
    clips: await Promise.all(input.clips.map(async clip => ({ ...clip, fileKey: await keyOf(clip.url) }))),
  };
}

/** Who may open an uploaded file: the owning player (their own folder), an admin, or the video's assigned editor. Anything else, and anything not of the exact shape, answers 404. */
export type FootageViewer = { kind: "player"; contactId: string } | { kind: "admin" } | { kind: "editor"; id: string };
export async function footageKeyFor(database: D1Database, viewer: FootageViewer, id: string): Promise<string | undefined> {
  if (!isFootageId(id)) return undefined;
  if (viewer.kind === "player") return footageKey(viewer.contactId, id);
  // The ID is 32 hex characters and an extension, so it holds no LIKE wildcard.
  const row = await database.prepare("SELECT f.file_key, v.assigned_editor_id FROM player_video_files f JOIN player_videos v ON v.id = f.video_id WHERE f.file_key LIKE ? AND f.url = ? LIMIT 1")
    .bind(`videos/%/${id}`, FOOTAGE_FILE_PATH + id).first<{ file_key: string; assigned_editor_id: string | null }>();
  if (!row || (viewer.kind === "editor" && row.assigned_editor_id !== viewer.id)) return undefined;
  return row.file_key;
}

/** The object, inline, with its stored type; a single `Range` is answered with 206 so a video can seek. */
export async function serveFootage(files: Pick<R2Bucket, "get"> | undefined, key: string | undefined, request: Request): Promise<Response> {
  if (!files || !key) return footageNotFound();
  const ranged = /^bytes=(\d+-\d*|-\d+)$/.test(request.headers.get("range") ?? "");
  let object: R2ObjectBody | R2Object | null;
  try { object = await files.get(key, ranged ? { range: request.headers } : undefined); } catch { console.error(JSON.stringify({ event: "video_file_read_failed" })); return footageNotFound(); }
  if (!object || !("body" in object)) return footageNotFound();
  const type = footageType(object.httpMetadata?.contentType ?? "");
  if (!type) { await object.body.cancel().catch(() => undefined); return footageNotFound(); }
  const headers: Record<string, string> = { ...HEADERS, "content-type": type.mime, "content-disposition": "inline", "accept-ranges": "bytes" };
  const range = object.range as { offset?: number; length?: number } | undefined;
  if (ranged && range && range.offset !== undefined) {
    const length = range.length ?? object.size - range.offset;
    return new Response(object.body, { status: 206, headers: { ...headers, "content-range": `bytes ${range.offset}-${range.offset + length - 1}/${object.size}`, "content-length": String(length) } });
  }
  return new Response(object.body, { headers: { ...headers, "content-length": String(object.size) } });
}
