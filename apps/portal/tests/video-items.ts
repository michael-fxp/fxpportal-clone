/** Test helper (issue #699): the editor's five items before Final Check. A video needs all 5 to be sent, so a test that walks a video to Final Check attaches the ones it does not care about here. */
const EXT: Record<string, string> = { final: "mp4", capcut: "zip", ig_reel: "mp4", ig_thumbnail: "png", yt_cover: "jpg" };
export const EXTRA_ITEMS = ["ig_reel", "ig_thumbnail", "yt_cover"] as const;

/** Attaches the given items (by default the three that arrived with #699) as uploaded files of this video: one row each, a portal link and the stored name. An item already there is left alone. */
export async function attachItems(database: D1Database, videoId: string, items: readonly string[] = EXTRA_ITEMS, at = "2026-11-02T00:00:00.000Z") {
  for (const item of items) {
    if (await database.prepare("SELECT 1 AS one FROM player_video_files WHERE video_id = ? AND kind = ?").bind(videoId, item).first()) continue;
    const id = `${crypto.randomUUID().replaceAll("-", "")}.${EXT[item]}`;
    await database.prepare("INSERT INTO player_video_files(id,video_id,kind,url,created_at,file_key,file_name) VALUES (?,?,?,?,?,?,?)")
      .bind(`${videoId}-${item}-${id.slice(0, 6)}`, videoId, item, `/api/player/video/files/${id}`, at, `videos/test/edits/${id}`, `Player_${item}_Rev1.${EXT[item]}`).run();
  }
}
