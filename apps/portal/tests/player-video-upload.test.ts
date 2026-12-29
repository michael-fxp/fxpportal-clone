import assert from "node:assert/strict";
import test from "node:test";
import { createAccountAuth } from "../src/server/account-auth";
import { resetFieldCache } from "../src/server/ghl";
import { hashPassword } from "../src/server/password";
import { POST as submit } from "../src/app/api/player/video/route";
import { POST as newFootage } from "../src/app/api/player/video/new-footage/route";
import { POST as decide } from "../src/app/api/player/video/decision/route";
import { POST as upload } from "../src/app/api/player/video/upload/route";
import { POST as cvPhoto } from "../src/app/api/player/video/cv-photo/route";
import { emptyCvAnswers } from "../src/lib/cv-answers";
import { GET as openFile } from "../src/app/api/player/video/files/[id]/route";
import { clipProblem, decisionSchema } from "../src/lib/video";
import { decidePlayerVideo, listAdminVideos, listEditingVideos, listVideoActivity, readPlayerVideo, VideoError } from "../src/server/videos";
import { FOOTAGE_TYPES, headMatches } from "../src/lib/video-files";
import { carryOverPasswords, openPortalDb } from "./portal-db";

/*
 * Issue #88: the player's uploads (photos and clips to the private bucket), the clip rule (timestamps from 1 minute, a title for a link),
 * the new columns of `player_video_files`, and who may open an uploaded file. Real route handlers, real session cookies, a local D1 and R2; GHL is a stub as in player-video-api.test.ts.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9", PASSWORD = "player-video-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");
/** Issue #164: Video Highlights needs an approved CV or a legacy GHL CV link; fixture players have the legacy link unless a test passes `cv: ""`. */
const LEGACY_CV = "https://example.com/legacy-cv.pdf";
const ENV = { APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", GHL_API_BASE: STUB };

const contacts: Record<string, Record<string, unknown>> = {};
const realFetch = globalThis.fetch, requests: { method: string; url: string }[] = [];
test.before(() => {
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input), method = init?.method ?? "GET";
    requests.push({ method, url });
    if (!url.startsWith(STUB)) throw new Error("Network is off in tests.");
    const path = url.slice(STUB.length);
    if (path.startsWith("/locations/")) return Response.json({ customFields: [{ id: "cv", name: "Approved CV Link" }, { id: "video", name: "Video Highlight" }] });
    const contact = contacts[decodeURIComponent(path.replace("/contacts/", ""))];
    return contact ? Response.json({ contact }) : new Response("missing", { status: 400 });
  }) as typeof fetch;
});
test.after(() => { globalThis.fetch = realFetch; });

async function run<T>(body: (database: D1Database) => Promise<T>) {
  const { proxy, database, files } = await openPortalDb();
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env: { ...ENV, DB: database, PORTAL_FILES: files }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  resetFieldCache(); requests.length = 0;
  try { return await body(database); } finally { global[CONTEXT] = previous; await proxy.dispose(); }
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
/** A signed-in player whose approved submission links to their own contact. */
async function player(database: D1Database, id: string, fields: { cv?: string; video?: string } = {}) {
  const cookie = await signedIn(database, id, "player"), at = "2026-09-01T10:00:00.000Z";
  contacts[`c-${id}`] = { id: `c-${id}`, type: "customer", contactName: `Player ${id}`, email: `${id}@example.test`, tags: [], customFields: [{ id: "cv", value: fields.cv ?? LEGACY_CV }, { id: "video", value: fields.video ?? "" }] };
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id) VALUES (?,?,?,?,?,?,'{}','[]','approved',?)")
    .bind(`s-${id}`, at, at, at, `${id}@example.test`, `c-${id}`, id).run();
  return cookie;
}
function request(path: string, { method = "GET", body, cookie = "", origin = ORIGIN }: { method?: string; body?: unknown; cookie?: string; origin?: string } = {}) {
  const headers: Record<string, string> = { host: "portal.test", origin };
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`${ORIGIN}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}
const send = (cookie: string, body: unknown, origin = ORIGIN) => submit(request("/api/player/video", { method: "POST", cookie, body, origin }));
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const errorOf = async (response: Response) => (await response.json() as { error: string }).error;

const MP4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, 1, 2, 3, 4]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3, 4]);
function put(cookie: string, bytes: Uint8Array, type: string, { length = String(bytes.byteLength), origin = ORIGIN }: { length?: string | null; origin?: string } = {}) {
  const headers: Record<string, string> = { host: "portal.test", origin, "content-type": type };
  if (cookie) headers.cookie = cookie;
  if (length !== null) headers["content-length"] = length;
  return upload(new Request(`${ORIGIN}/api/player/video/upload`, { method: "POST", headers, body: bytes }));
}
const uploaded = async (cookie: string, bytes: Uint8Array, type: string) => {
  const response = await put(cookie, bytes, type);
  assert.equal(response.status, 200, `upload of ${type}`);
  return await response.json() as { id: string; url: string; kind: string };
};
const open = (cookie: string, id: string, headers: Record<string, string> = {}) => openFile(new Request(`${ORIGIN}/api/player/video/files/${id}`, { headers: { host: "portal.test", ...(cookie ? { cookie } : {}), ...headers } }), params(id));
const LINK_PHOTOS = ["https://example.com/p1.jpg", "https://example.com/p2.jpg"];

test("the clip rule: an upload under 1 minute needs nothing (issue #820), 1 minute or longer needs timestamps, an upload with no length needs a title", () => {
  const clip = (durationSeconds: number | null, title = "", timestamps = "") => ({ url: `/api/player/video/files/${"a".repeat(32)}.mp4`, title, timestamps, durationSeconds, linkKind: null });
  assert.equal(clipProblem(clip(59), 1), "");
  assert.equal(clipProblem(clip(59, "Goal"), 1), "");
  assert.match(clipProblem(clip(60, "Goal"), 2), /Clip 2 is 1 minute or longer: add timestamps/);
  assert.equal(clipProblem(clip(60, "", "0:05 - 0:10 Dribble"), 2), "");
  assert.match(clipProblem(clip(null, "", "0:05 - 0:10"), 3), /Clip 3: add a title/);
  assert.equal(clipProblem(clip(null, "Goal"), 3), "");
});

test("the first bytes must show the declared type", () => {
  const type = (mime: string) => FOOTAGE_TYPES.find(item => item.mime === mime)!;
  assert.ok(headMatches(type("video/mp4"), MP4) && headMatches(type("video/quicktime"), MP4) && headMatches(type("image/png"), PNG));
  assert.ok(headMatches(type("video/webm"), new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0])) && headMatches(type("image/jpeg"), new Uint8Array([0xff, 0xd8, 0xff, 0xe0])));
  assert.ok(headMatches(type("image/webp"), new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ")));
  assert.ok(!headMatches(type("video/mp4"), PNG) && !headMatches(type("image/png"), MP4) && !headMatches(type("image/jpeg"), new Uint8Array([0x25, 0x50, 0x44, 0x46])));
});

test("upload: a signed-in player only, same origin, a length within the limit, an allowed type whose bytes match; stored under the player's own folder", async () => {
  await run(async database => {
    const pia = await player(database, "pia"), admin = await signedIn(database, "boss", "admin");
    assert.equal((await put("", MP4, "video/mp4")).status, 401, "signed out");
    assert.equal((await put(admin, MP4, "video/mp4")).status, 403, "not a player");
    assert.equal((await put(pia, MP4, "video/mp4", { origin: "https://evil.test" })).status, 403, "another origin");
    assert.equal((await put(pia, MP4, "video/mp4", { length: null })).status, 411, "no length");
    assert.equal((await put(pia, MP4, "video/mp4", { length: String(100 * 1024 * 1024 + 1) })).status, 413, "a video over 100 MB, refused before reading");
    assert.equal((await put(pia, PNG, "image/png", { length: String(10 * 1024 * 1024 + 1) })).status, 413, "an image over 10 MB");
    assert.match(await errorOf(await put(pia, PNG, "image/png", { length: String(10 * 1024 * 1024 + 1) })), /up to 10 MB/);
    assert.equal((await put(pia, new TextEncoder().encode("hello"), "text/plain")).status, 415, "type not allowed");
    assert.equal((await put(pia, new TextEncoder().encode("%PDF-1.7 file"), "application/pdf")).status, 415, "a PDF is not footage");
    const wrong = await put(pia, MP4, "image/png");
    assert.equal(wrong.status, 415, "bytes do not match the type");
    assert.match(await errorOf(wrong), /does not match its type/);
    assert.equal((await put(pia, new Uint8Array(), "video/mp4")).status, 400, "empty");
    const clip = await uploaded(pia, MP4, "video/mp4"), photo = await uploaded(pia, PNG, "image/png");
    assert.match(clip.id, /^[0-9a-f]{32}\.mp4$/);
    assert.deepEqual([clip.kind, clip.url, photo.kind], ["clip", `/api/player/video/files/${clip.id}`, "photo"]);
    const files = (globalThis as unknown as Record<symbol, { env: { PORTAL_FILES: R2Bucket } }>)[CONTEXT].env.PORTAL_FILES;
    const stored = await files.get(`videos/c-pia/${clip.id}`);
    assert.ok(stored, "stored under videos/<contact>/");
    assert.equal(stored!.httpMetadata?.contentType, "video/mp4");
    assert.deepEqual(new Uint8Array(await stored!.arrayBuffer()), MP4);
  });
});

test("submit: the rule is enforced on the server, uploaded files must be the player's own, and title, timestamps, length and R2 key are stored", async () => {
  await run(async database => {
    const pia = await player(database, "pia"), olu = await player(database, "olu");
    const clip = await uploaded(pia, MP4, "video/mp4"), photo = await uploaded(pia, PNG, "image/png"), olusClip = await uploaded(olu, MP4, "video/mp4");
    const body = (clips: unknown[], photos: string[] = [photo.url, LINK_PHOTOS[0]]) => ({ photos, clips, onScreenLabel: "", clipNote: "" });
    for (const [clips, problem] of [
      [[{ url: clip.url, title: "Goal", durationSeconds: 75 }], /Clip 1 is 1 minute or longer: add timestamps/],
      [[{ url: "https://youtu.be/abc", timestamps: "0:05 - 0:10", linkKind: "full" }], /Clip 1: add a title/],
      [["https://youtu.be/abc"], /Clip 1: say if this link is a single clip or a full video/],
      [[{ url: clip.url, timestamps: "0:01", durationSeconds: 90 }, { url: "https://youtu.be/abc" }], /Clip 2: say if this link/],
      [[{ url: olusClip.url, title: "Not mine", timestamps: "0:05 - 0:10", durationSeconds: 130 }], /could not be found. Upload it again/],
      [[{ url: photo.url, title: "A photo as a clip" }], /clip link must be a full link/],
    ] as const) {
      const response = await send(pia, body([...clips]));
      assert.equal(response.status, 400, String(problem));
      assert.match(await errorOf(response), problem);
    }
    assert.equal((await send(pia, body([{ url: clip.url, title: "Goal", timestamps: "0:05 - 0:10", durationSeconds: 130 }], [clip.url, LINK_PHOTOS[0]]))).status, 400, "a clip as a photo");
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM player_videos").first<number>("n"), 0, "nothing stored on a refusal");

    const sent = await send(pia, body([
      { url: clip.url, title: "", timestamps: "0:05 - 0:10 Good one-on-one dribbling, 0:15 - 0:20 Strong finish", durationSeconds: 75.8 },
      // Issue #367: 1:15 of upload and 0:45 of link times make exactly 2:00.
      { url: "https://youtu.be/abc", title: "Header goal", timestamps: "0:00 - 0:45", durationSeconds: 95.4, linkKind: "full" },
    ]));
    assert.equal(sent.status, 200);
    const rows = (await database.prepare("SELECT kind, url, title, timestamps, duration_seconds, file_key FROM player_video_files ORDER BY kind DESC, rowid").all()).results;
    assert.deepEqual(rows, [
      { kind: "photo", url: photo.url, title: null, timestamps: null, duration_seconds: null, file_key: `videos/c-pia/${photo.id}` },
      { kind: "photo", url: LINK_PHOTOS[0], title: null, timestamps: null, duration_seconds: null, file_key: null },
      { kind: "clip", url: clip.url, title: null, timestamps: "0:05 - 0:10 Good one-on-one dribbling, 0:15 - 0:20 Strong finish", duration_seconds: 75, file_key: `videos/c-pia/${clip.id}` },
      { kind: "clip", url: "https://youtu.be/abc", title: "Header goal", timestamps: "0:00 - 0:45", duration_seconds: 95, file_key: null },
    ], "a link's length is never stored");
  });
});

test("issue #823: a link's kind is asked for by the server, stored, and read by the player, the admin and the editor; a link sent before it reads as before", async () => {
  await run(async database => {
    const pia = await player(database, "pia"), single = (n: number) => ({ url: `https://youtu.be/clip${n}`, linkKind: "single", durationSeconds: 10 }), twelve = Array.from({ length: 12 }, (_, n) => single(n));
    for (const [clips, problem] of [
      [[...twelve, { url: "https://youtu.be/none", title: "Goal", timestamps: "0:00 - 2:00" }], /^Clip 13: say if this link is a single clip or a full video\.$/],
      [[...twelve, { url: "https://youtu.be/none", linkKind: "half" }], /Choose single clip or full video for each link/],
      [[...twelve, { url: "https://youtu.be/match", title: "Match", linkKind: "full" }], /^Clip 13 is a full video: add timestamps/],
      [twelve.slice(1), /^Your clips add up to 1:50\. Send at least 2:00/],
    ] as const) {
      const refused = await send(pia, { photos: LINK_PHOTOS, clips });
      assert.equal(refused.status, 400, String(problem)); assert.match(await errorOf(refused), problem);
    }
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM player_videos").first<number>("n"), 0, "nothing stored on a refusal");
    assert.equal((await send(pia, { photos: LINK_PHOTOS, clips: [...twelve, { url: "https://youtu.be/match", title: "Match", timestamps: "0:10 - 0:20", linkKind: "full", durationSeconds: 5400 }] })).status, 200, "twelve single clips of 0:10 meet 2:00, with no title and no timestamps");
    const stored = (await database.prepare("SELECT title, timestamps, link_kind FROM player_video_files WHERE kind = 'clip' ORDER BY rowid").all()).results;
    assert.deepEqual([stored.length, stored[0], stored[12]], [13, { title: null, timestamps: null, link_kind: "single" }, { title: "Match", timestamps: "0:10 - 0:20", link_kind: "full" }]);

    await signedIn(database, "carla", "staff", ["highlight_editors"]);
    await database.prepare("INSERT INTO player_video_files (id, video_id, kind, url, title, created_at) SELECT 'before-823', id, 'clip', 'https://youtu.be/before', 'Old goal', '2020-01-01T00:00:00.000Z' FROM player_videos").run();
    await database.prepare("UPDATE player_videos SET status = 'player_review', assigned_editor_id = 'carla'").run();
    const kinds = (clips: readonly { linkKind: string | null }[]) => [clips.length, clips[0].linkKind, clips[1].linkKind, clips[13].linkKind], expected = [14, null, "single", "full"];
    assert.deepEqual(kinds((await listAdminVideos(database))[0].clips), expected);
    assert.deepEqual(kinds((await listEditingVideos(database, { kind: "editor", id: "carla" }))[0].clips), expected);
    assert.deepEqual(kinds((await readPlayerVideo(database, "c-pia", "pia"))!.clips), expected);

    const none = await decision(pia, { decision: "revise", note: "Add this", clips: [{ url: "https://youtu.be/late", title: "Late" }] });
    assert.equal(none.status, 400); assert.match(await errorOf(none), /Clip 1: say if this link/);
    assert.equal((await decision(pia, { decision: "revise", note: "Add this", clips: [{ url: "https://youtu.be/late", linkKind: "single" }] })).status, 200);
    assert.equal(await database.prepare("SELECT link_kind FROM player_video_files WHERE url = 'https://youtu.be/late'").first("link_kind"), "single");
  });
});

test("issue #823: a single clip is stored with no title and no timestamps whatever is sent, on a first send, a resend and a revision request", async () => {
  await run(async database => {
    const pia = await player(database, "pia"), typed = (id: string) => ({ url: `https://youtu.be/${id}`, title: "Old title", timestamps: "0:00 - 5:00", linkKind: "single", durationSeconds: 30 });
    const full = { url: "https://youtu.be/match", title: "Match", timestamps: "0:00 - 2:00", linkKind: "full", durationSeconds: 5400 }, bare = { title: null, timestamps: null, link_kind: "single" };
    const stored = async () => (await database.prepare("SELECT title, timestamps, link_kind FROM player_video_files WHERE kind = 'clip' AND link_kind = 'single' ORDER BY rowid").all()).results;
    assert.equal((await send(pia, { photos: LINK_PHOTOS, clips: [typed("one"), full] })).status, 200);
    assert.deepEqual(await stored(), [bare]);
    await database.prepare("UPDATE player_videos SET status = 'files_missing'").run();
    assert.equal((await send(pia, { photos: LINK_PHOTOS, clips: [typed("one"), typed("two"), full] })).status, 200);
    assert.deepEqual(await stored(), [bare, bare]);
    await signedIn(database, "carla", "staff", ["highlight_editors"]);
    await database.prepare("UPDATE player_videos SET status = 'player_review', assigned_editor_id = 'carla'").run();
    assert.equal((await decision(pia, { decision: "revise", note: "Add this", clips: [typed("late")] })).status, 200);
    assert.deepEqual(await stored(), [bare, bare, bare]);
    assert.ok(!JSON.stringify([await listAdminVideos(database), await listEditingVideos(database, { kind: "editor", id: "carla" })]).includes("Old title"), "staff and the editor never see it");
  });
});

test("issue #823: one YouTube video in twelve single-clip rows is refused by every route with the 2:00 minimum", async () => {
  await run(async database => {
    const pia = await player(database, "pia"), same = Array.from({ length: 12 }, (_, n) => ({ url: n % 2 ? "https://youtu.be/same" : "https://www.youtube.com/watch?v=same", linkKind: "single", durationSeconds: 10 })), body = { photos: LINK_PHOTOS, clips: same };
    const again = () => newFootage(request("/api/player/video/new-footage", { method: "POST", cookie: pia, body }));
    for (const answer of [await send(pia, body), await again()]) { assert.equal(answer.status, 400); assert.match(await errorOf(answer), /^Your clips add up to 0:10\./); }
    assert.equal((await send(pia, { photos: LINK_PHOTOS, clips: [{ url: "https://youtu.be/match", title: "Match", timestamps: "0:00 - 2:00", linkKind: "full", durationSeconds: 5400 }] })).status, 200);
    await database.prepare("UPDATE player_videos SET status = 'files_missing'").run();
    assert.equal((await send(pia, body)).status, 400, "also when footage is sent again");
  });
});

test("issue #877: both routes with the 2:00 minimum count the length sent with each YouTube clip, and refuse a clip without one", async () => {
  await run(async database => {
    const pia = await player(database, "pia"), single = (id: string, durationSeconds?: number | null) => ({ url: `https://youtu.be/${id}`, linkKind: "single", durationSeconds });
    const full = (timestamps: string, durationSeconds: number) => ({ url: "https://youtu.be/match", title: "Match", timestamps, linkKind: "full", durationSeconds });
    const routes = [(clips: unknown[]) => send(pia, { photos: LINK_PHOTOS, clips }), (clips: unknown[]) => newFootage(request("/api/player/video/new-footage", { method: "POST", cookie: pia, body: { photos: LINK_PHOTOS, clips } }))];
    const refused: [string, unknown[], RegExp][] = [
      ["one clip of 1:30", [single("a", 90)], /^Your clips add up to 1:30\. Send at least 2:00/],
      ["twelve Shorts of 0:05", Array.from({ length: 12 }, (_, n) => single(`s${n}`, 5)), /^Your clips add up to 1:00\./],
      ["119.9996 seconds, never rounded up", [single("a", 119.9996)], /^Your clips add up to 1:59\./], ["the same in two clips", [single("a", 59.9998), single("b", 59.9998)], /^Your clips add up to 1:59\./],
      ["one video twice", [single("a", 70), single("a", 70)], /^Your clips add up to 1:10\. .*counts once/],
      ["no length", [single("a", 130), single("b")], /^Clip 2: we do not have the length of this YouTube video/], ["a null length", [single("a", null)], /^Clip 1: we do not have/], ["a length of 0", [single("a", 0)], /^Clip 1: we do not have/],
      ["a full video with no length", [{ ...full("0:00 - 2:00", 0), durationSeconds: undefined }], /^Clip 1: we do not have/],
      ["times past the end", [full("0:00 - 2:00, 3:10 - 3:21", 200)], /^Clip 1: This video is 3:20 long\. Change the times that go past its end\.$/],
    ];
    for (const route of routes) for (const [name, clips, problem] of refused) { const answer = await route(clips); assert.equal(answer.status, 400, name); assert.match(await errorOf(answer), problem, name); }
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM player_videos").first<number>("n"), 0, "nothing stored on a refusal");
    // New footage needs a live player (its 200 is in live-self-service.test.ts): these clips pass the footage rules there and stop at that check.
    assert.equal((await routes[1]([single("a", 65), single("b", 65)])).status, 403);
    assert.equal((await routes[0]([single("a", 65), single("b", 65.9)])).status, 200, "two clips of 1:05");
    assert.deepEqual((await database.prepare("SELECT duration_seconds AS s FROM player_video_files WHERE kind = 'clip' ORDER BY rowid").all<{ s: number }>()).results.map(row => row.s), [65, 65]);
    const again = async () => { await database.prepare("DELETE FROM player_video_files").run(); await database.prepare("UPDATE player_videos SET status = 'files_missing'").run(); };
    await again();
    assert.equal((await routes[0]([single("a", 135)])).status, 200, "one clip of 2:15, sent again after files missing");
    // Risk review 3: part seconds add up. 59.7 and 60.4 are 120.1 seconds; 59.7 and 60.2 are 119.9.
    await again();
    const near = await routes[0]([single("a", 59.7), single("b", 60.2)]);
    assert.deepEqual([near.status, /add up to 1:59\./.test(await errorOf(near))], [400, true]);
    assert.equal((await routes[1]([single("a", 59.7), single("b", 60.4)])).status, 403, "past the footage rules, as above");
    assert.equal((await routes[0]([single("a", 59.7), single("b", 60.4)])).status, 200);
    assert.deepEqual((await database.prepare("SELECT duration_seconds AS s, typeof(duration_seconds) AS t FROM player_video_files WHERE kind = 'clip' ORDER BY rowid").all<{ s: number; t: string }>()).results, [{ s: 59, t: "integer" }, { s: 60, t: "integer" }], "stored in whole seconds");
  });
});

test("an uploaded file opens for its player, an admin and the video's assigned editor; anyone else gets 404", async () => {
  await run(async database => {
    const pia = await player(database, "pia"), olu = await player(database, "olu"), admin = await signedIn(database, "boss", "admin");
    const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]), dan = await signedIn(database, "dan", "staff", ["highlight_editors"]);
    const clip = await uploaded(pia, MP4, "video/mp4"), photo = await uploaded(pia, PNG, "image/png");
    const own = await open(pia, clip.id);
    assert.equal(own.status, 200, "the player, before submitting");
    assert.equal(own.headers.get("content-type"), "video/mp4");
    assert.equal(own.headers.get("cache-control"), "private, no-store");
    assert.match(own.headers.get("content-security-policy") ?? "", /media-src 'self'/, "a clip opened in its own tab can play (QA of PR #100)");
    assert.match(own.headers.get("content-security-policy") ?? "", /^default-src 'none';/, "scripts stay off: everything not named falls back to none");
    assert.deepEqual(new Uint8Array(await own.arrayBuffer()), MP4);
    const part = await open(pia, clip.id, { range: "bytes=0-7" });
    assert.equal(part.status, 206, "a range, so a video can seek");
    assert.equal(part.headers.get("content-range"), `bytes 0-7/${MP4.byteLength}`);
    assert.deepEqual(new Uint8Array(await part.arrayBuffer()), MP4.slice(0, 8));
    assert.equal((await open(admin, clip.id)).status, 404, "an admin only once it is submitted");

    assert.equal((await send(pia, { photos: [photo.url, LINK_PHOTOS[0]], clips: [{ url: clip.url, title: "Goal", timestamps: "0:05 - 0:10 Goal", durationSeconds: 120 }] })).status, 200);
    assert.equal((await open(admin, clip.id)).status, 200, "an admin");
    assert.equal((await open(admin, photo.id)).headers.get("content-type"), "image/png");
    assert.equal((await open(carla, clip.id)).status, 404, "an editor before assignment");
    await database.prepare("UPDATE player_videos SET assigned_editor_id = 'carla', status = 'ready_for_editing'").run();
    assert.equal((await open(carla, clip.id)).status, 200, "the assigned editor");
    assert.equal((await open(dan, clip.id)).status, 404, "another editor");
    assert.equal((await open(olu, clip.id)).status, 404, "another player");
    assert.equal((await open("", clip.id)).status, 404, "signed out");
    assert.equal((await open(pia, "../../cv/x.pdf")).status, 404, "an ID of another shape");
    assert.equal((await open(pia, "0".repeat(32) + ".mp4")).status, 404, "a missing file");
  });
});

const decision = (cookie: string, body: unknown) => decide(request("/api/player/video/decision", { method: "POST", cookie, body }));

test("plan 0096: the revision schema takes optional clips under the submit rule; approve takes none", () => {
  const link = { url: "https://youtu.be/abc", title: "Forgot this one", linkKind: "single" };
  assert.ok(decisionSchema.safeParse({ decision: "revise", note: "Trim" }).success, "no clips");
  assert.deepEqual(decisionSchema.parse({ decision: "revise", note: "Trim", clips: [] }), { decision: "revise", note: "Trim", clips: [] });
  assert.equal((decisionSchema.parse({ decision: "revise", note: "Trim", clips: [link, link, link] }) as { clips: unknown[] }).clips.length, 3);
  assert.ok(!decisionSchema.safeParse({ decision: "revise", note: "Trim", clips: [{ url: "https://youtu.be/abc", title: "Goal" }] }).success, "a link needs its kind (issue #823)");
  assert.ok(!decisionSchema.safeParse({ decision: "revise", note: "Trim", clips: Array(81).fill(link) }).success);
  assert.ok(!decisionSchema.safeParse({ decision: "approve", clips: [link] }).success, "approve takes no clips");
});

test("plan 0096: clips added with a revision are stored in Player review only, within the cap, the player's own, once; the editor and admin are told how many", async () => {
  await run(async database => {
    const pia = await player(database, "pia"), olu = await player(database, "olu");
    await signedIn(database, "carla", "staff", ["highlight_editors"]); await signedIn(database, "ada", "admin");
    const first = await uploaded(pia, MP4, "video/mp4"), added = await uploaded(pia, MP4, "video/mp4"), olusClip = await uploaded(olu, MP4, "video/mp4");
    assert.equal((await send(pia, { photos: LINK_PHOTOS, clips: [{ url: first.url, title: "Goal", timestamps: "0:05 - 0:10 Goal", durationSeconds: 120 }] })).status, 200);
    const clipRows = async () => (await database.prepare("SELECT url, title, file_key FROM player_video_files WHERE kind = 'clip' ORDER BY created_at, rowid").all<{ url: string; title: string; file_key: string | null }>()).results;
    const two = [{ url: added.url, title: "Forgot", durationSeconds: 15 }, { url: "https://youtu.be/xyz", title: "Linked", timestamps: "0:05 - 0:10", linkKind: "full" }];

    assert.equal((await decision(pia, { decision: "revise", note: "Too early", clips: two })).status, 409, "not in Player review");
    assert.equal((await clipRows()).length, 1);
    await database.prepare("UPDATE player_videos SET status = 'player_review', assigned_editor_id = 'carla'").run();

    assert.equal((await decision(pia, { decision: "revise", note: "  ", clips: two })).status, 400, "the note is still required");
    const foreign = await decision(pia, { decision: "revise", note: "Mine", clips: [{ url: olusClip.url, title: "Not mine", durationSeconds: 10 }] });
    assert.equal(foreign.status, 400);
    assert.match(await errorOf(foreign), /could not be found. Upload it again/);
    const id = (await database.prepare("SELECT id FROM player_videos").first<string>("id"))!;
    for (let index = 0; index < 77; index++) await database.prepare("INSERT INTO player_video_files (id, video_id, kind, url, created_at) VALUES (?, ?, 'clip', ?, '2026-09-01T00:00:00.000Z')").bind(`extra-${index}`, id, `https://example.com/x${index}.mp4`).run();
    const over = await decision(pia, { decision: "revise", note: "Three more", clips: [...two, two[1]] });
    assert.equal(over.status, 400, "78 clips plus 3 is over 80");
    assert.equal(await errorOf(over), "You can have at most 80 clips.");
    assert.equal((await clipRows()).length, 78);
    assert.equal(await database.prepare("SELECT revision_count FROM player_videos").first<number>("revision_count"), 0, "nothing changed");

    const one = await decision(pia, { decision: "revise", note: "Add these", clips: two }), other = await decision(pia, { decision: "revise", note: "Again", clips: two });
    assert.deepEqual([one.status, other.status], [200, 409], "a double submit counts once");
    const rows = await clipRows();
    assert.equal(rows.length, 80, "two added, after the old ones");
    assert.deepEqual(rows.slice(-2), [{ url: added.url, title: "Forgot", file_key: `videos/c-pia/${added.id}` }, { url: "https://youtu.be/xyz", title: "Linked", file_key: null }]);
    assert.deepEqual(await database.prepare("SELECT status, revision_count FROM player_videos").first(), { status: "revision", revision_count: 1 });

    const notices = (await database.prepare("SELECT account_id, body FROM notifications WHERE kind IN ('video_revision_editor', 'video_revision_requested') ORDER BY account_id").all()).results;
    assert.deepEqual(notices, [
      { account_id: "ada", body: "The video is back with the editor. 2 new clips added." },
      { account_id: "carla", body: "The video is back with you for a revision. 2 new clips added." },
    ]);
    const activity = await listVideoActivity(database, id, { kind: "admin", id: "ada" });
    assert.equal(activity[0]!.text, "Player asked for changes, added 2 clips");
  });
});

test("plan 0096: a revision with no clips reads as before", async () => {
  await run(async database => {
    const pia = await player(database, "pia");
    await signedIn(database, "carla", "staff", ["highlight_editors"]); await signedIn(database, "ada", "admin");
    assert.equal((await send(pia, { photos: LINK_PHOTOS, clips: [{ url: "https://youtu.be/abc", title: "Goal", timestamps: "0:00 - 2:00", linkKind: "full", durationSeconds: 5400 }] })).status, 200);
    await database.prepare("UPDATE player_videos SET status = 'player_review', assigned_editor_id = 'carla'").run();
    assert.equal((await decision(pia, { decision: "revise", note: "Trim" })).status, 200);
    const id = (await database.prepare("SELECT id FROM player_videos").first<string>("id"))!;
    assert.equal(await database.prepare("SELECT body FROM notifications WHERE kind = 'video_revision_editor'").first<string>("body"), "The video is back with you for a revision.");
    assert.equal((await listVideoActivity(database, id, { kind: "admin", id: "ada" }))[0]!.text, "Player asked for changes");
  });
});

test("plan 0096 fix 1: of two racing revision requests with clips, the loser gets 409, never the cap's 400, and stores nothing", async () => {
  await run(async database => {
    const pia = await player(database, "pia");
    await signedIn(database, "carla", "staff", ["highlight_editors"]); await signedIn(database, "ada", "admin");
    assert.equal((await send(pia, { photos: LINK_PHOTOS, clips: [{ url: "https://youtu.be/abc", title: "Goal", timestamps: "0:00 - 2:00", linkKind: "full", durationSeconds: 5400 }] })).status, 200);
    await database.prepare("UPDATE player_videos SET status = 'player_review', assigned_editor_id = 'carla'").run();
    const { id, ghl_contact_id: contact } = (await database.prepare("SELECT id, ghl_contact_id FROM player_videos").first<{ id: string; ghl_contact_id: string }>())!;
    for (let index = 0; index < 77; index++) await database.prepare("INSERT INTO player_video_files (id, video_id, kind, url, created_at) VALUES (?, ?, 'clip', ?, '2026-09-01T00:00:00.000Z')").bind(`extra-${index}`, id, `https://example.com/x${index}.mp4`).run();
    const two = [{ url: "https://youtu.be/one", title: "One", linkKind: "single", fileKey: null }, { url: "https://youtu.be/two", title: "Two", linkKind: "single", fileKey: null }];
    const actor = { kind: "player" as const, id: "pia" };
    // The loser has read its row (Player review, 78 clips) when the winner's whole request lands: the loser's cap check then sees 80 clips.
    let winner: Promise<unknown> | null = null;
    const racing = new Proxy(database, { get(target, key) {
      if (key !== "prepare") return Reflect.get(target, key, target);
      return (sql: string) => {
        const statement = target.prepare(sql);
        if (!sql.includes("AS n FROM player_videos")) return statement;
        return new Proxy(statement, { get(inner, name) {
          const value = Reflect.get(inner, name, inner);
          if (name !== "bind") return typeof value === "function" ? value.bind(inner) : value;
          return (...args: unknown[]) => { const bound = inner.bind(...args); return { first: async () => { winner ??= decidePlayerVideo(database, contact, actor, { decision: "revise", note: "Winner", clips: two }); await winner; return bound.first(); } }; };
        } });
      };
    } }) as D1Database;
    const loser = await decidePlayerVideo(racing, contact, actor, { decision: "revise", note: "Loser", clips: two }).then(() => null, (error: unknown) => error);
    assert.ok(winner, "the race happened");
    assert.ok(loser instanceof VideoError && loser.status === 409, `409, not ${loser instanceof VideoError ? loser.status : String(loser)}`);
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM player_video_files WHERE kind = 'clip'").first<number>("n"), 80, "the loser inserted no clips");
    assert.deepEqual(await database.prepare("SELECT status, revision_count FROM player_videos").first(), { status: "revision", revision_count: 1 });
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM player_video_events WHERE to_status = 'revision'").first<number>("n"), 1, "one activity row");
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM notifications WHERE kind IN ('video_revision_editor', 'video_revision_requested')").first<number>("n"), 2, "one set of notices");
  });
});

test("plan 0096 fix 2: the activity row counts the first clips a revision added, and not seeded clips made at the same moment", async () => {
  await run(async database => {
    const pia = await player(database, "pia");
    await signedIn(database, "carla", "staff", ["highlight_editors"]); await signedIn(database, "ada", "admin");
    assert.equal((await send(pia, { photos: LINK_PHOTOS, clips: [{ url: "https://youtu.be/abc", title: "Goal", timestamps: "0:00 - 2:00", linkKind: "full", durationSeconds: 5400 }] })).status, 200);
    await database.prepare("UPDATE player_videos SET status = 'player_review', assigned_editor_id = 'carla'").run();
    await database.prepare("DELETE FROM player_video_files WHERE kind = 'clip'").run();
    const id = (await database.prepare("SELECT id FROM player_videos").first<string>("id"))!;
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM player_video_files WHERE kind = 'clip'").first<number>("n"), 0, "no clips before");
    const now = new Date(Date.now() + 1000).toISOString();
    // A legacy clip with the decision's own timestamp is not one this request added.
    await database.prepare("INSERT INTO player_video_files (id, video_id, kind, url, created_at) VALUES ('legacy', ?, 'clip', 'https://example.com/l.mp4', ?)").bind(id, now).run();
    await decidePlayerVideo(database, (await database.prepare("SELECT ghl_contact_id FROM player_videos").first<string>("ghl_contact_id"))!, { kind: "player", id: "pia" },
      { decision: "revise", note: "Add", clips: [{ url: "https://youtu.be/one", title: "One", linkKind: "single", fileKey: null }] }, now);
    assert.equal((await listVideoActivity(database, id, { kind: "admin", id: "ada" }))[0]!.text, "Player asked for changes, added 1 clip");
  });
});

test("issue #365: the CV photo is photo 1 of the footage: copied once into the player's own folder, counted as an uploaded photo, never another player's", async () => {
  await run(async database => {
    const files = (globalThis as unknown as Record<symbol, { env: { PORTAL_FILES: R2Bucket } }>)[CONTEXT].env.PORTAL_FILES;
    const pia = await player(database, "pia"), olu = await player(database, "olu");
    const take = (cookie: string, origin = ORIGIN) => cvPhoto(new Request(`${ORIGIN}/api/player/video/cv-photo`, { method: "POST", headers: { host: "portal.test", origin, ...(cookie ? { cookie } : {}) } }));
    assert.equal((await take(pia)).status, 404, "no CV answers yet: nothing to reuse");
    assert.equal((await take(pia, "https://evil.test")).status, 403);
    assert.equal((await take("")).status, 401);
    // The draft's photo is used before the CV is sent (issue #366 opens footage early); the submitted one wins once there is one.
    const draftPhoto = "0123456789abcdef0123456789abcdef.png", sentPhoto = "fedcba9876543210fedcba9876543210.png";
    const answers = (photoFileId: string | null) => JSON.stringify({ ...emptyCvAnswers(), photoFileId });
    await files.put(`cvs/c-pia/answers-photo-${draftPhoto}`, PNG, { httpMetadata: { contentType: "image/png" } });
    await database.prepare("INSERT INTO player_cv_answers(contact_id, answers, revision, updated_at) VALUES ('c-pia', ?, 1, '2026-12-01')").bind(answers(draftPhoto)).run();
    const first = await take(pia);
    assert.equal(first.status, 200);
    const photo = await first.json() as { id: string; url: string; kind: string };
    assert.deepEqual(photo, { id: draftPhoto, url: `/api/player/video/files/${draftPhoto}`, kind: "photo" });
    const copy = await files.get(`videos/c-pia/${draftPhoto}`);
    assert.deepEqual(new Uint8Array(await copy!.arrayBuffer()), PNG, "the same image, in the footage folder");
    assert.equal(copy!.httpMetadata?.contentType, "image/png");
    assert.ok(await files.head(`cvs/c-pia/answers-photo-${draftPhoto}`), "the CV photo itself stays");
    assert.deepEqual(await (await take(pia)).json(), photo, "opening the form again reuses the same copy");
    assert.equal((await take(olu)).status, 404, "another player never gets Pia's photo");
    assert.equal((await open(pia, photo.id)).status, 200, "it opens like any upload");

    await files.put(`cvs/c-pia/answers-photo-${sentPhoto}`, PNG, { httpMetadata: { contentType: "image/png" } });
    await database.prepare("UPDATE player_cv_answers SET submitted_answers = ? WHERE contact_id = 'c-pia'").bind(answers(sentPhoto)).run();
    assert.equal((await (await take(pia)).json() as { id: string }).id, sentPhoto, "the submitted CV photo wins");

    // It counts toward the 2-photo minimum as an uploaded photo, and is stored with its R2 key.
    const clip = await uploaded(pia, MP4, "video/mp4");
    const sent = await send(pia, { photos: [photo.url, LINK_PHOTOS[0]], clips: [{ url: clip.url, title: "Goal", timestamps: "0:05 - 0:10 Goal", durationSeconds: 120 }], clipNote: "" });
    assert.equal(sent.status, 200);
    const rows = (await database.prepare("SELECT url, file_key FROM player_video_files WHERE kind = 'photo' ORDER BY rowid").all()).results;
    assert.deepEqual(rows, [{ url: photo.url, file_key: `videos/c-pia/${draftPhoto}` }, { url: LINK_PHOTOS[0], file_key: null }]);
  });
});

test("issue #367: uploaded files count their full length, and a mix of uploads and link times is added up: 1:59 is refused and 2:00 accepted, on the server", async () => {
  await run(async database => {
    const pia = await player(database, "pia"), olu = await player(database, "olu");
    const clip = await uploaded(pia, MP4, "video/mp4"), other = await uploaded(pia, MP4, "video/mp4");
    const upload = (url: string, durationSeconds: number) => ({ url, title: "Match", timestamps: "0:05 - 0:10 Goal", durationSeconds });
    const body = (clips: unknown[]) => ({ photos: LINK_PHOTOS, clips, clipNote: "" });
    const short = await send(pia, body([upload(clip.url, 60), upload(other.url, 59)]));
    assert.equal(short.status, 400, "1:59 of uploads");
    assert.match(await errorOf(short), /Your clips add up to 1:59\./);
    assert.equal((await send(pia, body([upload(clip.url, 59.9), upload(other.url, 60)]))).status, 400, "a part second never rounds up");
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM player_videos").first<number>("n"), 0, "nothing stored on a refusal");
    assert.equal((await send(pia, body([upload(clip.url, 60), upload(other.url, 60)]))).status, 200, "2:00 of uploads");

    // A mix: an upload's own length plus a link's ranges. The upload's timestamps never add to it.
    const mine = await uploaded(olu, MP4, "video/mp4"), link = (timestamps: string) => ({ url: "https://youtu.be/abc", title: "Second half", timestamps, linkKind: "full", durationSeconds: 5400 });
    assert.equal((await send(olu, body([upload(mine.url, 90), link("0:00 - 0:29")]))).status, 400, "1:30 + 0:29 = 1:59");
    assert.equal((await send(olu, body([upload(mine.url, 90), link("0:00 - 0:30")]))).status, 200, "1:30 + 0:30 = 2:00");
  });
});
