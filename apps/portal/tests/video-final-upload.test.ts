import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createAccountAuth } from "../src/server/account-auth";
import { resetFieldCache } from "../src/server/ghl";
import { hashPassword } from "../src/server/password";
import { GET as openFile } from "../src/app/api/player/video/files/[id]/route";
import { POST as startUpload } from "../src/app/api/videos/[id]/files/route";
import { DELETE as cancelUpload } from "../src/app/api/videos/[id]/files/[fileId]/route";
import { PUT as putPart } from "../src/app/api/videos/[id]/files/[fileId]/parts/[n]/route";
import { POST as completeUpload } from "../src/app/api/videos/[id]/files/[fileId]/complete/route";
import { POST as final } from "../src/app/api/videos/[id]/final/route";
import { POST as check } from "../src/app/api/videos/[id]/check/route";
import { POST as decide } from "../src/app/api/player/video/decision/route";
import { GET as playerCard } from "../src/app/api/player/video/route";
import { PlayerVideoDetail } from "../src/components/player-video-board";
import type { PlayerVideoCardData } from "../src/lib/video";
import { PUT as putItem, DELETE as deleteItem } from "../src/app/api/videos/[id]/items/[item]/route";
import { PART_BYTES, editRefusal, editType, zipMatches } from "../src/lib/video-files";
import type { EditKind } from "../src/lib/video-files";
import { PART_TRIES, UPLOAD_CANCELLED, uploadInParts } from "../src/lib/chunked-upload";
import { canUseNotifications } from "../src/server/notifications";
import { listAdminVideos, listEditingVideos, readPlayerVideo } from "../src/server/videos";
import { playerActivity } from "../src/server/activity-log";
import { carryOverPasswords, openPortalDb } from "./portal-db";

// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

/*
 * Plan 0094 and issue #699: the editor's five items (final video, CapCut zip, IG Reel, IG Thumbnail, YouTube Cover), sent in parts through R2 multipart, saved one by one, sent for final check together, and who may open them. Real route handlers,
 * real session cookies, a local D1 and R2 (wrangler's simulator, which does multipart); GHL is a stub as in player-video-upload.test.ts.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9", PASSWORD = "player-video-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");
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
  contacts[`c-${id}`] = { id: `c-${id}`, type: "customer", contactName: `Player ${id}`, email: `${id}@example.test`, tags: [], customFields: [{ id: "cv", value: fields.cv ?? "" }, { id: "video", value: fields.video ?? "" }] };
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
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const errorOf = async (response: Response) => (await response.json() as { error: string }).error;

const MP4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, 1, 2, 3, 4]);
const ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 20, 0, 0, 0, 8, 0, 1, 2, 3, 4, 5, 6]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3, 4]);
const bucket = () => (globalThis as unknown as Record<symbol, { env: { PORTAL_FILES: R2Bucket } }>)[CONTEXT].env.PORTAL_FILES;
const fileParams = (id: string, fileId: string, n?: string) => ({ params: Promise.resolve({ id, fileId, n: n ?? "1" }) });

const begin = (cookie: string, video: string, kind: string, body: unknown, origin = ORIGIN) => startUpload(request(`/api/videos/${video}/files?kind=${kind}`, { method: "POST", cookie, body, origin }), params(video));
/** `kind` names the item for the steps after the start; without it the server reads it from the file's extension (the first item that takes it), as a browser of an older release did. */
const kindQuery = (kind?: string) => (kind ? `&kind=${kind}` : "");
function part(cookie: string, video: string, fileId: string, n: number, uploadId: string, bytes: Uint8Array, length = String(bytes.byteLength), kind?: string) {
  const headers: Record<string, string> = { host: "portal.test", origin: ORIGIN, "content-type": "application/octet-stream", "content-length": length };
  if (cookie) headers.cookie = cookie;
  return putPart(new Request(`${ORIGIN}/api/videos/${video}/files/${fileId}/parts/${n}?uploadId=${encodeURIComponent(uploadId)}${kindQuery(kind)}`, { method: "PUT", headers, body: bytes }), fileParams(video, fileId, String(n)));
}
const complete = (cookie: string, video: string, fileId: string, body: unknown, kind?: string) => completeUpload(request(`/api/videos/${video}/files/${fileId}/complete${kind ? `?kind=${kind}` : ""}`, { method: "POST", cookie, body }), fileParams(video, fileId));
const cancel = (cookie: string, video: string, fileId: string, uploadId: string, kind?: string) => cancelUpload(request(`/api/videos/${video}/files/${fileId}?uploadId=${encodeURIComponent(uploadId)}${kindQuery(kind)}`, { method: "DELETE", cookie }), fileParams(video, fileId));
/** The whole flow through the routes for a small file (one part). */
const SAMPLE: Record<EditKind, { bytes: Uint8Array; name: string }> = {
  final: { bytes: MP4, name: "final.mp4" }, capcut: { bytes: ZIP, name: "project.zip" }, ig_reel: { bytes: MP4, name: "reel.mov" }, ig_thumbnail: { bytes: PNG, name: "thumb.png" }, yt_cover: { bytes: PNG, name: "cover.png" },
};
async function uploadEdit(cookie: string, video: string, kind: EditKind, bytes: Uint8Array = SAMPLE[kind].bytes, name = SAMPLE[kind].name) {
  const started = await begin(cookie, video, kind, { size: bytes.byteLength, name });
  assert.equal(started.status, 200, `start ${kind}`);
  const { id, uploadId, partSize } = await started.json() as { id: string; uploadId: string; partSize: number };
  assert.equal(partSize, PART_BYTES);
  const sent = await part(cookie, video, id, 1, uploadId, bytes, String(bytes.byteLength), kind);
  assert.equal(sent.status, 200, `part of ${kind}`);
  const done = await complete(cookie, video, id, { uploadId, size: bytes.byteLength, parts: [await sent.json()] }, kind);
  assert.equal(done.status, 200, `complete ${kind}`);
  return await done.json() as { id: string; url: string; kind: string };
}
const saveItem = (cookie: string, video: string, item: string, url: string, origin = ORIGIN) => putItem(request(`/api/videos/${video}/items/${item}`, { method: "PUT", cookie, body: { url }, origin }), { params: Promise.resolve({ id: video, item }) });
const removeItem = (cookie: string, video: string, item: string) => deleteItem(request(`/api/videos/${video}/items/${item}`, { method: "DELETE", cookie }), { params: Promise.resolve({ id: video, item }) });
/** Uploads a file for the item and saves it as the item, through the routes. */
async function addItem(cookie: string, video: string, item: EditKind) {
  const file = await uploadEdit(cookie, video, item);
  assert.equal((await saveItem(cookie, video, item, file.url)).status, 200, `save ${item}`);
  return file;
}
const sendFinal = (cookie: string, video: string, body: unknown) => final(request(`/api/videos/${video}/final`, { method: "POST", cookie, body }), params(video));
const open = (cookie: string, id: string, headers: Record<string, string> = {}, query = "") => openFile(new Request(`${ORIGIN}/api/player/video/files/${id}${query}`, { headers: { host: "portal.test", ...(cookie ? { cookie } : {}), ...headers } }), params(id));
async function seedVideo(database: D1Database, id: string, contactId: string, status: string, editorId: string | null) {
  await database.prepare("INSERT INTO player_videos(id,ghl_contact_id,player_name,status,assigned_editor_id,on_screen_label,clip_note,created_at,updated_at) VALUES (?,?,?,?,?,'','','2026-11-01T00:00:00.000Z','2026-11-01T00:00:00.000Z')")
    .bind(id, contactId, `Player ${id}`, status, editorId).run();
}
const statusOf = async (database: D1Database, id: string) => (await database.prepare("SELECT status FROM player_videos WHERE id = ?").bind(id).first<{ status: string }>())?.status;
const rows = async (database: D1Database, id: string, kind: string) => (await database.prepare("SELECT url, file_key FROM player_video_files WHERE video_id = ? AND kind = ?").bind(id, kind).all<{ url: string; file_key: string | null }>()).results;
const namesOf = async (database: D1Database, id: string, kind: string) => (await database.prepare("SELECT file_name FROM player_video_files WHERE video_id = ? AND kind = ? ORDER BY rowid").bind(id, kind).all<{ file_name: string | null }>()).results.map(row => row.file_name);

test("types and signatures: video items are MP4 or MOV (WebM no longer for a new final), a CapCut item a zip starting PK 03 04, thumbnails and covers PNG or JPG", () => {
  assert.equal(editType("final", "Final.MP4")?.ext, "mp4");
  assert.equal(editType("final", "cut.mov")?.ext, "mov");
  assert.equal(editType("final", "cut.webm"), undefined, "issue #699: WebM is not accepted for a new final video");
  assert.equal(editType("final", "project.zip"), undefined);
  assert.equal(editType("capcut", "project.zip")?.mime, "application/zip");
  assert.equal(editType("capcut", "final.mp4"), undefined);
  assert.equal(editType("ig_reel", "reel.mov")?.mime, "video/quicktime");
  assert.deepEqual([editType("ig_thumbnail", "a.PNG")?.ext, editType("yt_cover", "a.jpeg")?.ext, editType("yt_cover", "a.webp"), editType("ig_thumbnail", "a.mp4")], ["png", "jpg", undefined, undefined]);
  assert.ok(zipMatches(ZIP) && !zipMatches(MP4));
});

test("the refusal words and limits of each item, the same in the browser and on the server (issue #699)", () => {
  const GB = 1024 ** 3, MB = 1024 ** 2;
  assert.deepEqual(editRefusal("final", { name: "a.mp4", size: 2 * GB }), null);
  assert.deepEqual(editRefusal("final", { name: "a.mp4", size: 2 * GB + 1 }), { status: 413, message: "Choose a final video up to 2 GB." });
  assert.equal(editRefusal("capcut", { name: "a.zip", size: 500 * MB + 1 })?.message, "Choose a CapCut ZIP file up to 500 MB.");
  assert.equal(editRefusal("ig_reel", { name: "a.mp4", size: GB + 1 })?.message, "Choose an IG Reel up to 1 GB.");
  assert.equal(editRefusal("ig_thumbnail", { name: "a.png", size: 20 * MB + 1 })?.message, "Choose an IG Thumbnail up to 20 MB.");
  assert.equal(editRefusal("yt_cover", { name: "a.jpg", size: 20 * MB + 1 })?.message, "Choose a YouTube Cover up to 20 MB.");
  assert.deepEqual(editRefusal("final", { name: "a.webm", size: 1 }), { status: 415, message: "Choose an MP4 or MOV video. WebM is not accepted for a new final video." });
  assert.equal(editRefusal("ig_thumbnail", { name: "a.mp4", size: 1 })?.status, 415);
});

test("upload permissions: the assigned editor and an admin may start, send, finish and cancel; another editor, a player and a signed-out user may not (acceptance 4)", async () => {
  await run(async database => {
    const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]), dan = await signedIn(database, "dan", "staff", ["highlight_editors"]);
    const boss = await signedIn(database, "boss", "admin"), pia = await player(database, "pia");
    await seedVideo(database, "v", "c-pia", "editing", "carla");
    const body = { size: MP4.byteLength, name: "final.mp4" };
    assert.equal((await begin("", "v", "final", body)).status, 401, "signed out");
    assert.equal((await begin(pia, "v", "final", body)).status, 403, "a player");
    assert.equal((await begin(dan, "v", "final", body)).status, 404, "another editor");
    assert.equal((await begin(carla, "v", "final", body, "https://evil.test")).status, 403, "another origin");
    assert.equal((await begin(carla, "missing", "final", body)).status, 404);
    const { id, uploadId } = await (await begin(carla, "v", "final", body)).json() as { id: string; uploadId: string };
    assert.match(id, /^[0-9a-f]{32}\.mp4$/);
    for (const cookie of ["", pia, dan]) {
      assert.notEqual((await part(cookie, "v", id, 1, uploadId, MP4)).status, 200, "no part from anyone else");
      assert.notEqual((await complete(cookie, "v", id, { uploadId, size: MP4.byteLength, parts: [{ partNumber: 1, etag: "x" }] })).status, 200);
      assert.notEqual((await cancel(cookie, "v", id, uploadId)).status, 200);
    }
    assert.equal((await part(dan, "v", id, 1, uploadId, MP4)).status, 404);
    assert.equal((await part(pia, "v", id, 1, uploadId, MP4)).status, 403);
    const admin = await uploadEdit(boss, "v", "capcut", ZIP);
    assert.equal(admin.kind, "capcut");
    assert.ok(await bucket().head(`videos/c-pia/edits/${admin.id}`), "stored under edits/");
    await database.prepare("UPDATE player_videos SET status = 'ready_for_editing' WHERE id = 'v'").run();
    assert.equal((await begin(carla, "v", "final", body)).status, 409, "not before editing starts");
  });
});

test("type and size: wrong type 415, over the limit 413, bad part 1 415 and aborted, completed size mismatch 413 and deleted (acceptance 3)", async () => {
  await run(async database => {
    const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]);
    await seedVideo(database, "v", "c-x", "revision", "carla");
    const refused = async (kind: string, body: unknown, status: number, words: RegExp) => { const response = await begin(carla, "v", kind, body); assert.equal(response.status, status); assert.match(await errorOf(response), words); };
    await refused("final", { size: 10, name: "notes.txt" }, 415, /MP4 or MOV video/);
    await refused("final", { size: 10, name: "clip.webm" }, 415, /WebM is not accepted for a new final video/);
    await refused("capcut", { size: 10, name: "final.mp4" }, 415, /ZIP/);
    await refused("ig_reel", { size: 10, name: "reel.png" }, 415, /MP4 or MOV/);
    await refused("ig_thumbnail", { size: 10, name: "thumb.mp4" }, 415, /PNG or JPG/);
    await refused("yt_cover", { size: 10, name: "cover.gif" }, 415, /PNG or JPG/);
    await refused("final", { size: 2 * 1024 ** 3 + 1, name: "big.mp4" }, 413, /up to 2 GB/);
    await refused("capcut", { size: 500 * 1024 ** 2 + 1, name: "big.zip" }, 413, /up to 500 MB/);
    await refused("ig_reel", { size: 1024 ** 3 + 1, name: "big.mov" }, 413, /Choose an IG Reel up to 1 GB/);
    await refused("ig_thumbnail", { size: 20 * 1024 ** 2 + 1, name: "big.png" }, 413, /Choose an IG Thumbnail up to 20 MB/);
    await refused("yt_cover", { size: 20 * 1024 ** 2 + 1, name: "big.jpg" }, 413, /Choose a YouTube Cover up to 20 MB/);
    await refused("other", { size: 10, name: "a.mp4" }, 400, /Choose which item/);

    const bad = await (await begin(carla, "v", "final", { size: PNG.byteLength, name: "final.mp4" })).json() as { id: string; uploadId: string };
    const badPart = await part(carla, "v", bad.id, 1, bad.uploadId, PNG, undefined, "final");
    assert.equal(badPart.status, 415, "a picture named .mp4");
    assert.match(await errorOf(badPart), /does not match its type/);
    assert.equal((await part(carla, "v", bad.id, 1, bad.uploadId, MP4, undefined, "final")).status, 400, "the upload was aborted");
    const zip = await (await begin(carla, "v", "capcut", { size: MP4.byteLength, name: "p.zip" })).json() as { id: string; uploadId: string };
    assert.equal((await part(carla, "v", zip.id, 1, zip.uploadId, MP4, undefined, "capcut")).status, 415, "a video named .zip");
    const thumb = await (await begin(carla, "v", "ig_thumbnail", { size: MP4.byteLength, name: "t.png" })).json() as { id: string; uploadId: string };
    assert.equal((await part(carla, "v", thumb.id, 1, thumb.uploadId, MP4, undefined, "ig_thumbnail")).status, 415, "a video named .png");
    const reel = await (await begin(carla, "v", "ig_reel", { size: PNG.byteLength, name: "r.mp4" })).json() as { id: string; uploadId: string };
    assert.equal((await part(carla, "v", reel.id, 1, reel.uploadId, PNG, undefined, "ig_reel")).status, 415, "a picture named .mp4 as the reel");

    const big = await (await begin(carla, "v", "final", { size: MP4.byteLength, name: "f.mp4" })).json() as { id: string; uploadId: string };
    assert.equal((await part(carla, "v", big.id, 1, big.uploadId, MP4, String(PART_BYTES + 1), "final")).status, 413, "a part over 50 MB, refused before reading");
    assert.equal((await part(carla, "v", big.id, 99, big.uploadId, MP4, undefined, "final")).status, 400, "more parts than 2 GB needs");
    const small = await (await begin(carla, "v", "ig_thumbnail", { size: PNG.byteLength, name: "t.png" })).json() as { id: string; uploadId: string };
    assert.equal((await part(carla, "v", small.id, 2, small.uploadId, PNG, undefined, "ig_thumbnail")).status, 400, "a 20 MB item takes one part, not two");

    const liar = await (await begin(carla, "v", "final", { size: MP4.byteLength, name: "f.mp4" })).json() as { id: string; uploadId: string };
    const sent = await (await part(carla, "v", liar.id, 1, liar.uploadId, MP4, undefined, "final")).json();
    const mismatch = await complete(carla, "v", liar.id, { uploadId: liar.uploadId, size: MP4.byteLength + 5, parts: [sent] }, "final");
    assert.equal(mismatch.status, 413, "the stored size is not the declared one");
    assert.equal(await bucket().head(`videos/c-x/edits/${liar.id}`), null, "and it is deleted");
  });
});

test("cancel aborts the upload: nothing is stored and it cannot be finished (acceptance 3a)", async () => {
  await run(async database => {
    const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]);
    await seedVideo(database, "v", "c-x", "editing", "carla");
    const { id, uploadId } = await (await begin(carla, "v", "final", { size: MP4.byteLength, name: "f.mp4" })).json() as { id: string; uploadId: string };
    const sent = await (await part(carla, "v", id, 1, uploadId, MP4)).json();
    assert.equal((await cancel(carla, "v", id, uploadId)).status, 200);
    assert.equal((await complete(carla, "v", id, { uploadId, size: MP4.byteLength, parts: [sent] })).status, 400);
    assert.equal(await bucket().head(`videos/c-x/edits/${id}`), null);
  });
});

test("one stored file per item: a file another item or video uses is refused and never deleted through it; an item save is logged as a deliverable update, not a status move (issue #699 review)", async () => {
  await run(async database => {
    const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]);
    await player(database, "pia");
    await seedVideo(database, "old", "c-pia", "editing", "carla");
    const earlier = await uploadEdit(carla, "old", "final");
    assert.equal((await saveItem(carla, "old", "final", earlier.url)).status, 200);
    await database.prepare("UPDATE player_videos SET status = 'done' WHERE id = 'old'").run();
    await seedVideo(database, "v", "c-pia", "editing", "carla");
    const final = await uploadEdit(carla, "v", "final");
    assert.equal((await saveItem(carla, "v", "final", final.url)).status, 200);
    const reused = await saveItem(carla, "v", "ig_reel", final.url);
    assert.equal(reused.status, 409, "the final video's file is not also the IG Reel");
    assert.match(await errorOf(reused), /already used by another item/);
    assert.equal((await saveItem(carla, "v", "final", earlier.url)).status, 409, "nor the player's finished video's final");
    assert.equal((await saveItem(carla, "v", "final", final.url)).status, 200, "saving the same file on its own item again is fine");
    for (const file of [final, earlier]) assert.ok(await bucket().head(`videos/c-pia/edits/${file.id}`), "no file was deleted through another item");
    assert.deepEqual((await rows(database, "v", "final")).map(row => row.file_key), [`videos/c-pia/edits/${final.id}`]);
    assert.deepEqual((await rows(database, "old", "final")).map(row => row.file_key), [`videos/c-pia/edits/${earlier.id}`]);

    const titles = (await playerActivity(database, "c-pia")).filter(entry => entry.type === "video").map(entry => entry.title);
    assert.ok(titles.includes("Video deliverable updated"), "an item save reads as a deliverable update");
    assert.ok(!titles.some(title => /^Video moved to/.test(title)), "and never as a move to Editing");
  });
});

test("one item at a time: saved by its own route, replaced in place, removed with its file; refused for a link where only a file will do; Editing and Revision only (issue #699)", async () => {
  await run(async database => {
    const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]), dan = await signedIn(database, "dan", "staff", ["highlight_editors"]), pia = await player(database, "pia");
    await seedVideo(database, "v", "c-pia", "editing", "carla");
    await database.prepare("UPDATE player_videos SET player_name = ? WHERE id = 'v'").bind("Zaire Wharton").run();
    const reel = await uploadEdit(carla, "v", "ig_reel");
    assert.equal((await saveItem(carla, "v", "ig_reel", reel.url)).status, 200);
    assert.deepEqual(await rows(database, "v", "ig_reel"), [{ url: reel.url, file_key: `videos/c-pia/edits/${reel.id}` }]);
    assert.deepEqual(await namesOf(database, "v", "ig_reel"), ["Zaire Wharton_IG Reel_Rev1.mov"], "<Player>_<Item>_Rev<n>.<ext>");
    assert.equal((await database.prepare("SELECT count(*) n FROM player_video_events WHERE video_id = 'v' AND note LIKE 'IG Reel added%'").first<{ n: number }>())?.n, 1, "the activity log says so");
    assert.equal(await statusOf(database, "v"), "editing", "saving an item moves nothing");

    const again = await uploadEdit(carla, "v", "ig_reel", MP4, "second.mov");
    assert.equal((await saveItem(carla, "v", "ig_reel", again.url)).status, 200);
    assert.deepEqual((await rows(database, "v", "ig_reel")).map(row => row.url), [again.url], "one row per item");
    assert.equal(await bucket().head(`videos/c-pia/edits/${reel.id}`), null, "the replaced file is deleted");
    assert.ok(await bucket().head(`videos/c-pia/edits/${again.id}`));

    for (const item of ["ig_reel", "ig_thumbnail", "yt_cover"]) {
      const response = await saveItem(carla, "v", item, "https://example.com/file");
      assert.equal(response.status, 400, `${item}: a link is refused`);
      assert.match(await errorOf(response), /must be an uploaded file, not a link/);
    }
    assert.equal((await saveItem(carla, "v", "final", "https://example.com/final.mp4")).status, 200, "the final video may be a link");
    assert.equal((await saveItem(carla, "v", "capcut", "https://www.capcut.com/s/abc")).status, 200, "and so may CapCut");
    assert.equal((await saveItem(carla, "v", "ig_thumbnail", reel.url)).status, 400, "an MP4 is not a thumbnail");
    assert.equal((await saveItem(carla, "v", "capcut", again.url)).status, 400, "a video is not a CapCut zip");
    assert.equal((await saveItem(carla, "v", "other", "https://example.com/x")).status, 404, "no such item");
    const thumb = await uploadEdit(carla, "v", "ig_thumbnail");
    assert.equal((await saveItem(carla, "v", "yt_cover", thumb.url)).status, 200, "the same PNG may be a cover (its type fits)");

    assert.equal((await saveItem(dan, "v", "final", "https://example.com/d")).status, 404, "another editor");
    assert.equal((await saveItem(pia, "v", "final", "https://example.com/d")).status, 403, "a player");
    assert.equal((await saveItem("", "v", "final", "https://example.com/d")).status, 401, "signed out");
    assert.equal((await saveItem(carla, "v", "final", "https://example.com/d", "https://evil.test")).status, 403, "another origin");
    assert.equal((await removeItem(dan, "v", "ig_reel")).status, 404);

    assert.equal((await removeItem(carla, "v", "ig_reel")).status, 200);
    assert.deepEqual(await rows(database, "v", "ig_reel"), [], "the row is gone, so the item is Pending again");
    assert.equal(await bucket().head(`videos/c-pia/edits/${again.id}`), null, "and its file is deleted");
    assert.equal((await removeItem(carla, "v", "ig_reel")).status, 200, "removing what is not there is a no-op");
    assert.equal((await removeItem(carla, "v", "final")).status, 200);
    assert.deepEqual(await rows(database, "v", "final"), [], "a link is just cleared");

    for (const status of ["ready_for_editing", "final_review", "player_review", "done"]) {
      await database.prepare("UPDATE player_videos SET status = ? WHERE id = 'v'").bind(status).run();
      assert.equal((await saveItem(carla, "v", "final", "https://example.com/late")).status, 409, `save in ${status}`);
      assert.equal((await removeItem(carla, "v", "capcut")).status, 409, `remove in ${status}`);
    }
    assert.equal((await rows(database, "v", "capcut")).length, 1, "nothing was removed outside Editing and Revision");
    await database.prepare("UPDATE player_videos SET status = 'revision', revision_count = 1 WHERE id = 'v'").run();
    const second = await uploadEdit(carla, "v", "ig_reel");
    assert.equal((await saveItem(carla, "v", "ig_reel", second.url)).status, 200, "Revision takes items too");
    assert.deepEqual(await namesOf(database, "v", "ig_reel"), ["Zaire Wharton_IG Reel_Rev2.mov"], "n is the revision round");
  });
});

test("send for final check needs all 5 items: 409 with the missing names until they are there, in one batch with the move; a revision needs a new final video (issue #699)", async () => {
  await run(async database => {
    const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]);
    await seedVideo(database, "v", "c-pia", "editing", "carla");
    const refusal = async (body: unknown = {}) => { const response = await sendFinal(carla, "v", body); assert.equal(response.status, 409); return errorOf(response); };
    assert.equal(await refusal(), "Add the Final video, CapCut, IG Reel, IG Thumbnail and YouTube Cover before sending for final check.");
    await addItem(carla, "v", "ig_reel");
    assert.equal(await refusal(), "Add the Final video, CapCut, IG Thumbnail and YouTube Cover before sending for final check.");
    await addItem(carla, "v", "ig_thumbnail"); await addItem(carla, "v", "yt_cover");
    assert.equal(await refusal({ finalUrl: "https://example.com/final.mp4" }), "Add the CapCut before sending for final check.", "a final video in the body counts, CapCut does not appear there");
    assert.equal(await statusOf(database, "v"), "editing");
    assert.deepEqual(await rows(database, "v", "final"), [], "a refused send saved nothing");
    const events = (await database.prepare("SELECT count(*) n FROM player_video_events WHERE video_id = 'v' AND to_status = 'final_review'").first<{ n: number }>())?.n;
    assert.equal(events, 0);

    await addItem(carla, "v", "final"); await addItem(carla, "v", "capcut");
    assert.equal((await sendFinal(carla, "v", {})).status, 200, "all 5 attached: an empty body sends them");
    assert.equal(await statusOf(database, "v"), "final_review");
    assert.equal((await sendFinal(carla, "v", {})).status, 409, "not twice");

    // The admin returns it for a revision: the other four stay, the final video of the round before does not count.
    await database.prepare("UPDATE player_videos SET status = 'revision', revision_count = 1 WHERE id = 'v'").run();
    assert.equal(await refusal(), "Add the revised final video before sending for final check.");
    const second = await addItem(carla, "v", "final");
    assert.equal((await sendFinal(carla, "v", {})).status, 200);
    assert.deepEqual((await rows(database, "v", "final")).map(row => row.url), [second.url]);
    assert.equal((await rows(database, "v", "ig_reel")).length, 1, "the items of the round before stay");
    assert.ok((await namesOf(database, "v", "final"))[0]?.endsWith("_Final video_Rev2.mp4"));
  });
});

test("the final form: uploads are linked with their key, a CapCut item alone replaces the one before without a move, and replaced files leave the bucket (acceptance 1, 2)", async () => {
  await run(async database => {
    const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]);
    await seedVideo(database, "v", "c-pia", "editing", "carla");
    await seedVideo(database, "w", "c-olu", "editing", "carla");
    for (const item of ["ig_reel", "ig_thumbnail", "yt_cover"] as const) await addItem(carla, "v", item);
    const video = await uploadEdit(carla, "v", "final"), zip = await uploadEdit(carla, "v", "capcut");
    const without = await sendFinal(carla, "v", { finalUrl: video.url });
    assert.equal(without.status, 409);
    assert.equal(await errorOf(without), "Add the CapCut before sending for final check.");
    assert.equal(await statusOf(database, "v"), "editing");
    assert.equal((await sendFinal(carla, "v", { finalUrl: video.url, capcutUrl: video.url })).status, 400, "a video is not a CapCut zip");
    const othersFile = await uploadEdit(carla, "w", "final");
    const foreign = await sendFinal(carla, "v", { finalUrl: othersFile.url, capcutUrl: zip.url });
    assert.equal(foreign.status, 400, "another video's upload is not found here");
    assert.match(await errorOf(foreign), /could not be found/);

    assert.equal((await sendFinal(carla, "v", { finalUrl: video.url, capcutUrl: zip.url })).status, 200);
    assert.equal(await statusOf(database, "v"), "final_review");
    assert.deepEqual(await rows(database, "v", "final"), [{ url: video.url, file_key: `videos/c-pia/edits/${video.id}` }]);
    assert.deepEqual(await rows(database, "v", "capcut"), [{ url: zip.url, file_key: `videos/c-pia/edits/${zip.id}` }]);

    await database.prepare("UPDATE player_videos SET status = 'revision', revision_count = 1 WHERE id = 'v'").run();
    const second = await uploadEdit(carla, "v", "final");
    assert.equal((await sendFinal(carla, "v", { finalUrl: second.url })).status, 200, "a revision keeps the CapCut item it has");
    assert.deepEqual((await rows(database, "v", "final")).map(row => row.url), [second.url], "one final per video");
    assert.equal(await bucket().head(`videos/c-pia/edits/${video.id}`), null, "the replaced final is deleted");
    assert.equal((await rows(database, "v", "capcut")).length, 1);

    await database.prepare("UPDATE player_videos SET status = 'revision' WHERE id = 'v'").run();
    assert.equal((await sendFinal(carla, "v", { finalUrl: "https://example.com/final.mp4", capcutUrl: "https://www.capcut.com/s/abc" })).status, 200, "links still work");
    assert.deepEqual((await rows(database, "v", "capcut")).map(row => row.url), ["https://www.capcut.com/s/abc"], "a new CapCut item replaces the old one");
    assert.equal(await bucket().head(`videos/c-pia/edits/${zip.id}`), null, "the replaced zip is deleted");
    assert.equal(await bucket().head(`videos/c-pia/edits/${second.id}`), null);
  });
});

test("who opens the files: the player gets every item but CapCut from Player Review on, each saved under its own name; editors and admins as before; nobody opens an unlinked upload (issues #699 and #760, acceptance 4, 6, 7, 8, 12)", async () => {
  await run(async database => {
    const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]), dan = await signedIn(database, "dan", "staff", ["highlight_editors"]);
    const boss = await signedIn(database, "boss", "admin"), second = await signedIn(database, "second", "admin"), pia = await player(database, "pia"), olu = await player(database, "olu");
    await seedVideo(database, "v", "c-pia", "editing", "carla");
    const reel = await addItem(carla, "v", "ig_reel"), thumb = await addItem(carla, "v", "ig_thumbnail"), cover = await addItem(carla, "v", "yt_cover");
    const video = await uploadEdit(carla, "v", "final", MP4), zip = await uploadEdit(carla, "v", "capcut", ZIP);
    const items = [video, zip, reel, thumb, cover];
    for (const file of [video, zip]) assert.equal((await open(boss, file.id)).status, 404, "an unlinked upload is not served to anyone");
    assert.equal((await sendFinal(carla, "v", { finalUrl: video.url, capcutUrl: zip.url })).status, 200);

    for (const file of items) assert.equal((await open(pia, file.id)).status, 404, "not during Final check");
    for (const cookie of [boss, carla]) {
      const playable = await open(cookie, video.id);
      assert.equal(playable.status, 200);
      assert.equal(playable.headers.get("content-disposition"), "inline");
      assert.equal(playable.headers.get("cache-control"), "private, no-store");
      const download = await open(cookie, zip.id);
      assert.equal(download.status, 200);
      assert.equal(download.headers.get("content-type"), "application/zip");
      assert.match(download.headers.get("content-disposition") ?? "", /^attachment/);
      assert.equal(download.headers.get("x-content-type-options"), "nosniff");
      for (const file of [reel, thumb, cover]) assert.equal((await open(cookie, file.id)).status, 200);
    }
    for (const cookie of [dan, "", olu]) for (const file of items) assert.equal((await open(cookie, file.id)).status, 404);

    assert.equal((await check(request("/api/videos/v/check", { method: "POST", cookie: second, body: { decision: "pass" } }), params("v"))).status, 200);
    const played = await open(pia, video.id);
    assert.equal(played.status, 200, "after the check the player plays it");
    assert.deepEqual(new Uint8Array(await played.arrayBuffer()), MP4);
    const ranged = await open(pia, video.id, { range: "bytes=0-3" });
    assert.equal(ranged.status, 206);
    assert.equal(ranged.headers.get("content-range"), `bytes 0-3/${MP4.byteLength}`);
    for (const file of [video, reel, thumb, cover]) assert.equal((await open(pia, file.id)).status, 200, `the player has ${file.kind}`);
    assert.equal((await open(pia, zip.id)).status, 404, "never the CapCut zip (issue #760)");
    const named = await open(pia, reel.id, {}, "?download=1");
    assert.equal(named.headers.get("content-disposition"), `attachment; filename="Player v_IG Reel_Rev1.mov"; filename*=UTF-8''Player%20v_IG%20Reel_Rev1.mov`, "<Player>_<Item>_Rev<n>.<ext>");
    for (const file of items) assert.equal((await open(olu, file.id)).status, 404, "never another player");

    assert.equal((await decide(request("/api/player/video/decision", { method: "POST", cookie: pia, body: { decision: "revise", note: "Shorter" } }))).status, 200);
    const told = await database.prepare("SELECT kind, href FROM notifications WHERE account_id = 'carla'").all<{ kind: string; href: string }>();
    assert.deepEqual(told.results, [{ kind: "video_revision_editor", href: "/video/editing?video=v" }], "the assigned editor hears of it (acceptance 9), linked to the video (issue #139)");
  });
});

test("what the boards and the player read: the final video of an earlier round is Pending only while the editor works on a revision, never in Final check or after; the player gets four of them from Player Review on (issues #699 and #760)", async () => {
  await run(async database => {
    const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]), second = await signedIn(database, "second", "admin"), pia = await player(database, "pia");
    await seedVideo(database, "v", "c-pia", "editing", "carla");
    const board = async () => (await listAdminVideos(database)).find(video => video.id === "v")!, staleOf = async () => (await board()).deliverables.filter(item => item.stale).map(item => item.item);
    for (const item of ["ig_reel", "ig_thumbnail", "yt_cover", "final", "capcut"] as const) await addItem(carla, "v", item);
    assert.deepEqual(await staleOf(), [], "first round, Editing: nothing is stale");
    assert.equal((await sendFinal(carla, "v", {})).status, 200);
    assert.equal((await board()).status, "final_review");
    assert.deepEqual([(await board()).deliverables.length, await staleOf()], [5, []], "Final check: the video just sent is not Pending (it was, before this fix)");
    const editorView = (await listEditingVideos(database, { kind: "editor", id: "carla" })).find(video => video.id === "v")!;
    assert.deepEqual([editorView.deliverables.length, editorView.deliverables.filter(item => item.stale).length], [5, 0], "the editor's board reads the same");
    assert.equal((await readPlayerVideo(database, "c-pia", "pia"))?.deliverables, undefined, "the player has none of the items during Final check");

    assert.equal((await check(request("/api/videos/v/check", { method: "POST", cookie: second, body: { decision: "pass" } }), params("v"))).status, 200);
    const passed = (await readPlayerVideo(database, "c-pia", "pia"))!;
    assert.equal(passed.status, "player_review");
    assert.deepEqual(passed.deliverables?.map(item => item.item), ["final", "ig_reel", "ig_thumbnail", "yt_cover"], "Player review: all but CapCut, in the list's order");
    for (const item of passed.deliverables ?? []) assert.deepEqual(Object.keys(item).sort(), ["fileName", "item", "url"], "no stale flag, nothing else about the file reaches the player");
    assert.deepEqual(await staleOf(), [], "Player review: still nothing stale");

    assert.equal((await decide(request("/api/player/video/decision", { method: "POST", cookie: pia, body: { decision: "revise", note: "Shorter" } }))).status, 200);
    assert.equal((await board()).status, "revision");
    assert.deepEqual(await staleOf(), ["final"], "Revision: only the final video of the round before is Pending; the other four stay");
    assert.equal((await readPlayerVideo(database, "c-pia", "pia"))?.deliverables, undefined, "back with the editor: the player's list is gone");

    await addItem(carla, "v", "final");
    assert.deepEqual(await staleOf(), [], "the new final video is attached again");
    assert.equal((await sendFinal(carla, "v", {})).status, 200);
    assert.deepEqual(await staleOf(), [], "second Final check: nothing stale");
  });
});

/* Issue #760: the CapCut file is the editor's working file. Admins and the video's assigned editor keep it; a player, and a parent acting for one, never see or get it. */

/** A linked guardian of the player, signed in: the player's routes serve their child. */
async function parentOf(database: D1Database, childId: string) {
  const cookie = await signedIn(database, `parent-${childId}`, "parent");
  await database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES (?, ?)").bind(`parent-${childId}`, childId).run();
  return cookie;
}
/** Editor, two admins, the player and their parent, with a video carrying all five items (CapCut as an uploaded zip or a share link), checked and waiting for the player. */
async function reviewed(database: D1Database, capcutLink?: string) {
  const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]), boss = await signedIn(database, "boss", "admin");
  const pia = await player(database, "pia"), pat = await parentOf(database, "pia");
  await seedVideo(database, "v", "c-pia", "editing", "carla");
  const final = await addItem(carla, "v", "final");
  for (const item of ["ig_reel", "ig_thumbnail", "yt_cover"] as const) await addItem(carla, "v", item);
  const zip = capcutLink ? undefined : await addItem(carla, "v", "capcut");
  if (capcutLink) assert.equal((await saveItem(carla, "v", "capcut", capcutLink)).status, 200);
  assert.equal((await sendFinal(carla, "v", {})).status, 200);
  assert.equal((await check(request("/api/videos/v/check", { method: "POST", cookie: boss, body: { decision: "pass" } }), params("v"))).status, 200);
  return { carla, boss, pia, pat, final, zip };
}
const approve = async (cookie: string) => assert.equal((await decide(request("/api/player/video/decision", { method: "POST", cookie, body: { decision: "approve" } }))).status, 200);
const cardBody = async (cookie: string) => {
  const response = await playerCard(request("/api/player/video", { cookie }));
  assert.equal(response.status, 200);
  return await response.text();
};
/** The names of the rows under "Your files" that can be opened or downloaded, as the player's card draws the data the route sent. */
function yourFiles(body: string) {
  const markup = renderToStaticMarkup(createElement(PlayerVideoDetail, { card: JSON.parse(body) as PlayerVideoCardData, onDone: () => undefined }));
  const section = markup.slice(markup.indexOf('aria-label="Your files"'));
  return [...new Set([...section.slice(0, section.indexOf("</ul>")).matchAll(/aria-label="(?:Open|Download) ([^"]+)"/g)].map(match => match[1]))];
}
const FOUR = ["Final video", "IG Reel", "IG Thumbnail", "YouTube Cover"];
/** Every way of asking for the file: opened, downloaded, and as a range. */
async function assertClosed(cookie: string, id: string) {
  assert.equal((await open(cookie, id)).status, 404, "opened");
  assert.equal((await open(cookie, id, {}, "?download=1")).status, 404, "downloaded");
  assert.equal((await open(cookie, id, { range: "bytes=0-3" })).status, 404, "a range");
}

for (const [name, link] of [["an uploaded zip", undefined], ["a share link", "https://www.capcut.com/s/abc"]] as const) {
  test(`#760 AC1: in Player review and in Done, Your files lists the final video, IG Reel, IG Thumbnail and YouTube Cover, and no CapCut, with ${name}`, async () => {
    await run(async database => {
      const { pia, pat } = await reviewed(database, link);
      for (const cookie of [pia, pat]) assert.deepEqual(yourFiles(await cardBody(cookie)), FOUR, "Player review");
      await approve(pia);
      for (const cookie of [pia, pat]) assert.deepEqual(yourFiles(await cardBody(cookie)), FOUR, "Done");
    });
  });

  test(`#760 AC2: the data a player or a parent receives does not mention CapCut at all, with ${name}`, async () => {
    await run(async database => {
      const { pia, pat } = await reviewed(database, link);
      for (const cookie of [pia, pat]) {
        const body = await cardBody(cookie);
        assert.ok(body.includes("yt_cover"), "the other files are there");
        assert.ok(!body.toLowerCase().includes("capcut"), body);
      }
    });
  });
}

test("#760 AC3: a player or a parent with the CapCut file's address gets 404, also to download it or read a range", async () => {
  await run(async database => {
    const { pia, pat, final, zip } = await reviewed(database);
    for (const cookie of [pia, pat]) {
      assert.equal((await open(cookie, final.id)).status, 200, "the same person does open the final video");
      await assertClosed(cookie, zip!.id);
    }
  });
});

test("#760 AC4: a video finished before this change hides its CapCut file the same way, and the file and its row stay", async () => {
  await run(async database => {
    const boss = await signedIn(database, "boss", "admin"), pia = await player(database, "pia"), pat = await parentOf(database, "pia");
    await seedVideo(database, "old", "c-pia", "done", null);
    const ids: Partial<Record<EditKind, string>> = {};
    for (const [kind, sample] of Object.entries(SAMPLE) as [EditKind, (typeof SAMPLE)[EditKind]][]) {
      const id = `${crypto.randomUUID().replaceAll("-", "")}.${editType(kind, sample.name)!.ext}`, key = `videos/c-pia/edits/${id}`;
      ids[kind] = id;
      await bucket().put(key, sample.bytes, { httpMetadata: { contentType: editType(kind, sample.name)!.mime } });
      await database.prepare("INSERT INTO player_video_files(id,video_id,kind,url,created_at,file_key,file_name) VALUES (?,?,?,?,'2026-11-02T00:00:00.000Z',?,?)")
        .bind(`old-${kind}`, "old", kind, `/api/player/video/files/${id}`, key, `Player old_${kind}_Rev1`).run();
    }
    for (const cookie of [pia, pat]) {
      const body = await cardBody(cookie);
      assert.deepEqual(yourFiles(body), FOUR);
      assert.ok(!body.toLowerCase().includes("capcut"), body);
      assert.equal((await open(cookie, ids.final!)).status, 200);
      await assertClosed(cookie, ids.capcut!);
    }
    assert.equal((await rows(database, "old", "capcut")).length, 1);
    assert.equal((await open(boss, ids.capcut!)).status, 200, "the file is still there for staff");
  });
});

test("#760 AC5: admins and the assigned editor still see the CapCut item and download the file, in Player review and in Done", async () => {
  await run(async database => {
    const { carla, boss, pia, zip } = await reviewed(database);
    const assertStaffHaveIt = async () => {
      for (const cookie of [boss, carla]) {
        const download = await open(cookie, zip!.id, {}, "?download=1");
        assert.equal(download.status, 200);
        assert.match(download.headers.get("content-disposition") ?? "", /^attachment; filename="Player v_CapCut_Rev1\.zip"/);
        assert.deepEqual(new Uint8Array(await download.arrayBuffer()), ZIP);
      }
      for (const videos of [await listAdminVideos(database), await listEditingVideos(database, { kind: "editor", id: "carla" })]) {
        const video = videos.find(row => row.id === "v")!;
        assert.equal(video.capcutUrl, zip!.url);
        assert.ok(video.deliverables.some(item => item.item === "capcut"));
      }
    };
    await assertStaffHaveIt();
    await approve(pia);
    await assertStaffHaveIt();
  });
});

test("#760 AC6: an editor sending for final check without the CapCut file is still refused", async () => {
  await run(async database => {
    const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]);
    await player(database, "pia");
    await seedVideo(database, "v", "c-pia", "editing", "carla");
    for (const item of ["final", "ig_reel", "ig_thumbnail", "yt_cover"] as const) await addItem(carla, "v", item);
    const refused = await sendFinal(carla, "v", {});
    assert.equal(refused.status, 409);
    assert.equal(await errorOf(refused), "Add the CapCut before sending for final check.");
    assert.equal(await statusOf(database, "v"), "editing");
  });
});

test("the browser side: a failed part is tried again, a refusal is not, and cancel aborts on the server", async () => {
  const file = Object.assign(new Blob([MP4]), { name: "final.mp4" });
  const calls: string[] = [], queries: string[] = [];
  const fetcher = (fails: number, refusal?: number) => (async (input: unknown, init?: RequestInit) => {
    const url = String(input), method = init?.method ?? "GET";
    calls.push(`${method} ${url.split("?")[0]}`);
    queries.push(`${method} ${url.split("?")[1] ?? ""}`);
    if (method === "POST" && url.split("?")[0].endsWith("/files")) return Response.json({ id: "a".repeat(32) + ".mp4", uploadId: "u1", partSize: PART_BYTES });
    if (method === "PUT") {
      if (refusal) return Response.json({ error: "Refused." }, { status: refusal });
      if (fails-- > 0) return new Response("", { status: 503 });
      return Response.json({ partNumber: 1, etag: "e1" });
    }
    if (method === "POST") return Response.json({ id: "a".repeat(32) + ".mp4", url: "/api/player/video/files/x", kind: "final" });
    return Response.json({ ok: true });
  }) as typeof fetch;
  const progress: number[] = [];
  const done = await uploadInParts("v", "final", file, { fetcher: fetcher(PART_TRIES - 1), wait: async () => undefined, onProgress: value => progress.push(value) });
  assert.equal(done.kind, "final");
  assert.equal(calls.filter(call => call.startsWith("PUT")).length, PART_TRIES, "retried until it went through");
  assert.equal(progress.at(-1), 100);
  assert.deepEqual(queries.filter(query => !query.startsWith("PUT")), ["POST kind=final", "POST kind=final"], "start and complete name the item");
  assert.ok(queries.filter(query => query.startsWith("PUT")).every(query => query === "PUT uploadId=u1&kind=final"), "so does every part");
  const reel = Object.assign(new Blob([MP4]), { name: "reel.mp4" });
  queries.length = 0;
  await uploadInParts("v", "ig_reel", reel, { fetcher: fetcher(0), wait: async () => undefined });
  assert.ok(queries.every(query => query.includes("kind=ig_reel")), "an IG Reel says so at every step, because its ID cannot tell it from a final video");

  calls.length = 0;
  await assert.rejects(uploadInParts("v", "final", file, { fetcher: fetcher(PART_TRIES), wait: async () => undefined }));
  assert.ok(calls.at(-1)?.startsWith("DELETE"), "given up: aborted");

  calls.length = 0;
  await assert.rejects(uploadInParts("v", "final", file, { fetcher: fetcher(0, 415), wait: async () => undefined }), /Refused/);
  assert.equal(calls.filter(call => call.startsWith("PUT")).length, 1, "a refusal is not retried");
  assert.ok(calls.at(-1)?.startsWith("DELETE"));

  calls.length = 0;
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(uploadInParts("v", "final", file, { fetcher: fetcher(0), signal: controller.signal, wait: async () => undefined }), new RegExp(UPLOAD_CANCELLED));
  assert.ok(calls.at(-1)?.startsWith("DELETE"), "cancel aborts");
});

test("the bell: highlight editors get notifications, other staff do not", () => {
  assert.ok(canUseNotifications({ role: "staff", status: "active", hubs: ["highlight_editors"] }));
  assert.ok(!canUseNotifications({ role: "staff", status: "active", hubs: ["closers"] }));
  assert.ok(!canUseNotifications({ role: "staff", status: "active" }));
  assert.ok(!canUseNotifications({ role: "staff", status: "disabled", hubs: ["highlight_editors"] }));
  assert.ok(canUseNotifications({ role: "player", status: "active" }) && canUseNotifications({ role: "admin", status: "active" }));
});
