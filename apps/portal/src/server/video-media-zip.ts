import { contentDisposition } from "./video-files";
import { footageIdOf } from "@/lib/video-files";
import type { VideoActor } from "@/lib/video";
import { deletedKeys } from "./deleted-keys";
import { notHeldSql } from "./held-players";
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

const HEADERS = { "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow, noarchive", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" } as const;

/** The archive's name, `<Player name>_media.zip`, with anything a file name may not hold turned into a space. */
export const mediaZipName = (player: string) => `${zipName(player || "Player", new Set())}_media.zip`;

/** `links.txt`: one block per link, such as "Clip 3: Header goal" with its link and times. */
export function linksText(rows: readonly (MediaRow & { label: string })[]): string {
  const blocks = rows.map(row => [`${row.label}${row.title ? `: ${row.title}` : ""}`, `  ${row.url}`, ...(row.timestamps ? [`  Times: ${row.timestamps.replace(/\s*\n\s*/g, "; ")}`] : [])].join("\n"));
  return `Links the player sent. A link cannot be downloaded into this ZIP, so open each one here.\n\n${blocks.join("\n\n")}\n`;
}

export async function mediaZip(database: D1Database, files: MediaFiles | undefined, videoId: string, actor: VideoActor): Promise<Response> {
  const video = await database.prepare(`SELECT player_name, assigned_editor_id FROM player_videos WHERE id = ? AND ${notHeldSql("player_videos.ghl_contact_id")}`).bind(videoId).first<{ player_name: string; assigned_editor_id: string | null }>();
  if (!video || (actor.kind !== "admin" && (actor.kind !== "editor" || video.assigned_editor_id !== actor.id))) throw new VideoError("Video not found.", 404);
  const { results } = await database.prepare("SELECT kind, url, title, timestamps, file_key, file_name FROM player_video_files WHERE video_id = ? AND kind IN ('photo','clip') ORDER BY created_at, rowid").bind(videoId).all<MediaRow>();
  const gone = await deletedKeys(database, results.flatMap(row => (row.file_key ? [row.file_key] : [])));
  const taken = new Set<string>([MEDIA_ZIP_LINKS]), entries: ZipEntry[] = [], links: (MediaRow & { label: string })[] = [], count = { photo: 0, clip: 0 };
  for (const row of results) {
    const number = ++count[row.kind], label = `${row.kind === "photo" ? "Photo" : "Clip"} ${number}`, id = footageIdOf(row.url);
    if (!id) { links.push({ ...row, label }); continue; }
    // A withdrawn file (issue #163) or one gone from the bucket is not in the archive.
    const head = row.file_key && files && !gone.has(row.file_key) ? await files.head(row.file_key).catch(() => null) : null;
    if (!head || !row.file_key) continue;
    const key = row.file_key, etag = head.etag, ext = `.${id.split(".").pop()}`;
    entries.push({
      name: zipName(row.file_name || head.customMetadata?.fileName || `${label}${ext}`, taken), size: head.size,
      // Only this entry's object, and only if it is the one measured: a file replaced in between breaks the download instead of writing a wrong archive.
      open: async () => {
        const object = await files!.get(key, { onlyIf: { etagMatches: etag } });
        if (!object || !("body" in object)) throw new Error("A file changed while the ZIP was made.");
        return object.body;
      },
    });
  }
  if (links.length) entries.push(zipText(MEDIA_ZIP_LINKS, linksText(links)));
  const length = zipLength(entries), stream = zipStream(entries);
  const headers = { ...HEADERS, "content-type": "application/zip", "content-disposition": contentDisposition("attachment", mediaZipName(video.player_name)) };
  // On Workers a stream of a stated length answers with that Content-Length (a progress bar for the browser); elsewhere (the local tests) it is a plain stream.
  const Fixed = (globalThis as { FixedLengthStream?: new (length: number) => TransformStream<Uint8Array, Uint8Array> }).FixedLengthStream;
  if (!Fixed) return new Response(stream, { headers });
  const fixed = new Fixed(length);
  stream.pipeTo(fixed.writable).catch(() => undefined);
  return new Response(fixed.readable, { headers });
}
