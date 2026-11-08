import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { InviteForm } from "../src/components/invite-form";
import { createAccountAuth } from "../src/server/account-auth";
import { hashPassword } from "../src/server/password";
import { CLEAR_SEED_SQL, listAdminVideos, listEditingVideos, seedVideoSql, videoSummary } from "../src/server/videos";
import { VIDEO_STATUSES } from "../src/lib/video";
import { GET as adminBoard } from "../src/app/api/videos/route";
import { GET as editingBoard } from "../src/app/api/videos/editing/route";
import { POST as review } from "../src/app/api/videos/[id]/review/route";
import { POST as assign } from "../src/app/api/videos/[id]/assign/route";
import { POST as check } from "../src/app/api/videos/[id]/check/route";
import { POST as start } from "../src/app/api/videos/[id]/start/route";
import { POST as final } from "../src/app/api/videos/[id]/final/route";
import { POST as inviteUser } from "../src/app/api/users/route";
import { applyMigrationFile, carryOverPasswords, openPortalDb } from "./portal-db";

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
      assert.equal((await post("assign", "v", admin, { editorId: "carla" })).status, 200);
      const board = await (await adminBoard(request("/api/videos", { cookie: admin }))).json() as { videos: { id: string; status: string; editorName: string | null; assignedAt: string | null }[]; editors: { id: string }[] };
      const assigned = board.videos.find(row => row.id === "v")!;
      assert.deepEqual([assigned.status, assigned.editorName, !!assigned.assignedAt], ["ready_for_editing", "Name carla", true]);

      assert.equal((await post("start", "v", carla)).status, 200);
      assert.equal(await statusOf(database, "v"), "editing");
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
      assert.equal((await editingBoard(request("/api/videos/editing", { cookie: idle }))).status, 403);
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
      const [first, second] = await Promise.all([post("final", "v", carla, { finalUrl: "https://example.com/a" }), post("final", "v", carla, { finalUrl: "https://example.com/b" })]);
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

test("the page rules run before anything loads, with the same helpers as the routes (acceptance 5, 7)", () => {
  for (const [file, rule] of [["src/app/(app)/video/page.tsx", 'if (!current?.user || !canManageVideos(current.user)) redirect("/forbidden");'], ["src/app/(app)/video/editing/page.tsx", 'if (!current?.user || !canUseEditingBoard(current.user)) redirect("/forbidden");']] as const) {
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
      await run(CLEAR_SEED_SQL);
      assert.deepEqual((await listAdminVideos(database)).map(row => row.id), ["real"]);
      assert.equal((await database.prepare("SELECT count(*) n FROM player_video_files WHERE video_id LIKE 'seed-%'").first<{ n: number }>())?.n, 0, "their files go too");
    });
  } finally { await proxy.dispose(); }
});
