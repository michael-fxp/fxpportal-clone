import assert from "node:assert/strict";
import test from "node:test";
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
import { CAPCUT_REQUIRED } from "../src/lib/video";
import { PART_BYTES, editType, zipMatches } from "../src/lib/video-files";
import { PART_TRIES, UPLOAD_CANCELLED, uploadInParts } from "../src/lib/chunked-upload";
import { canUseNotifications } from "../src/server/notifications";
import { carryOverPasswords, openPortalDb } from "./portal-db";

/*
 * Plan 0094: the editor's final video and CapCut zip, sent in parts through R2 multipart, linked by the final form, and who may open them. Real route handlers,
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
function part(cookie: string, video: string, fileId: string, n: number, uploadId: string, bytes: Uint8Array, length = String(bytes.byteLength)) {
  const headers: Record<string, string> = { host: "portal.test", origin: ORIGIN, "content-type": "application/octet-stream", "content-length": length };
  if (cookie) headers.cookie = cookie;
  return putPart(new Request(`${ORIGIN}/api/videos/${video}/files/${fileId}/parts/${n}?uploadId=${encodeURIComponent(uploadId)}`, { method: "PUT", headers, body: bytes }), fileParams(video, fileId, String(n)));
}
const complete = (cookie: string, video: string, fileId: string, body: unknown) => completeUpload(request(`/api/videos/${video}/files/${fileId}/complete`, { method: "POST", cookie, body }), fileParams(video, fileId));
const cancel = (cookie: string, video: string, fileId: string, uploadId: string) => cancelUpload(request(`/api/videos/${video}/files/${fileId}?uploadId=${encodeURIComponent(uploadId)}`, { method: "DELETE", cookie }), fileParams(video, fileId));
/** The whole flow through the routes for a small file (one part). */
async function uploadEdit(cookie: string, video: string, kind: "final" | "capcut", bytes: Uint8Array, name = kind === "final" ? "final.mp4" : "project.zip") {
  const started = await begin(cookie, video, kind, { size: bytes.byteLength, name });
  assert.equal(started.status, 200, `start ${kind}`);
  const { id, uploadId, partSize } = await started.json() as { id: string; uploadId: string; partSize: number };
  assert.equal(partSize, PART_BYTES);
  const sent = await part(cookie, video, id, 1, uploadId, bytes);
  assert.equal(sent.status, 200, `part of ${kind}`);
  const done = await complete(cookie, video, id, { uploadId, size: bytes.byteLength, parts: [await sent.json()] });
  assert.equal(done.status, 200, `complete ${kind}`);
  return await done.json() as { id: string; url: string; kind: string };
}
const sendFinal = (cookie: string, video: string, body: unknown) => final(request(`/api/videos/${video}/final`, { method: "POST", cookie, body }), params(video));
const open = (cookie: string, id: string, headers: Record<string, string> = {}) => openFile(new Request(`${ORIGIN}/api/player/video/files/${id}`, { headers: { host: "portal.test", ...(cookie ? { cookie } : {}), ...headers } }), params(id));
async function seedVideo(database: D1Database, id: string, contactId: string, status: string, editorId: string | null) {
  await database.prepare("INSERT INTO player_videos(id,ghl_contact_id,player_name,status,assigned_editor_id,on_screen_label,clip_note,created_at,updated_at) VALUES (?,?,?,?,?,'','','2026-11-01T00:00:00.000Z','2026-11-01T00:00:00.000Z')")
    .bind(id, contactId, `Player ${id}`, status, editorId).run();
}
const statusOf = async (database: D1Database, id: string) => (await database.prepare("SELECT status FROM player_videos WHERE id = ?").bind(id).first<{ status: string }>())?.status;
const rows = async (database: D1Database, id: string, kind: string) => (await database.prepare("SELECT url, file_key FROM player_video_files WHERE video_id = ? AND kind = ?").bind(id, kind).all<{ url: string; file_key: string | null }>()).results;

test("types and signatures: a final is MP4, MOV or WebM by extension, a CapCut item a zip starting PK 03 04", () => {
  assert.equal(editType("final", "Final.MP4")?.ext, "mp4");
  assert.equal(editType("final", "cut.mov")?.ext, "mov");
  assert.equal(editType("final", "project.zip"), undefined);
  assert.equal(editType("capcut", "project.zip")?.mime, "application/zip");
  assert.equal(editType("capcut", "final.mp4"), undefined);
  assert.ok(zipMatches(ZIP) && !zipMatches(MP4));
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
    await refused("final", { size: 10, name: "notes.txt" }, 415, /MP4, MOV or WebM/);
    await refused("capcut", { size: 10, name: "final.mp4" }, 415, /ZIP/);
    await refused("final", { size: 2 * 1024 ** 3 + 1, name: "big.mp4" }, 413, /up to 2 GB/);
    await refused("capcut", { size: 500 * 1024 ** 2 + 1, name: "big.zip" }, 413, /up to 500 MB/);
    await refused("other", { size: 10, name: "a.mp4" }, 400, /final video or the CapCut/);

    const bad = await (await begin(carla, "v", "final", { size: PNG.byteLength, name: "final.mp4" })).json() as { id: string; uploadId: string };
    const badPart = await part(carla, "v", bad.id, 1, bad.uploadId, PNG);
    assert.equal(badPart.status, 415, "a picture named .mp4");
    assert.match(await errorOf(badPart), /does not match its type/);
    assert.equal((await part(carla, "v", bad.id, 1, bad.uploadId, MP4)).status, 400, "the upload was aborted");
    const zip = await (await begin(carla, "v", "capcut", { size: MP4.byteLength, name: "p.zip" })).json() as { id: string; uploadId: string };
    assert.equal((await part(carla, "v", zip.id, 1, zip.uploadId, MP4)).status, 415, "a video named .zip");

    const big = await (await begin(carla, "v", "final", { size: MP4.byteLength, name: "f.mp4" })).json() as { id: string; uploadId: string };
    assert.equal((await part(carla, "v", big.id, 1, big.uploadId, MP4, String(PART_BYTES + 1))).status, 413, "a part over 50 MB, refused before reading");
    assert.equal((await part(carla, "v", big.id, 99, big.uploadId, MP4)).status, 400, "more parts than 2 GB needs");

    const liar = await (await begin(carla, "v", "final", { size: MP4.byteLength, name: "f.mp4" })).json() as { id: string; uploadId: string };
    const sent = await (await part(carla, "v", liar.id, 1, liar.uploadId, MP4)).json();
    const mismatch = await complete(carla, "v", liar.id, { uploadId: liar.uploadId, size: MP4.byteLength + 5, parts: [sent] });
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

test("the final form: CapCut required once, then optional and replaceable; uploads are linked with their key, and replaced files leave the bucket (acceptance 1, 2)", async () => {
  await run(async database => {
    const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]);
    await seedVideo(database, "v", "c-pia", "editing", "carla");
    await seedVideo(database, "w", "c-olu", "editing", "carla");
    const video = await uploadEdit(carla, "v", "final", MP4), zip = await uploadEdit(carla, "v", "capcut", ZIP);
    const without = await sendFinal(carla, "v", { finalUrl: video.url });
    assert.equal(without.status, 400);
    assert.equal(await errorOf(without), CAPCUT_REQUIRED);
    assert.equal(await statusOf(database, "v"), "editing");
    assert.equal((await sendFinal(carla, "v", { finalUrl: video.url, capcutUrl: video.url })).status, 400, "a video is not a CapCut zip");
    const othersFile = await uploadEdit(carla, "w", "final", MP4);
    const foreign = await sendFinal(carla, "v", { finalUrl: othersFile.url, capcutUrl: zip.url });
    assert.equal(foreign.status, 400, "another video's upload is not found here");
    assert.match(await errorOf(foreign), /could not be found/);

    assert.equal((await sendFinal(carla, "v", { finalUrl: video.url, capcutUrl: zip.url })).status, 200);
    assert.equal(await statusOf(database, "v"), "final_review");
    assert.deepEqual(await rows(database, "v", "final"), [{ url: video.url, file_key: `videos/c-pia/edits/${video.id}` }]);
    assert.deepEqual(await rows(database, "v", "capcut"), [{ url: zip.url, file_key: `videos/c-pia/edits/${zip.id}` }]);

    await database.prepare("UPDATE player_videos SET status = 'revision', revision_count = 1 WHERE id = 'v'").run();
    const second = await uploadEdit(carla, "v", "final", MP4);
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

test("who opens the files: the player gets the final only from Player Review on, never the CapCut zip; editors and admins as before (acceptance 4, 6, 7, 8, 12)", async () => {
  await run(async database => {
    const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]), dan = await signedIn(database, "dan", "staff", ["highlight_editors"]);
    const boss = await signedIn(database, "boss", "admin"), second = await signedIn(database, "second", "admin"), pia = await player(database, "pia"), olu = await player(database, "olu");
    await seedVideo(database, "v", "c-pia", "editing", "carla");
    const video = await uploadEdit(carla, "v", "final", MP4), zip = await uploadEdit(carla, "v", "capcut", ZIP);
    assert.equal((await open(boss, video.id)).status, 404, "an unlinked upload is not served to anyone");
    assert.equal((await sendFinal(carla, "v", { finalUrl: video.url, capcutUrl: zip.url })).status, 200);

    assert.equal((await open(pia, video.id)).status, 404, "not during Final check");
    assert.equal((await open(pia, zip.id)).status, 404);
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
    }
    for (const cookie of [dan, "", olu]) for (const id of [video.id, zip.id]) assert.equal((await open(cookie, id)).status, 404);

    assert.equal((await check(request("/api/videos/v/check", { method: "POST", cookie: second, body: { decision: "pass" } }), params("v"))).status, 200);
    const played = await open(pia, video.id);
    assert.equal(played.status, 200, "after the check the player plays it");
    assert.deepEqual(new Uint8Array(await played.arrayBuffer()), MP4);
    const ranged = await open(pia, video.id, { range: "bytes=0-3" });
    assert.equal(ranged.status, 206);
    assert.equal(ranged.headers.get("content-range"), `bytes 0-3/${MP4.byteLength}`);
    assert.equal((await open(pia, zip.id)).status, 404, "never the CapCut zip");
    assert.equal((await open(olu, video.id)).status, 404, "never another player");

    assert.equal((await decide(request("/api/player/video/decision", { method: "POST", cookie: pia, body: { decision: "revise", note: "Shorter" } }))).status, 200);
    const told = await database.prepare("SELECT kind, href FROM notifications WHERE account_id = 'carla'").all<{ kind: string; href: string }>();
    assert.deepEqual(told.results, [{ kind: "video_revision_editor", href: "/video/editing?video=v" }], "the assigned editor hears of it (acceptance 9), linked to the video (issue #139)");
  });
});

test("the browser side: a failed part is tried again, a refusal is not, and cancel aborts on the server", async () => {
  const file = Object.assign(new Blob([MP4]), { name: "final.mp4" });
  const calls: string[] = [];
  const fetcher = (fails: number, refusal?: number) => (async (input: unknown, init?: RequestInit) => {
    const url = String(input), method = init?.method ?? "GET";
    calls.push(`${method} ${url.split("?")[0]}`);
    if (method === "POST" && url.includes("?kind=")) return Response.json({ id: "a".repeat(32) + ".mp4", uploadId: "u1", partSize: PART_BYTES });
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
