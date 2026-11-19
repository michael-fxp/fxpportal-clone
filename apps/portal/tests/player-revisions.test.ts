import assert from "node:assert/strict";
import test from "node:test";
import { readPlayerVideo } from "../src/server/videos";
import { openPortalDb } from "./portal-db";

/*
 * Issue #138: `readPlayerVideo(...).revisions`, read straight from a local D1 with hand-written rows, so every edge is exact:
 * the order (equal `created_at` falls back to `rowid`), clips linked only by the `<event ID>:clip-` prefix on the same video, the state across several cycles,
 * same-status rows ignored, and only the player's own requests and notes.
 */
const PLAYER = "pia", VIDEO = "v1", CONTACT = "c-pia";
type Event = [id: string, actor: string, from: string | null, to: string, note: string | null, at: string];

async function withVideo(status: string, events: Event[], files: [id: string, video: string, kind: string, url: string, title: string | null][] = [], check: (database: D1Database) => Promise<void>) {
  const { proxy, database } = await openPortalDb();
  try {
    for (const [id, contact] of [[VIDEO, CONTACT], ["v2", "c-other"]]) {
      await database.prepare("INSERT INTO player_videos(id,ghl_contact_id,player_name,status,on_screen_label,clip_note,revision_count,created_at,updated_at) VALUES (?,?,?,?,'Header goal','Jersey 9',0,'2026-11-01T00:00:00.000Z','2026-11-01T00:00:00.000Z')")
        .bind(id, contact, `Player ${id}`, status).run();
    }
    for (const [id, actor, from, to, note, at] of events) await database.prepare("INSERT INTO player_video_events(id,video_id,actor_id,from_status,to_status,note,created_at) VALUES (?,?,?,?,?,?,?)").bind(id, VIDEO, actor, from, to, note, at).run();
    for (const [id, video, kind, url, title] of files) await database.prepare("INSERT INTO player_video_files(id,video_id,kind,url,title,created_at) VALUES (?,?,?,?,?,'2026-11-02T00:00:00.000Z')").bind(id, video, kind, url, title).run();
    await check(database);
  } finally { await proxy.dispose(); }
}
const revisionsOf = async (database: D1Database) => (await readPlayerVideo(database, CONTACT, PLAYER))!.revisions;
const at = (day: number, hour = 10) => `2026-11-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00.000Z`;

test("no request: an empty list", async () => {
  await withVideo("player_review", [["e0", "boss", "final_review", "player_review", null, at(3)]], [], async database => assert.deepEqual(await revisionsOf(database), []));
});

test("order: oldest first, numbered from 1; equal created_at keeps the insert order (rowid), and the dates are the stored timestamps", async () => {
  await withVideo("revision", [
    ["z-first", PLAYER, "player_review", "revision", "First", at(17, 23)],
    ["a-second", PLAYER, "player_review", "revision", "Second", at(17, 23)],
    ["m-third", PLAYER, "player_review", "revision", "Third", at(18)],
  ], [], async database => {
    const revisions = await revisionsOf(database);
    assert.deepEqual(revisions.map(revision => [revision.number, revision.note, revision.requestedAt]), [[1, "First", at(17, 23)], [2, "Second", at(17, 23)], [3, "Third", at(18)]]);
  });
});

test("clips: only this video's clips whose ID starts with exactly `<event ID>:clip-`, in their order, with the stored title; a missing clip is just not listed", async () => {
  await withVideo("revision", [
    ["ev1", PLAYER, "player_review", "revision", "One", at(3)],
    ["ev2", PLAYER, "player_review", "revision", "Two", at(5)],
  ], [
    ["ev2:clip-0", VIDEO, "clip", "https://example.com/a.mp4", "Late goal"],
    ["ev2:clip-1", VIDEO, "clip", "https://example.com/b.mp4", null],
    ["ev1x:clip-0", VIDEO, "clip", "https://example.com/near.mp4", "Prefix lookalike"],
    ["ev1:clips-0", VIDEO, "clip", "https://example.com/near2.mp4", "Not the separator"],
    ["ev1:clip-0", "v2", "clip", "https://example.com/other-video.mp4", "Another video"],
    ["ev1:clip-9", VIDEO, "photo", "https://example.com/photo.jpg", null],
    ["plain", VIDEO, "clip", "https://example.com/a.mp4", "Same URL, first submission"],
  ], async database => {
    const [one, two] = await revisionsOf(database);
    assert.deepEqual(one.clips, [], "request 1 added nothing");
    assert.deepEqual(two.clips, [{ title: "Late goal", url: "https://example.com/a.mp4" }, { title: "", url: "https://example.com/b.mp4" }]);
  });
});

test("state across several cycles: request 1 returned, request 2 with the editor; same-status rows (a CapCut save, an assignment) are ignored", async () => {
  await withVideo("revision", [
    ["r1", PLAYER, "player_review", "revision", "One", at(3)],
    ["s1", "carla", "revision", "editing", null, at(4)],
    ["s2", "carla", "editing", "final_review", null, at(5)],
    ["s3", "boss", "final_review", "player_review", null, at(6)],
    ["r2", PLAYER, "player_review", "revision", "Two", at(7)],
    ["same1", "carla", "revision", "revision", "CapCut link saved", at(8)],
    ["same2", "boss", "player_review", "player_review", "Assigned", at(9)],
  ], [], async database => {
    assert.deepEqual((await revisionsOf(database)).map(revision => revision.state), ["returned", "with_editor"]);
  });
});

test("the newest request is approved once the video is done; older ones stay returned", async () => {
  await withVideo("done", [
    ["r1", PLAYER, "player_review", "revision", "One", at(3)],
    ["b1", "boss", "final_review", "player_review", null, at(4)],
    ["r2", PLAYER, "player_review", "revision", "Two", at(5)],
    ["b2", "boss", "final_review", "player_review", null, at(6)],
    ["ok", PLAYER, "player_review", "done", null, at(7)],
  ], [], async database => {
    assert.deepEqual((await revisionsOf(database)).map(revision => revision.state), ["returned", "approved"]);
  });
});

test("only the player's own requests and notes: a staff row with the same move, staff notes and another video's rows are not listed", async () => {
  await withVideo("revision", [
    ["r1", PLAYER, "player_review", "revision", "Mine", at(3)],
    ["x1", "boss", "player_review", "revision", "STAFF NOTE", at(4)],
    ["x2", "boss", "final_review", "editing", "Return note", at(5)],
    ["x3", "other-player", "player_review", "revision", "Someone else", at(6)],
  ], [], async database => {
    const revisions = await revisionsOf(database);
    assert.deepEqual(revisions.map(revision => revision.note), ["Mine"]);
    const json = JSON.stringify(revisions);
    for (const hidden of ["STAFF NOTE", "Return note", "Someone else", "boss", "r1"]) assert.ok(!json.includes(hidden), hidden);
  });
});
