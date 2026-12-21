import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { InviteForm } from "../src/components/invite-form";
import { createAccountAuth } from "../src/server/account-auth";
import { hashPassword } from "../src/server/password";
import { ACTIVITY_LIMIT, CLEAR_SEED_SQL, assignEditor, VideoError, startEditing, submitFinal, saveCapcut, readPlayerVideo, listAdminVideos, listEditingVideos, listVideoActivity, seedVideoSql, videoSummary } from "../src/server/videos";
import { footageKeyFor } from "../src/server/video-files";
import { VIDEO_STATUSES } from "../src/lib/video";
import { GET as adminBoard } from "../src/app/api/videos/route";
import { GET as editingBoard } from "../src/app/api/videos/editing/route";
import { POST as review } from "../src/app/api/videos/[id]/review/route";
import { POST as assign } from "../src/app/api/videos/[id]/assign/route";
import { POST as check } from "../src/app/api/videos/[id]/check/route";
import { POST as start } from "../src/app/api/videos/[id]/start/route";
import { POST as final } from "../src/app/api/videos/[id]/final/route";
import { GET as activityRoute } from "../src/app/api/videos/[id]/activity/route";
import type { VideoActivity } from "../src/lib/video";
import { POST as inviteUser } from "../src/app/api/users/route";
import { applyMigrationFile, carryOverPasswords, openPortalDb } from "./portal-db";
import { attachItems } from "./video-items";

/*
 * The staff side of plan 0076 through the real route handlers, with real session cookies from a local D1. A guard on global fetch records anything that tries to leave the process,
 * so the full staff run below also proves that no GHL write and no Resend call happened.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", PASSWORD = "video-test-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");
const realFetch = globalThis.fetch, outbound: string[] = [];
test.before(() => { globalThis.fetch = (async (input: unknown) => { outbound.push(String(input)); throw new Error("Network is off in tests."); }) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

async function withBindings<T>(env: { DB: D1Database; PORTAL_FILES: R2Bucket }, run: () => Promise<T>) {
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  try { return await run(); } finally { global[CONTEXT] = previous; }
}
async function signedIn(database: D1Database, id: string, role: string, hubs: string[] = []) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,'active',1,?,0,0)")
    .bind(id, `Name ${id}`, `${id}@example.test`, role, await hashPassword(PASSWORD)).run();
  await carryOverPasswords(database);
  for (const hub of hubs) await database.prepare("INSERT INTO user_hub_access(user_id,hub) VALUES (?,?)").bind(id, hub).run();
  const login = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, {
    method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: `${id}@example.test`, password: PASSWORD }),
  }));
  assert.equal(login.status, 200, `${id} signs in`);
  return login.headers.get("set-cookie")!.split(";")[0];
}
function request(path: string, { method = "GET", body, cookie = "", origin = ORIGIN }: { method?: string; body?: unknown; cookie?: string; origin?: string } = {}) {
  const headers: Record<string, string> = { host: "portal.test", origin };
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`${ORIGIN}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const HANDLERS = { review, assign, check, start, final };
const post = (action: keyof typeof HANDLERS, id: string, cookie: string, body: unknown = {}, origin = ORIGIN) => HANDLERS[action](request(`/api/videos/${id}/${action}`, { method: "POST", cookie, body, origin }), params(id));
async function seedVideo(database: D1Database, id: string, status: string, editorId: string | null = null) {
  await database.prepare("INSERT INTO player_videos(id,ghl_contact_id,player_name,status,assigned_editor_id,on_screen_label,clip_note,created_at,updated_at) VALUES (?,?,?,?,?,'Header goal','Jersey 9','2026-11-01T00:00:00.000Z','2026-11-01T00:00:00.000Z')")
    .bind(id, `contact-${id}`, `Player ${id}`, status, editorId).run();
  await database.prepare("INSERT INTO player_video_files(id,video_id,kind,url,created_at) VALUES (?,?,'photo','https://example.com/p.jpg','2026-11-01T00:00:00.000Z')").bind(`file-${id}`, id).run();
}
const statusOf = async (database: D1Database, id: string) => (await database.prepare("SELECT status FROM player_videos WHERE id=?").bind(id).first<{ status: string }>())?.status;
const eventCount = async (database: D1Database, id: string) => (await database.prepare("SELECT count(*) n FROM player_video_events WHERE video_id=?").bind(id).first<{ n: number }>())?.n;

test("a full staff run: review to missing files, assign, start, final, return, final, pass. Every move is one event, and no GHL write or Resend call happens (acceptance 1, 2, 9, 10, 13)", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const admin = await signedIn(database, "boss", "admin"), carla = await signedIn(database, "carla", "staff", ["highlight_editors"]);
      await seedVideo(database, "m", "admin_review");
      const emptyNote = await post("review", "m", admin, { decision: "missing", note: "  " });
      assert.equal(emptyNote.status, 400, "marking files missing needs a note");
      assert.match((await emptyNote.json() as { error: string }).error, /what is missing/);
      assert.equal(await statusOf(database, "m"), "admin_review");
      assert.equal((await post("review", "m", admin, { decision: "missing", note: "Second photo is blurred" })).status, 200);
      const stored = await database.prepare("SELECT status, missing_files_note FROM player_videos WHERE id='m'").first();
      assert.deepEqual(stored, { status: "files_missing", missing_files_note: "Second photo is blurred" });

      await seedVideo(database, "v", "admin_review");
      assert.equal((await post("assign", "v", admin, {})).status, 200);
      const board = await (await adminBoard(request("/api/videos", { cookie: admin }))).json() as { videos: { id: string; status: string; editorName: string | null; assignedAt: string | null }[]; editors: { id: string }[] };
      const assigned = board.videos.find(row => row.id === "v")!;
      assert.deepEqual([assigned.status, assigned.editorName, !!assigned.assignedAt], ["ready_for_editing", "Name carla", true]);

      assert.equal((await post("start", "v", carla)).status, 200);
      assert.equal(await statusOf(database, "v"), "editing");
      const incomplete = await post("final", "v", carla, { finalUrl: "https://example.com/first.mp4", capcutUrl: "https://example.com/capcut" });
      assert.equal(incomplete.status, 409, "the IG Reel, IG Thumbnail and YouTube Cover are not there yet");
      assert.equal((await incomplete.json() as { error: string }).error, "Add the IG Reel, IG Thumbnail and YouTube Cover before sending for final check.");
      assert.equal(await statusOf(database, "v"), "editing");
      assert.equal((await database.prepare("SELECT count(*) n FROM player_video_files WHERE video_id='v' AND kind IN ('final','capcut')").first<{ n: number }>())?.n, 0, "a refused send saves nothing");
      await attachItems(database, "v");
      const bad = await post("final", "v", carla, { finalUrl: "not a link" });
      assert.equal(bad.status, 400, "text that is not a link is refused");
      assert.match((await bad.json() as { error: string }).error, /http:\/\/ or https:\/\//);
      assert.equal(await statusOf(database, "v"), "editing");
      assert.equal((await post("final", "v", carla, { finalUrl: "https://example.com/first.mp4", capcutUrl: "https://example.com/capcut" })).status, 200);
      assert.equal(await statusOf(database, "v"), "final_review");

      assert.equal((await post("check", "v", admin, { decision: "return", note: "" })).status, 400, "a return needs a note");
      assert.equal((await post("check", "v", admin, { decision: "return", note: "Trim the intro" })).status, 200);
      assert.equal(await statusOf(database, "v"), "editing");
      const returned = await listEditingVideos(database, { kind: "editor", id: "carla" });
      assert.equal(returned[0].latestNote, "Trim the intro", "the editor sees the note");

      assert.equal((await post("final", "v", carla, { finalUrl: "https://example.com/second.mp4" })).status, 200);
      assert.equal((await post("check", "v", carla, { decision: "pass" })).status, 403, "editors cannot pass their own check");
      assert.equal(await statusOf(database, "v"), "final_review");
      assert.equal((await post("check", "v", admin, { decision: "pass" })).status, 200);
      const reached = await database.prepare("SELECT status, review_sent_at IS NOT NULL AS sent, last_reminder_at FROM player_videos WHERE id='v'").first();
      assert.deepEqual(reached, { status: "player_review", sent: 1, last_reminder_at: null });
      assert.deepEqual(await videoSummary(database, "contact-v"), { status: "player_review", finalUrl: "https://example.com/second.mp4" }, "the newest final link counts");
      assert.equal(await eventCount(database, "v"), 6, "assign, start, final, return, final, pass");
      assert.deepEqual(outbound, [], "nothing left the process: no GHL write, no Resend call");
    });
  } finally { await proxy.dispose(); }
});

test("access: an editor sees only their own videos and is refused the admin routes and another editor's video; no email, phone or payment data (acceptance 4, 8)", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]), dan = await signedIn(database, "dan", "staff", ["highlight_editors"]);
      await seedVideo(database, "mine", "ready_for_editing", "carla");
      await seedVideo(database, "theirs", "ready_for_editing", "dan");
      await database.prepare("INSERT INTO player_video_files(id,video_id,kind,url,created_at) VALUES ('secret','theirs','clip','https://example.com/secret-clip.mp4','2026-11-01T00:00:00.000Z')").run();
      assert.equal((await adminBoard(request("/api/videos", { cookie: carla }))).status, 403);
      const response = await editingBoard(request("/api/videos/editing", { cookie: carla }));
      assert.equal(response.status, 200);
      const text = await response.text(), body = JSON.parse(text) as { videos: { id: string; photos: string[] }[] };
      assert.deepEqual(body.videos.map(row => row.id), ["mine"]);
      assert.deepEqual(body.videos[0].photos, ["https://example.com/p.jpg"]);
      assert.ok(!text.includes("secret-clip"), "another editor's links are not sent");
      assert.ok(!text.includes("contact-") && !/"contactId"|"email"|"phone"|"payment|"missingFilesNote"/.test(text), "no contact, email, phone or payment data");
      assert.ok(!text.includes("@"), "no address anywhere in the answer");

      for (const [action, body] of [["start", {}], ["final", { finalUrl: "https://example.com/f.mp4" }], ["final", { capcutUrl: "https://example.com/c" }]] as const) assert.equal((await post(action, "theirs", carla, body)).status, 404, `${action} on another editor's video`);
      assert.equal(await statusOf(database, "theirs"), "ready_for_editing");
      assert.equal((await post("start", "theirs", dan)).status, 200, "and it is open to its own editor");
      for (const action of ["review", "assign", "check"] as const) assert.equal((await post(action, "mine", carla, { decision: "pass" })).status, 403, action);
      assert.equal((await post("start", "nope", carla)).status, 404);
    });
  } finally { await proxy.dispose(); }
});

test("access: staff with no hub, a closer, a player and a signed-out caller are refused every route; a hub with no assignment shows an empty board; a pending password change is refused (acceptance 5, 7)", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const noHub = await signedIn(database, "nohub", "staff", ["creatives"]), closer = await signedIn(database, "closer", "closer"), player = await signedIn(database, "player", "player");
      const idle = await signedIn(database, "idle", "staff", ["highlight_editors"]), admin = await signedIn(database, "boss", "admin");
      await seedVideo(database, "v", "ready_for_editing", "someone");
      const allRoutes = (cookie: string): [string, () => Promise<Response>][] => [
        ["GET /api/videos", () => adminBoard(request("/api/videos", { cookie }))], ["GET /api/videos/editing", () => editingBoard(request("/api/videos/editing", { cookie }))],
        ["review", () => post("review", "v", cookie, { decision: "missing", note: "x" })], ["assign", () => post("assign", "v", cookie, { editorId: "idle" })], ["check", () => post("check", "v", cookie, { decision: "pass" })],
        ["start", () => post("start", "v", cookie)], ["final", () => post("final", "v", cookie, { finalUrl: "https://example.com/f" })],
      ];
      for (const cookie of [noHub, closer, player]) for (const [name, call] of allRoutes(cookie)) assert.equal((await call()).status, 403, name);
      for (const [name, call] of allRoutes("")) assert.equal((await call()).status, 401, `signed out: ${name}`);
      assert.equal(await statusOf(database, "v"), "ready_for_editing", "nothing moved");

      const empty = await editingBoard(request("/api/videos/editing", { cookie: idle }));
      assert.deepEqual([empty.status, await empty.json()], [200, { videos: [] }], "a hub alone shows an empty board");
      assert.equal((await post("start", "v", idle)).status, 404, "and opens nothing");

      await database.prepare("UPDATE account SET must_change_password=1 WHERE id='idle'").run();
      assert.equal((await editingBoard(request("/api/videos/editing", { cookie: idle }))).status, 401, "a pending password change has no session for the route");
      assert.equal((await post("start", "v", admin, {}, "https://evil.test")).status, 403, "a cross-site write is refused, even for an admin");
      assert.equal(await statusOf(database, "v"), "ready_for_editing");
      const seen = await editingBoard(request("/api/videos/editing", { cookie: admin }));
      assert.equal((await seen.json() as { videos: unknown[] }).videos.length, 1, "an admin sees every assigned video");
    });
  } finally { await proxy.dispose(); }
});

test("the assign list and the assign route take only active staff with the hub (acceptance 3)", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const admin = await signedIn(database, "boss", "admin");
      await signedIn(database, "carla", "staff", ["highlight_editors"]); await signedIn(database, "nohub", "staff", ["creatives"]); await signedIn(database, "closer", "closer"); await signedIn(database, "gone", "staff", ["highlight_editors"]);
      await database.prepare("UPDATE account SET status='disabled' WHERE id='gone'").run();
      const body = await (await adminBoard(request("/api/videos", { cookie: admin }))).json() as { editors: { id: string; name: string }[] };
      assert.deepEqual(body.editors, [{ id: "carla", name: "Name carla" }], "only the active editor, id and name only");
      await seedVideo(database, "v", "admin_review");
      for (const editorId of ["nohub", "closer", "gone", "boss", "nobody"]) {
        assert.equal((await post("assign", "v", admin, { editorId })).status, 400, editorId);
        assert.equal(await statusOf(database, "v"), "admin_review");
      }
      assert.equal(await eventCount(database, "v"), 0, "a refused assignment leaves no event");
    });
  } finally { await proxy.dispose(); }
});

test("a wrong move and a double click answer an error and change nothing (acceptance 11)", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const admin = await signedIn(database, "boss", "admin"), carla = await signedIn(database, "carla", "staff", ["highlight_editors"]);
      await seedVideo(database, "v", "admin_review");
      assert.equal((await post("check", "v", admin, { decision: "pass" })).status, 409, "passing a video still in Review");
      assert.equal((await post("start", "v", admin)).status, 409);
      assert.equal((await post("final", "v", admin, { finalUrl: "https://example.com/f" })).status, 409);
      assert.equal((await post("final", "v", admin, { capcutUrl: "https://example.com/c" })).status, 409, "no CapCut link before editing starts");
      assert.equal(await statusOf(database, "v"), "admin_review");
      assert.equal(await eventCount(database, "v"), 0);
      assert.equal((await database.prepare("SELECT count(*) n FROM player_video_files WHERE video_id='v' AND kind<>'photo'").first<{ n: number }>())?.n, 0);

      await database.prepare("UPDATE player_videos SET status='editing', assigned_editor_id='carla' WHERE id='v'").run();
      await attachItems(database, "v");
      const [first, second] = await Promise.all([post("final", "v", carla, { finalUrl: "https://example.com/a", capcutUrl: "https://example.com/c" }), post("final", "v", carla, { finalUrl: "https://example.com/b", capcutUrl: "https://example.com/c" })]);
      assert.deepEqual([first.status, second.status].sort(), [200, 409], "a double click: one wins, the other is a 409");
      assert.equal(await eventCount(database, "v"), 1, "one event");
      assert.equal((await database.prepare("SELECT count(*) n FROM player_video_files WHERE video_id='v' AND kind='final'").first<{ n: number }>())?.n, 1, "one final link");
    });
  } finally { await proxy.dispose(); }
});

test("a CapCut link alone is saved with no move while the video is in work, and the note of the last real move stays on the card", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]);
      await seedVideo(database, "v", "player_review", "carla");
      assert.equal((await post("final", "v", carla, { capcutUrl: "https://example.com/c" })).status, 200);
      assert.equal(await statusOf(database, "v"), "player_review");
      const [card] = await listEditingVideos(database, { kind: "editor", id: "carla" });
      assert.equal(card.capcutUrl, "https://example.com/c");
      assert.equal(card.latestNote, null, "saving a link is not a note to the editor");
      await database.prepare("UPDATE player_videos SET status='done' WHERE id='v'").run();
      assert.equal((await post("final", "v", carla, { capcutUrl: "https://example.com/d" })).status, 409, "not after approval");
    });
  } finally { await proxy.dispose(); }
});

/* Plan 0089: the activity history of a card's modal. The editor's view is filtered on the server (decision 5, by the owner). */
const activity = (id: string, cookie: string) => activityRoute(request(`/api/videos/${id}/activity`, { cookie }), params(id));
const event = (database: D1Database, id: string, video: string, actor: string, from: string | null, to: string, at: string, note: string | null = null) =>
  database.prepare("INSERT INTO player_video_events(id,video_id,actor_id,from_status,to_status,note,created_at) VALUES (?,?,?,?,?,?,?)").bind(id, video, actor, from, to, note, at).run();
/** A video that went: submitted, review, files missing (note), corrected, review, assigned to carla, started, final, returned (note), final + CapCut save, passed, player asked for changes (note). */
async function history(database: D1Database, video = "v") {
  await seedVideo(database, video, "revision", "carla");
  await database.prepare("UPDATE player_videos SET assigned_at='2026-11-02T00:00:00.000Z', revision_count=1, missing_files_note=NULL WHERE id=?").bind(video).run();
  const rows: [string, string | null, string, string, string | null][] = [
    ["pia", null, "uploaded", "2026-11-01T00:00:00.000Z", null], ["pia", "uploaded", "admin_review", "2026-11-01T00:00:00.000Z", null],
    ["boss", "admin_review", "files_missing", "2026-11-01T01:00:00.000Z", "SECRET second photo is blurred"],
    ["pia", "files_missing", "uploaded", "2026-11-01T02:00:00.000Z", null], ["pia", "uploaded", "admin_review", "2026-11-01T02:00:00.000Z", null],
    ["boss", "admin_review", "ready_for_editing", "2026-11-02T00:00:00.000Z", null],
    ["carla", "ready_for_editing", "editing", "2026-11-02T01:00:00.000Z", null], ["carla", "editing", "final_review", "2026-11-02T02:00:00.000Z", null],
    ["boss", "final_review", "editing", "2026-11-02T03:00:00.000Z", "Trim the intro"],
    ["carla", "editing", "final_review", "2026-11-02T04:00:00.000Z", null], ["carla", "final_review", "final_review", "2026-11-02T04:30:00.000Z", "CapCut link saved"],
    ["second", "final_review", "player_review", "2026-11-02T05:00:00.000Z", null],
    ["pia", "player_review", "revision", "2026-11-02T06:00:00.000Z", "Make the header goal longer"],
  ];
  for (const [index, [actor, from, to, at, note]] of rows.entries()) await event(database, `${video}-event-${index}`, video, actor, from, to, at, note);
}

test("activity route: an admin gets the whole log, newest first, with names; a player account reads Player, a missing account System; notes sit on their rows (plan 0089, acceptance 11)", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const admin = await signedIn(database, "boss", "admin");
      await signedIn(database, "second", "admin"); await signedIn(database, "carla", "staff", ["highlight_editors"]); await signedIn(database, "pia", "player");
      await history(database);
      await event(database, "seeded", "v", "seed", null, "uploaded", "2026-10-31T00:00:00.000Z");
      const response = await activity("v", admin);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      const { activity: rows } = await response.json() as { activity: VideoActivity[] };
      assert.deepEqual(rows.map(row => `${row.actor}: ${row.text}`), [
        "Player: Player asked for changes", "Name second: Passed to player", "Name carla: CapCut link saved", "Name carla: Final video sent for check", "Name boss: Returned to editor",
        "Name carla: Final video sent for check", "Name carla: Editing started", "Name boss: Editor assigned", "Player: Moved to In review", "Player: Links corrected",
        "Name boss: Marked files missing", "Player: Moved to In review", "Player: Links submitted", "System: Links submitted",
      ]);
      assert.deepEqual(rows.filter(row => row.note).map(row => row.note), ["Make the header goal longer", "Trim the intro", "SECRET second photo is blurred"], "a CapCut save has no note of its own");
      assert.deepEqual(Object.keys(rows[0]).sort(), ["actor", "at", "id", "note", "text"]);
      assert.equal(rows[0].at, "2026-11-02T06:00:00.000Z");
      assert.equal((await activity("nope", admin)).status, 404);
      assert.deepEqual(outbound, [], "reading the history calls nothing outside: no GHL request");
    });
  } finally { await proxy.dispose(); }
});

test("activity route: an editor gets only the rows from their assignment on, no missing-files note, and other people only as Admin or Player (decision 5, acceptance 12 and 13)", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      await signedIn(database, "boss", "admin"); await signedIn(database, "second", "admin"); await signedIn(database, "pia", "player");
      const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]);
      await history(database);
      const response = await activity("v", carla);
      assert.equal(response.status, 200);
      const text = await response.text(), rows = (JSON.parse(text) as { activity: VideoActivity[] }).activity;
      assert.deepEqual(rows.map(row => `${row.actor}: ${row.text}`), [
        "Player: Player asked for changes", "Admin: Passed to player", "Name carla: CapCut link saved", "Name carla: Final video sent for check", "Admin: Returned to editor",
        "Name carla: Final video sent for check", "Name carla: Editing started", "Admin: Editor assigned",
      ]);
      assert.equal(rows.at(-1)?.text, "Editor assigned", "the history starts at the assignment");
      assert.deepEqual(rows.filter(row => row.note).map(row => row.note), ["Make the header goal longer", "Trim the intro"], "the notes meant for the editor");
      for (const hidden of ["SECRET", "blurred", "Marked files missing", "Links submitted", "Links corrected", "In review", "Name boss", "Name second", "Name pia", "System"]) assert.ok(!text.includes(hidden), `not sent to an editor: ${hidden}`);
      for (const id of ["boss", "second", "pia", "contact-v"]) assert.ok(!text.includes(`"${id}"`), `no ID of ${id}`);
      assert.ok(!/"contactId"|"actorId"|"actor_id"|"cvUrl"|"missingFilesNote"|"email"|"phone"/.test(text) && !text.includes("@") && !text.includes("contact-"), "no contact, CV, account or missing-files field");
      assert.deepEqual([...new Set(rows.map(row => row.actor))].sort(), ["Admin", "Name carla", "Player"]);

      // A files_missing move after the assignment cannot happen in the workflow, but if such a row exists its note still stays with the admins.
      await event(database, "late-missing", "v", "boss", "revision", "files_missing", "2026-11-03T00:00:00.000Z", "SECRET late note");
      const late = await (await activity("v", carla)).text();
      assert.ok(late.includes("Marked files missing") && !late.includes("SECRET"), "the row shows, its note does not");
    });
  } finally { await proxy.dispose(); }
});

test("activity route: signed out 401; a closer, a player and staff without the hub 403; another editor's video and a missing one 404 in the same words; an unassigned video shows an editor nothing (acceptance 13)", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const closer = await signedIn(database, "closer", "closer"), player = await signedIn(database, "pia", "player"), noHub = await signedIn(database, "nohub", "staff", ["creatives"]);
      const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]), dan = await signedIn(database, "dan", "staff", ["highlight_editors"]);
      await signedIn(database, "boss", "admin");
      await history(database);
      await seedVideo(database, "open", "admin_review");
      await event(database, "open-1", "open", "pia", null, "uploaded", "2026-11-01T00:00:00.000Z");
      assert.equal((await activity("v", "")).status, 401);
      for (const [name, cookie] of [["closer", closer], ["player", player], ["staff without the hub", noHub]] as const) assert.equal((await activity("v", cookie)).status, 403, name);
      const others = await activity("v", dan), missing = await activity("nope", dan), unassigned = await activity("open", dan);
      assert.deepEqual([others.status, missing.status, unassigned.status], [404, 404, 404]);
      const [otherBody, missingBody] = [await others.text(), await missing.text()];
      assert.equal(otherBody, missingBody, "another editor's video cannot be told from a missing one");
      assert.deepEqual(JSON.parse(otherBody), { error: "Video not found." });
      assert.equal((await activity("v", carla)).status, 200, "and it is open to its own editor");

      // A video given to an editor with no assignment event in the log (old or seeded data): rows from `assigned_at` on; with no `assigned_at` either, nothing.
      await seedVideo(database, "bare", "editing", "dan");
      await event(database, "bare-1", "bare", "pia", null, "uploaded", "2026-11-01T00:00:00.000Z");
      await event(database, "bare-2", "bare", "dan", "ready_for_editing", "editing", "2026-11-05T00:00:00.000Z");
      assert.deepEqual(await listVideoActivity(database, "bare", { kind: "editor", id: "dan" }), [], "no assignment event and no assigned_at: nothing, rather than everything");
      await database.prepare("UPDATE player_videos SET assigned_at='2026-11-04T00:00:00.000Z' WHERE id='bare'").run();
      assert.deepEqual((await listVideoActivity(database, "bare", { kind: "editor", id: "dan" })).map(row => row.text), ["Editing started"]);
      assert.equal((await listVideoActivity(database, "bare", { kind: "admin", id: "boss" })).length, 2);
      await assert.rejects(listVideoActivity(database, "bare", { kind: "player", id: "pia" }), /Video not found/, "the query itself refuses anyone who is not an admin or the assigned editor");
    });
  } finally { await proxy.dispose(); }
});

test("activity route: the newest 100 rows at most, in time order with the insert order as the tie-break; the editor's cap counts only the rows they may see", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      await signedIn(database, "boss", "admin"); await signedIn(database, "carla", "staff", ["highlight_editors"]);
      await seedVideo(database, "v", "editing", "carla");
      await event(database, "first", "v", "boss", "admin_review", "ready_for_editing", "2026-11-02T00:00:00.000Z");
      await event(database, "same-moment", "v", "carla", "ready_for_editing", "editing", "2026-11-02T00:00:00.000Z");
      for (let index = 0; index < ACTIVITY_LIMIT + 5; index++) await event(database, `save-${index}`, "v", "carla", "editing", "editing", `2026-11-03T00:${String(Math.floor(index / 60)).padStart(2, "0")}:${String(index % 60).padStart(2, "0")}.000Z`, "CapCut link saved");
      const rows = await listVideoActivity(database, "v", { kind: "admin", id: "boss" });
      assert.equal(rows.length, ACTIVITY_LIMIT);
      assert.equal(rows[0].id, `save-${ACTIVITY_LIMIT + 4}`, "newest first");
      assert.ok(rows.every((row, index) => index === 0 || rows[index - 1].at >= row.at));
      assert.equal((await listVideoActivity(database, "v", { kind: "editor", id: "carla" })).length, ACTIVITY_LIMIT);
      await database.prepare("DELETE FROM player_video_events WHERE id LIKE 'save-%'").run();
      assert.deepEqual((await listVideoActivity(database, "v", { kind: "editor", id: "carla" })).map(row => row.id), ["same-moment", "first"], "two events of one moment keep their insert order, and the assignment itself is included");
    });
  } finally { await proxy.dispose(); }
});

test("the page rules run before anything loads, with the same helpers as the routes (acceptance 5, 7)", () => {
  for (const [file, rule] of [["src/app/(app)/video/page.tsx", 'const user = await appPage();\n  if (!canManageVideos(user)) redirect("/forbidden");'], ["src/app/(app)/video/editing/page.tsx", 'const user = await appPage();\n  if (!canUseEditingBoard(user)) redirect("/forbidden");']] as const) {
    assert.ok(readFileSync(resolve(file), "utf8").includes(rule), file);
  }
});

test("migration 0020 removes Highlight Editors from current staff and leaves other hubs; one open video per player; a new status cannot be written (acceptance 6)", async () => {
  const { proxy, database } = await openPortalDb("0019_awaiting_payment_and_payment_links.sql");
  try {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('s','S','s@example.test','staff','active',1,0)").run();
    for (const hub of ["creatives", "highlight_editors"]) await database.prepare("INSERT INTO user_hub_access(user_id,hub) VALUES ('s',?)").bind(hub).run();
    await applyMigrationFile(database, "0020_player_videos.sql");
    assert.deepEqual((await database.prepare("SELECT hub FROM user_hub_access WHERE user_id='s'").all<{ hub: string }>()).results.map(row => row.hub), ["creatives"]);
    const insert = (id: string, status: string) => database.prepare("INSERT INTO player_videos(id,ghl_contact_id,player_name,status,created_at,updated_at) VALUES (?,'c','N',?,'t','t')").bind(id, status).run();
    await insert("a", "done"); await insert("b", "uploaded");
    await assert.rejects(insert("c", "admin_review"), /UNIQUE/, "a second open video is refused");
    await assert.rejects(insert("d", "delivery_ready"), /CHECK/, "only the plan's statuses");
    await assert.rejects(database.prepare("INSERT INTO player_video_files(id,video_id,kind,url,created_at) VALUES ('f','b','photo',NULL,'t')").run(), /NOT NULL/, "a file needs a url");
    const columns = (await database.prepare("PRAGMA table_info(player_videos)").all<{ name: string }>()).results.map(row => row.name);
    assert.ok(columns.includes("last_reminder_at"));
  } finally { await proxy.dispose(); }
});

test("a newly invited staff member has Highlight Editors unticked, whether the list is sent or not (acceptance 6)", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const admin = await signedIn(database, "boss", "admin");
      const invited = await inviteUser(request("/api/users", { method: "POST", cookie: admin, body: { email: "new@example.test", name: "New", role: "staff" } }));
      assert.equal(invited.status, 201);
      const { id } = await invited.json() as { id: string };
      assert.deepEqual((await database.prepare("SELECT hub FROM user_hub_access WHERE user_id=? ORDER BY hub").bind(id).all<{ hub: string }>()).results.map(row => row.hub), ["administration", "creatives", "recruitment"]);
    });
  } finally { await proxy.dispose(); }
  assert.equal(typeof InviteForm, "function");
  assert.ok(readFileSync("src/components/invite-form.tsx", "utf8").includes("useState<HubKey[]>([...DEFAULT_STAFF_HUB_KEYS])"), "the form starts without it");
});

test("the local seed puts one video in every status on the boards, and --clear removes only seeded videos", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      await seedVideo(database, "real", "admin_review");
      const run = async (sql: string) => { for (const statement of sql.split(";\n")) await database.prepare(statement).run(); };
      await run(seedVideoSql({ statuses: VIDEO_STATUSES, editorId: "carla", playerName: "O'Neil", suffix: "abc" }));
      const board = await listAdminVideos(database);
      assert.equal(board.length, VIDEO_STATUSES.length + 1);
      for (const status of VIDEO_STATUSES) assert.ok(board.some(row => row.status === status && row.playerName.startsWith("O'Neil")), status);
      const byStatus = (status: string) => board.find(row => row.status === status && row.id.startsWith("seed-"))!;
      assert.ok(byStatus("final_review").finalUrl, "a video at the check has a final link");
      assert.equal(byStatus("editing").finalUrl, "");
      assert.equal(byStatus("revision").revisionCount, 1);
      assert.equal((await listEditingVideos(database, { kind: "editor", id: "carla" })).length, 6, "the editing statuses are assigned");
      assert.ok(!readFileSync("scripts/video-seed.ts", "utf8").includes("--remote"), "the seed has no way to a remote database");
      // Plan 0089: the seeded log holds the whole path to each status, so the activity history has rows.
      const texts = async (status: string, actor: { kind: "admin" | "editor"; id: string }) => (await listVideoActivity(database, byStatus(status).id, actor)).map(row => `${row.actor}: ${row.text}${row.note ? ` (${row.note})` : ""}`);
      assert.deepEqual(await texts("uploaded", { kind: "admin", id: "boss" }), ["System: Links submitted"]);
      assert.deepEqual(await texts("files_missing", { kind: "admin", id: "boss" }), ["System: Marked files missing (Second photo is blurred.)", "System: Moved to In review", "System: Links submitted"]);
      assert.deepEqual(await texts("revision", { kind: "admin", id: "boss" }), ["System: Player asked for changes (Seed: please trim the intro.)", "System: Passed to player", "System: Final video sent for check", "System: Editing started", "System: Editor assigned", "System: Moved to In review", "System: Links submitted"]);
      assert.equal((await texts("done", { kind: "admin", id: "boss" }))[0], "System: Player approved");
      assert.deepEqual(await texts("final_review", { kind: "editor", id: "carla" }), ["You: Final video sent for check", "You: Editing started", "Admin: Editor assigned"], "the editor is the actor of the editor's moves, and sees them from the assignment on");
      assert.equal(byStatus("revision").latestNote, "Seed: please trim the intro.", "the card's note is still the note of the last move");
      const times = (await database.prepare("SELECT created_at FROM player_video_events WHERE video_id = ? ORDER BY rowid").bind(byStatus("done").id).all<{ created_at: string }>()).results.map(row => row.created_at);
      assert.deepEqual(times, [...times].sort(), "minutes apart, in order");
      assert.equal(new Set(times).size, times.length);
      await run(CLEAR_SEED_SQL);
      assert.deepEqual((await listAdminVideos(database)).map(row => row.id), ["real"]);
      assert.equal((await database.prepare("SELECT count(*) n FROM player_video_files WHERE video_id LIKE 'seed-%'").first<{ n: number }>())?.n, 0, "their files go too");
    });
  } finally { await proxy.dispose(); }
});

/** Interleave a competing write after validation and immediately before the atomic batch. */
function beforeBatch(database: D1Database, change: () => Promise<unknown>): D1Database {
  return new Proxy(database, { get(target, key) {
    if (key === "batch") return async (statements: D1PreparedStatement[]) => { await change(); return target.batch(statements); };
    const value = Reflect.get(target, key);
    return typeof value === "function" ? value.bind(target) : value;
  } });
}
const boss = { kind: "admin" as const, id: "boss" };
const handover = (editorId: string, expectedEditorId = "carla", expectedStatus: "editing" | "revision" | "ready_for_editing" = "editing") => ({ action: "reassign" as const, editorId, expectedEditorId, expectedStatus });

test("assignment: selection seam covers the eligible pool, single editor, none, double click and eligibility loss without orphan events", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    for (const [id, role, status, hub] of [["boss", "admin", "active", true], ["carla", "staff", "active", true], ["dan", "staff", "active", true], ["gone", "staff", "disabled", true], ["nohub", "staff", "active", false], ["pia", "player", "active", true]] as const) {
      await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES (?,?,?,?,?,1,0)").bind(id, `Name ${id}`, `${id}@example.test`, role, status).run();
      if (hub) await database.prepare("INSERT INTO user_hub_access(user_id,hub) VALUES (?,'highlight_editors')").bind(id).run();
    }
    for (const [id, random, editor] of [["first", 0, "carla"], ["last", 0.999999, "dan"]] as const) {
      await seedVideo(database, id, "admin_review");
      await assignEditor(database, id, boss, {}, "2026-11-10T00:00:00.000Z", () => random);
      assert.equal((await database.prepare("SELECT assigned_editor_id FROM player_videos WHERE id=?").bind(id).first<{ assigned_editor_id: string }>())?.assigned_editor_id, editor);
    }
    await seedVideo(database, "race", "admin_review");
    const result = await Promise.allSettled([assignEditor(database, "race", boss), assignEditor(database, "race", boss)]);
    assert.equal(result.filter(row => row.status === "fulfilled").length, 1);
    assert.equal(await eventCount(database, "race"), 1);
    await database.prepare("DELETE FROM user_hub_access WHERE user_id='dan'").run();
    await seedVideo(database, "one", "admin_review");
    await assignEditor(database, "one", boss);
    assert.equal((await database.prepare("SELECT assigned_editor_id FROM player_videos WHERE id='one'").first<{ assigned_editor_id: string }>())?.assigned_editor_id, "carla");
    await seedVideo(database, "lost", "admin_review");
    await assert.rejects(assignEditor(beforeBatch(database, () => database.prepare("DELETE FROM user_hub_access WHERE user_id='carla'").run()), "lost", boss), (error: unknown) => error instanceof VideoError && error.status === 409);
    assert.equal(await eventCount(database, "lost"), 0);
    assert.equal(await statusOf(database, "lost"), "admin_review");
    await assert.rejects(assignEditor(database, "lost", boss), /No eligible editors/);
    assert.equal(await eventCount(database, "lost"), 0);
    assert.equal(await statusOf(database, "lost"), "admin_review");
  } finally { await proxy.dispose(); }
});

test("fewest open videos (plan 0093): least-loaded eligible editor, random only among equals; closed stages and ineligible accounts ignored", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    for (const [id, role, status, hub] of [["boss", "admin", "active", true], ["a", "staff", "active", true], ["b", "staff", "active", true], ["c", "staff", "active", true], ["gone", "staff", "disabled", true], ["nohub", "staff", "active", false], ["pia", "player", "active", true]] as const) {
      await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES (?,?,?,?,?,1,0)").bind(id, `Name ${id}`, `${id}@example.test`, role, status).run();
      if (hub) await database.prepare("INSERT INTO user_hub_access(user_id,hub) VALUES (?,'highlight_editors')").bind(id).run();
    }
    const editorOf = async (id: string) => (await database.prepare("SELECT assigned_editor_id FROM player_videos WHERE id=?").bind(id).first<{ assigned_editor_id: string }>())?.assigned_editor_id;
    let n = 0;
    const next = async (random: number) => { const id = `n${n++}`; await seedVideo(database, id, "admin_review"); await assignEditor(database, id, boss, {}, "2026-11-14T00:00:00.000Z", () => random); return editorOf(id); };
    // Acceptance 3: closed and pre-assignment stages do not count, even in bulk on a and b.
    for (const owner of ["a", "b"]) for (const status of ["final_review", "player_review", "done", "uploaded", "admin_review"]) await seedVideo(database, `closed-${owner}-${status}`, status, owner);
    // Acceptance 4: ineligible accounts carry no load and would win on count if they were considered.
    await seedVideo(database, "c-open", "revision", "c");
    // Acceptance 2: a and b tie at 0, c has 1. random 0 is the first by id, 0.999999 the second; c never.
    const tie = async (random: number, expected: string) => {
      await database.prepare("DELETE FROM player_videos WHERE id LIKE 'n%'").run();
      assert.equal(await next(random), expected);
    };
    await tie(0, "a");
    await tie(0.999999, "b");
    // Acceptance 1: a 2 open, b 0, c 1: b for any random value.
    await database.prepare("DELETE FROM player_videos WHERE id LIKE 'n%'").run();
    await seedVideo(database, "a1", "editing", "a"); await seedVideo(database, "a2", "ready_for_editing", "a");
    for (const random of [0, 0.5, 0.999999]) {
      assert.equal(await next(random), "b");
      await database.prepare("DELETE FROM player_videos WHERE id = ?").bind(`n${n - 1}`).run();
    }
    // b takes one: b and c tie at 1 (by id), a stays out at 2.
    assert.equal(await next(0), "b");
    for (const [random, expected] of [[0, "b"], [0.999999, "c"]] as const) {
      assert.equal(await next(random), expected);
      await database.prepare("DELETE FROM player_videos WHERE id = ?").bind(`n${n - 1}`).run();
    }
    // Acceptance 5: no eligible editors refuses with no event and no move.
    await database.prepare("DELETE FROM user_hub_access").run();
    await seedVideo(database, "none", "admin_review");
    await assert.rejects(assignEditor(database, "none", boss, {}, undefined, () => 0), /No eligible editors/);
    assert.equal(await eventCount(database, "none"), 0);
    assert.equal(await statusOf(database, "none"), "admin_review");
  } finally { await proxy.dispose(); }
});

test("handover route: active stages only, admin only, expected owner/stage and different eligible target required; deadline/assets/revisions/review clocks stay", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const admin = await signedIn(database, "boss", "admin"), carla = await signedIn(database, "carla", "staff", ["highlight_editors"]);
      await signedIn(database, "dan", "staff", ["highlight_editors"]);
      for (const status of VIDEO_STATUSES) {
        await seedVideo(database, status, status, "carla");
        const input = { ...handover("dan"), expectedStatus: status };
        const response = await post("assign", status, admin, input);
        assert.equal(response.status, ["ready_for_editing", "editing", "revision"].includes(status) ? 200 : 400, status);
        assert.equal(await statusOf(database, status), status, "no stage changes");
      }
      await seedVideo(database, "v", "editing", "carla");
      await database.prepare("UPDATE player_videos SET assigned_at='2026-11-02T00:00:00.000Z',revision_count=2,review_sent_at='review',last_reminder_at='reminder' WHERE id='v'").run();
      assert.equal((await post("assign", "v", carla, handover("dan"))).status, 403);
      for (const input of [handover("carla"), handover("boss"), handover("absent"), handover("dan", "wrong"), handover("dan", "carla", "revision")]) assert.equal((await post("assign", "v", admin, input)).status, 409);
      assert.equal(await eventCount(database, "v"), 0);
      // The former editor may be disabled and still be replaced.
      await database.prepare("UPDATE account SET status='disabled' WHERE id='carla'").run();
      const before = await database.prepare("SELECT * FROM player_videos WHERE id='v'").first<Record<string, unknown>>();
      assert.equal((await post("assign", "v", admin, handover("dan"))).status, 200);
      const after = await database.prepare("SELECT * FROM player_videos WHERE id='v'").first<Record<string, unknown>>();
      for (const key of Object.keys(before!)) if (!["assigned_editor_id", "updated_at"].includes(key)) assert.deepEqual(after![key], before![key], key);
      assert.equal((await database.prepare("SELECT count(*) n FROM player_video_files WHERE video_id='v'").first<{ n: number }>())?.n, 1);
      assert.equal((await post("assign", "v", admin, handover("dan"))).status, 409, "duplicate stale request");
      assert.equal(await eventCount(database, "v"), 1);
      const log = await listVideoActivity(database, "v", boss);
      assert.equal(log[0].text, "Editor changed from Name carla to Name dan");
      assert.ok(!JSON.stringify(log).includes("editor_id"));
      assert.deepEqual(await database.prepare("SELECT event_kind, previous_editor_id, new_editor_id FROM player_video_events WHERE video_id='v'").first(), { event_kind: "reassigned", previous_editor_id: "carla", new_editor_id: "dan" });
    });
  } finally { await proxy.dispose(); }
});

test("handover privacy: replacement history starts at its event, former editor loses board/activity/files/mutations; player final stays private", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const admin = await signedIn(database, "boss", "admin"), carla = await signedIn(database, "carla", "staff", ["highlight_editors"]), dan = await signedIn(database, "dan", "staff", ["highlight_editors"]);
      await signedIn(database, "pia", "player");
      await history(database);
      const fileId = "a".repeat(32) + ".jpg";
      await database.prepare("UPDATE player_video_files SET url=?,file_key=? WHERE video_id='v'").bind(`/api/player/video/files/${fileId}`, `videos/contact-v/${fileId}`).run();
      await database.prepare("INSERT INTO player_video_files(id,video_id,kind,url,created_at) VALUES ('final','v','final','https://example.com/private-final','t')").run();
      await assignEditor(database, "v", boss, handover("dan", "carla", "revision"), "2026-11-04T00:00:00.000Z");
      assert.equal((await activity("v", carla)).status, 404);
      assert.deepEqual(await listEditingVideos(database, { kind: "editor", id: "carla" }), []);
      const rows = await listVideoActivity(database, "v", { kind: "editor", id: "dan" });
      assert.deepEqual(rows.map(row => row.text), ["Editor changed"]);
      assert.equal(rows[0].actor, "Admin");
      const safe = JSON.stringify(await (await editingBoard(request("/api/videos/editing", { cookie: dan }))).json());
      for (const hidden of ["contactId", "cvUrl", "missingFilesNote", "assignedEditorId", "SECRET"]) assert.ok(!safe.includes(hidden), hidden);
      assert.equal(await footageKeyFor(database, { kind: "editor", id: "carla" }, fileId), undefined);
      assert.equal(await footageKeyFor(database, { kind: "editor", id: "dan" }, fileId), `videos/contact-v/${fileId}`);
      for (const body of [{ finalUrl: "https://example.com/stale" }, { capcutUrl: "https://example.com/stale" }]) assert.equal((await post("final", "v", carla, body)).status, 404);
      assert.equal((await post("start", "v", carla)).status, 404);
      const player = await readPlayerVideo(database, "contact-v", "player-v");
      assert.equal(player?.finalUrl, "");
      for (const hidden of ["dan", "carla", "editor", "capcut", "activity", "contactId"]) assert.ok(!JSON.stringify(player).toLowerCase().includes(hidden));
      assert.equal((await activity("v", admin)).status, 200);
      await assignEditor(database, "v", boss, handover("carla", "dan", "revision"), "2026-11-05T00:00:00.000Z");
      const returned = await listVideoActivity(database, "v", { kind: "editor", id: "carla" });
      assert.deepEqual(returned.map(row => row.text), ["Editor changed"], "A→B→A starts a fresh boundary; the editor's original history does not reappear");
      assert.equal(returned[0].at, "2026-11-05T00:00:00.000Z");
      assert.equal((await activity("v", dan)).status, 404);
      assert.equal((await listVideoActivity(database, "v", boss)).filter(row => row.text.startsWith("Editor changed")).length, 2);
    });
  } finally { await proxy.dispose(); }
});

test("competing handovers and stale editor writes guard owner on events, files and update; eligibility loss writes nothing", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    for (const [id, role] of [["boss", "admin"], ["carla", "staff"], ["dan", "staff"], ["eve", "staff"]]) {
      await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES (?,?,?,?,'active',1,0)").bind(id, id, `${id}@example.test`, role).run();
      if (role === "staff") await database.prepare("INSERT INTO user_hub_access(user_id,hub) VALUES (?,'highlight_editors')").bind(id).run();
    }
    await seedVideo(database, "race", "editing", "carla");
    const results = await Promise.allSettled([assignEditor(database, "race", boss, handover("dan")), assignEditor(database, "race", boss, handover("eve"))]);
    assert.equal(results.filter(row => row.status === "fulfilled").length, 1);
    assert.equal(await eventCount(database, "race"), 1);
    await seedVideo(database, "lost", "editing", "carla");
    await assert.rejects(assignEditor(beforeBatch(database, () => database.prepare("DELETE FROM user_hub_access WHERE user_id='eve'").run()), "lost", boss, handover("eve")), /not at that step/);
    assert.equal(await eventCount(database, "lost"), 0);
    for (const action of ["start", "final", "capcut"] as const) {
      const status = action === "start" ? "ready_for_editing" : "editing";
      await seedVideo(database, action, status, "carla");
      if (action === "final") await attachItems(database, action);
      const wrapped = beforeBatch(database, () => assignEditor(database, action, boss, handover("dan", "carla", status)));
      const editor = { kind: "editor" as const, id: "carla" };
      await assert.rejects(action === "start" ? startEditing(wrapped, action, editor) : action === "final" ? submitFinal(wrapped, action, editor, { finalUrl: "https://example.com/stale", capcutUrl: "https://example.com/stale" }) : saveCapcut(wrapped, action, editor, "https://example.com/stale"), /not at that step/);
      assert.equal(await statusOf(database, action), status);
      assert.equal(await eventCount(database, action), 1, "only the successful handover event");
      assert.equal((await database.prepare("SELECT count(*) n FROM player_video_files WHERE video_id=? AND kind IN ('final','capcut')").bind(action).first<{ n: number }>())?.n, 0);
    }
  } finally { await proxy.dispose(); }
});
