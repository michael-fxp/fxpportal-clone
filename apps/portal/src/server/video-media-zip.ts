import { contentDisposition } from "./video-files";
import { DOWNLOAD_FAILED, FILES_CHANGED, startedCookie } from "@/lib/media-download";
import type { MediaCheck } from "@/lib/media-download";
import { footageIdOf } from "@/lib/video-files";
import type { VideoActor } from "@/lib/video";
import { deletedKeys } from "./deleted-keys";
import { notHeldSql } from "./held-players";
import { hasSessionCookie } from "./session-cookie";
import { VideoError } from "./videos";
import { zipLength, zipName, zipStream, zipText } from "./zip-stream";
import type { ZipEntry } from "./zip-stream";

/**
 * Issue #697: Download all. `GET /api/videos/<id>/media.zip` streams every photo and clip the player uploaded, from R2 into one ZIP with no compression (see zip-stream.ts), so a clip of
 * several GB costs no memory. Each file keeps its original name (a duplicate gets " (2)"); a file sent before names were kept is "Photo 1.jpg" or "Clip 2.mp4". Clips and photos that are
 * links cannot be downloaded, so `links.txt` lists each with its title and times.
 * The same rule as reading the files: the video's assigned editor, or an admin; another editor's video, a missing one and a held player's all answer 404.
 */
type MediaFiles = Pick<R2Bucket, "head" | "get">;
type MediaRow = { kind: "photo" | "clip"; url: string; title: string | null; timestamps: string | null; file_key: string | null; file_name: string | null };
export const MEDIA_ZIP_LINKS = "links.txt";
const TICKET = /^[a-z0-9-]{8,64}$/i;

const HEADERS = { "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow, noarchive", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" } as const;

/** The archive's name, `<Player name>_media.zip`, with anything a file name may not hold turned into a space. */
export const mediaZipName = (player: string) => `${zipName(player || "Player", new Set())}_media.zip`;

/** `links.txt`: one block per link, such as "Clip 3: Header goal" with its link and times. */
export function linksText(rows: readonly (MediaRow & { label: string })[]): string {
  const blocks = rows.map(row => [`${row.label}${row.title ? `: ${row.title}` : ""}`, `  ${row.url}`, ...(row.timestamps ? [`  Times: ${row.timestamps.replace(/\s*\n\s*/g, "; ")}`] : [])].join("\n"));
  return `Links the player sent. A link cannot be downloaded into this ZIP, so open each one here.\n\n${blocks.join("\n\n")}\n`;
}

/** What one Download all holds: the ZIP's entries in order, and the names of the stored files that are gone. */
type MediaPlan = { player: string; entries: ZipEntry[]; missing: string[] };

async function mediaPlan(database: D1Database, files: MediaFiles | undefined, videoId: string, actor: VideoActor): Promise<MediaPlan> {
  const video = await database.prepare(`SELECT player_name, assigned_editor_id FROM player_videos WHERE id = ? AND ${notHeldSql("player_videos.ghl_contact_id")}`).bind(videoId).first<{ player_name: string; assigned_editor_id: string | null }>();
  if (!video || (actor.kind !== "admin" && (actor.kind !== "editor" || video.assigned_editor_id !== actor.id))) throw new VideoError("Video not found.", 404);
  const { results } = await database.prepare("SELECT kind, url, title, timestamps, file_key, file_name FROM player_video_files WHERE video_id = ? AND kind IN ('photo','clip') ORDER BY created_at, rowid").bind(videoId).all<MediaRow>();
  const gone = await deletedKeys(database, results.flatMap(row => (row.file_key ? [row.file_key] : [])));
  const taken = new Set<string>([MEDIA_ZIP_LINKS]), entries: ZipEntry[] = [], missing: string[] = [], links: (MediaRow & { label: string })[] = [], count = { photo: 0, clip: 0 };
  for (const row of results) {
    const number = ++count[row.kind], label = `${row.kind === "photo" ? "Photo" : "Clip"} ${number}`, id = footageIdOf(row.url);
    if (!id) { links.push({ ...row, label }); continue; }
    if (!files) throw new VideoError(DOWNLOAD_FAILED, 503);
    // A withdrawn file (issue #163) or one gone from the bucket is named, not archived. A bucket that cannot be read is a failure, never a missing file.
    const head = row.file_key && !gone.has(row.file_key) ? await files.head(row.file_key) : null;
    if (!head || !row.file_key) { missing.push(row.file_name || label); continue; }
    const key = row.file_key, etag = head.etag, ext = `.${id.split(".").pop()}`;
    entries.push({
      name: zipName(row.file_name || head.customMetadata?.fileName || `${label}${ext}`, taken), size: head.size,
      // Only this entry's object, and only if it is the one measured: a file replaced in between breaks the download instead of writing a wrong archive.
      open: async () => {
        const object = await files.get(key, { onlyIf: { etagMatches: etag } });
        if (!object || !("body" in object)) throw new Error("A file changed while the ZIP was made.");
        return object.body;
      },
    });
  }
  if (links.length) entries.push(zipText(MEDIA_ZIP_LINKS, linksText(links)));
  return { player: video.player_name, entries, missing };
}

/** Issue #759: what the card asks before the download: the same access rule and the same files as the ZIP, answered as the names of the files that are gone. */
export async function mediaCheck(database: D1Database, files: MediaFiles | undefined, videoId: string, actor: VideoActor): Promise<MediaCheck> {
  return { missing: (await mediaPlan(database, files, videoId, actor)).missing };
}

export async function mediaZip(database: D1Database, files: MediaFiles | undefined, videoId: string, actor: VideoActor, asked: { ticket: string | null; missing: string | null } = { ticket: null, missing: null }): Promise<Response> {
  const { player, entries, missing } = await mediaPlan(database, files, videoId, actor), { ticket } = asked;
  if (asked.missing !== null && asked.missing !== String(missing.length)) throw new VideoError(FILES_CHANGED, 409);
  // The length is known before the first byte; worker.ts (src/server/stated-length.ts) sends it past OpenNext, so the browser shows the total size (issue #716).
  const headers = new Headers({ ...HEADERS, "content-type": "application/zip", "content-length": String(zipLength(entries)), "content-disposition": contentDisposition("attachment", mediaZipName(player)) });
  // A download raises no event in the page, so the answer leaves a short-lived cookie the page is waiting for.
  if (ticket && TICKET.test(ticket)) headers.set("set-cookie", `${startedCookie(ticket)}; Path=/; Max-Age=60; SameSite=Strict`);
  return new Response(zipStream(entries, { onBroken: () => console.warn(JSON.stringify({ event: "video_download_broken" })) }), { headers });
}

/** Anyone can send this header, so only the browser's own values reach the log. */
const fetchDest = (value: string | null) => (value === null ? "none" : ["empty", "iframe", "document"].includes(value) ? value : "other");

/**
 * The answer of a Download all request, with one log line when it is refused or fails (issue #759): the status, the reason and how the browser asked, with no ids, names or cookie values.
 * Chrome shows one text for 401, 403 and 404 ("Try to sign in to the site"), so only this line tells them apart. A failure on our side has the download's own words.
 */
export async function loggedDownload(request: Request, step: "check" | "file", answer: Promise<Response>): Promise<Response> {
  const response = await answer, { status } = response;
  if (response.ok) return response;
  const reason = status === 401 ? (hasSessionCookie(request.headers) ? "session_ended" : "no_session_cookie") : status === 403 ? "no_editor_access" : status === 404 ? "not_their_video" : status === 409 ? "files_changed" : "failed";
  console.warn(JSON.stringify({ event: "video_download_refused", step, status, reason, dest: fetchDest(request.headers.get("sec-fetch-dest")) }));
  return status >= 500 ? Response.json({ error: DOWNLOAD_FAILED }, { status, headers: { "cache-control": "no-store" } }) : response;
}
