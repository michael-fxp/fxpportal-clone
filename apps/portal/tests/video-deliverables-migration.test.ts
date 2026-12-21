import assert from "node:assert/strict";
import test from "node:test";
import { applyMigrationFile, openPortalDb } from "./portal-db";

/*
 * Issue #699 (migration 0126): `player_video_files.kind` also takes 'ig_reel', 'ig_thumbnail' and 'yt_cover', and the table gains `file_name`. SQLite cannot alter a CHECK, so the table is rebuilt:
 * every row must come through unchanged and in the same order, the index must come back under its old name, and the video's delete must still take its files with it.
 */
const BEFORE = "0123_cv_public_photo.sql", MIGRATION = "0126_video_deliverables.sql";
const COLUMNS = "id, video_id, kind, url, created_at, title, timestamps, duration_seconds, file_key";
type Row = { id: string; video_id: string; kind: string; url: string; created_at: string; title: string | null; timestamps: string | null; duration_seconds: number | null; file_key: string | null };

test("migration 0126: every row is kept unchanged and in order, new kinds and file_name work, bad kinds are still refused, the index is back and a video's delete still cascades", async () => {
  const { proxy, database } = await openPortalDb(BEFORE);
  try {
    await database.prepare("INSERT INTO player_videos(id,ghl_contact_id,player_name,status,assigned_editor_id,on_screen_label,clip_note,created_at,updated_at) VALUES ('v1','c1','Pia','editing',NULL,'','','2026-11-01T00:00:00.000Z','2026-11-01T00:00:00.000Z')").run();
    await database.prepare("INSERT INTO player_videos(id,ghl_contact_id,player_name,status,assigned_editor_id,on_screen_label,clip_note,created_at,updated_at) VALUES ('v2','c2','Olu','editing',NULL,'','','2026-11-01T00:00:00.000Z','2026-11-01T00:00:00.000Z')").run();
    const same = "2026-11-02T00:00:00.000Z";
    // The same created_at on purpose: the queries order by created_at then rowid, so the rebuild must keep the insert order.
    const before: Row[] = [
      { id: "f-z", video_id: "v1", kind: "photo", url: "https://example.com/p1.jpg", created_at: same, title: null, timestamps: null, duration_seconds: null, file_key: null },
      { id: "f-a", video_id: "v1", kind: "photo", url: "/api/player/video/files/" + "a".repeat(32) + ".png", created_at: same, title: null, timestamps: null, duration_seconds: null, file_key: "videos/c1/" + "a".repeat(32) + ".png" },
      { id: "f-m", video_id: "v1", kind: "clip", url: "https://youtu.be/x", created_at: same, title: "Header goal", timestamps: "0:00 - 0:45", duration_seconds: 75, file_key: null },
      { id: "f-final", video_id: "v1", kind: "final", url: "/api/player/video/files/" + "b".repeat(32) + ".mp4", created_at: "2026-11-03T00:00:00.000Z", title: null, timestamps: null, duration_seconds: null, file_key: "videos/c1/edits/" + "b".repeat(32) + ".mp4" },
      { id: "f-capcut", video_id: "v1", kind: "capcut", url: "https://www.capcut.com/s/x", created_at: "2026-11-03T00:00:00.000Z", title: null, timestamps: null, duration_seconds: null, file_key: null },
      { id: "f-other", video_id: "v2", kind: "photo", url: "https://example.com/o.jpg", created_at: same, title: null, timestamps: null, duration_seconds: null, file_key: null },
    ];
    for (const row of before) {
      await database.prepare(`INSERT INTO player_video_files(${COLUMNS}) VALUES (?,?,?,?,?,?,?,?,?)`).bind(row.id, row.video_id, row.kind, row.url, row.created_at, row.title, row.timestamps, row.duration_seconds, row.file_key).run();
    }
    await assert.rejects(database.prepare("INSERT INTO player_video_files(id,video_id,kind,url,created_at) VALUES ('x','v1','ig_reel','https://e.com/r','2026-11-04')").run(), /CHECK|constraint/i, "an IG Reel is refused before the migration");
    assert.ok(!(await database.prepare("PRAGMA table_info(player_video_files)").all<{ name: string }>()).results.some(column => column.name === "file_name"), "no file_name before");

    await applyMigrationFile(database, MIGRATION);

    const after = (await database.prepare(`SELECT ${COLUMNS} FROM player_video_files ORDER BY rowid`).all<Row>()).results;
    assert.deepEqual(after, before, "every row, column for column, in the order it was inserted");
    assert.deepEqual((await database.prepare("SELECT id FROM player_video_files WHERE video_id = 'v1' ORDER BY created_at, rowid").all<{ id: string }>()).results.map(row => row.id), ["f-z", "f-a", "f-m", "f-final", "f-capcut"], "created_at then rowid still gives the board's order");
    assert.deepEqual((await database.prepare("SELECT DISTINCT file_name FROM player_video_files").all<{ file_name: string | null }>()).results, [{ file_name: null }], "file_name is NULL for every row before this release");

    for (const kind of ["ig_reel", "ig_thumbnail", "yt_cover"]) {
      await database.prepare("INSERT INTO player_video_files(id,video_id,kind,url,created_at,file_key,file_name) VALUES (?,?,?,?,'2026-11-04T00:00:00.000Z',?,?)")
        .bind(`n-${kind}`, "v1", kind, `/api/player/video/files/${kind}`, `videos/c1/edits/${kind}`, `Pia_${kind}_Rev1.png`).run();
    }
    assert.deepEqual((await database.prepare("SELECT kind, file_name FROM player_video_files WHERE id LIKE 'n-%' ORDER BY rowid").all<{ kind: string; file_name: string }>()).results,
      [{ kind: "ig_reel", file_name: "Pia_ig_reel_Rev1.png" }, { kind: "ig_thumbnail", file_name: "Pia_ig_thumbnail_Rev1.png" }, { kind: "yt_cover", file_name: "Pia_yt_cover_Rev1.png" }], "the three new kinds take a stored name");
    await assert.rejects(database.prepare("INSERT INTO player_video_files(id,video_id,kind,url,created_at) VALUES ('bad','v1','poster','https://e.com/r','2026-11-04')").run(), /CHECK|constraint/i, "any other kind is still refused");
    await assert.rejects(database.prepare("INSERT INTO player_video_files(id,video_id,kind,url,created_at) VALUES ('orphan','no-such-video','photo','https://e.com/r','2026-11-04')").run(), /FOREIGN KEY|constraint/i, "the foreign key to player_videos is kept");

    const index = (await database.prepare("PRAGMA index_info(idx_player_video_files_video)").all<{ name: string }>()).results.map(column => column.name);
    assert.deepEqual(index, ["video_id", "kind"], "the index comes back under its old name on the same columns");

    await database.prepare("DELETE FROM player_videos WHERE id = 'v1'").run();
    assert.deepEqual((await database.prepare("SELECT id FROM player_video_files").all<{ id: string }>()).results.map(row => row.id), ["f-other"], "a video's delete takes its files with it, and only its own");
  } finally { await proxy.dispose(); }
});

test("the full migration chain ends with a nullable file_name and the five item kinds on player_video_files", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const column = (await database.prepare("PRAGMA table_info(player_video_files)").all<{ name: string; type: string; notnull: number }>()).results.find(item => item.name === "file_name");
    assert.deepEqual([column?.type, column?.notnull], ["TEXT", 0]);
    const sql = (await database.prepare("SELECT sql FROM sqlite_master WHERE name = 'player_video_files'").first<{ sql: string }>("sql"))!;
    for (const kind of ["photo", "clip", "final", "capcut", "ig_reel", "ig_thumbnail", "yt_cover"]) assert.ok(sql.includes(`'${kind}'`), kind);
  } finally { await proxy.dispose(); }
});
