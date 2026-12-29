import assert from "node:assert/strict";
import test from "node:test";
import { DELETE as withdraw, POST as submit } from "../src/app/api/player/video/route";
import { POST as upload } from "../src/app/api/player/video/upload/route";
import { GET as mediaZipRoute } from "../src/app/api/videos/[id]/media.zip/route";
import { CLIPS_MAX, PHOTOS_MAX, decisionSchema, submissionSchema } from "../src/lib/video";
import { taskLane } from "../src/lib/task-lane";
import { createAccountAuth } from "../src/server/account-auth";
import { deletedKeys, notDeletedSql } from "../src/server/deleted-keys";
import { resetFieldCache } from "../src/server/ghl";
import { hashPassword } from "../src/server/password";
import { anonymisePlayer } from "../src/server/privacy";
import { listAdminVideos, listEditingVideos, markFilesMissing } from "../src/server/videos";
import { carryOverPasswords, openPortalDb } from "./portal-db";
import { readZip } from "./zip-read";

/*
 * Issue #820: a send of 80 clips and 3 photos through the real route handlers, on a local D1 (which refuses a query with more than 100 bound values, as D1 does) and a local R2. GHL is a stub.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9", PASSWORD = "eighty-clips-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");
const ENV = { APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", GHL_API_BASE: STUB };
const AT = "2026-09-01T10:00:00.000Z", ADMIN = { kind: "admin" as const, id: "boss" };

const realFetch = globalThis.fetch;
test.before(() => {
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    if (!url.startsWith(STUB)) throw new Error("Network is off in tests.");
    if (url.includes("/locations/")) return Response.json({ customFields: [{ id: "cv", name: "Approved CV Link" }, { id: "video", name: "Video Highlight" }] });
    return Response.json({ contact: { id: "c-pia", type: "customer", contactName: "Pia", email: "pia@example.test", tags: [], customFields: [{ id: "cv", value: "https://example.com/legacy-cv.pdf" }, { id: "video", value: "" }] } });
  }) as typeof fetch;
});
test.after(() => { globalThis.fetch = realFetch; });

async function signedIn(database: D1Database, id: string, role: string) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,'active',1,?,0,0)")
    .bind(id, `Name ${id}`, `${id}@example.test`, role, await hashPassword(PASSWORD)).run();
  await carryOverPasswords(database);
  const login = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, {
    method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: `${id}@example.test`, password: PASSWORD }),
  }));
  assert.equal(login.status, 200, `${id} signs in`);
  return login.headers.get("set-cookie")!.split(";")[0];
}
type Portal = { database: D1Database; files: R2Bucket; pia: string; boss: string };
async function run(body: (portal: Portal) => Promise<void>) {
  const { proxy, database, files } = await openPortalDb();
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env: { ...ENV, DB: database, PORTAL_FILES: files }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  resetFieldCache();
  try {
    const pia = await signedIn(database, "pia", "player"), boss = await signedIn(database, "boss", "admin");
    await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id) VALUES ('s-pia',?1,?1,?1,'pia@example.test','c-pia','{}','[]','approved','pia')").bind(AT).run();
    await body({ database, files, pia, boss });
  } finally { global[CONTEXT] = previous; await proxy.dispose(); }
}
const api = (path: string, method: string, cookie: string, body?: unknown) =>
  new Request(`${ORIGIN}${path}`, { method, headers: { host: "portal.test", origin: ORIGIN, cookie, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
const errorOf = async (response: Response) => (await response.json() as { error: string }).error;

const mp4 = (seed: number) => new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, seed, 1, 2, 3]);
const png = (seed: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, seed, 1, 2, 3]);
function put(cookie: string, bytes: Uint8Array, type: string, name: string) {
  return upload(new Request(`${ORIGIN}/api/player/video/upload`, { method: "POST", headers: { host: "portal.test", origin: ORIGIN, cookie, "content-type": type, "content-length": String(bytes.byteLength), "x-file-name": name }, body: bytes }));
}
/** 80 clips of 10 seconds with no title and 3 photos, uploaded one by one as the form sends them, then the body of the send. */
async function fullSend(cookie: string) {
  const sent = async (bytes: Uint8Array, type: string, name: string) => {
    const response = await put(cookie, bytes, type, name);
    assert.equal(response.status, 200, `${name} is uploaded within the hourly limit`);
    return (await response.json() as { url: string }).url;
  };
  const photos: string[] = [], clips: { url: string; title: string; timestamps: string; durationSeconds: number }[] = [];
  for (let n = 1; n <= PHOTOS_MAX; n++) photos.push(await sent(png(n), "image/png", `photo-${n}.png`));
  for (let n = 1; n <= CLIPS_MAX; n++) clips.push({ url: await sent(mp4(n), "video/mp4", `clip-${n}.mp4`), title: "", timestamps: "", durationSeconds: 10 });
  return { photos, clips };
}
const stored = async (files: R2Bucket) => (await files.list({ prefix: "videos/c-pia/" })).objects.length;

test("a send holds 80 clips, and the refusal of the 81st names the limit: a new send and a revision", () => {
  const clips = (count: number) => Array.from({ length: count }, () => ({ url: "https://youtu.be/abc", title: "Goal", timestamps: "0:00 - 0:10", linkKind: "full", durationSeconds: 5400 }));
  const send = (count: number) => submissionSchema.safeParse({ photos: ["https://example.com/1.jpg", "https://example.com/2.jpg"], clips: clips(count) });
  assert.ok(send(80).success);
  assert.deepEqual(send(81).error?.issues.map(issue => issue.message), ["Add at most 80 clips."]);
  assert.deepEqual(decisionSchema.safeParse({ decision: "revise", note: "More", clips: clips(81) }).error?.issues.map(issue => issue.message), ["You can have at most 80 clips."]);
});

test("80 untitled clips and 3 photos: uploaded in one hour, sent, sent again after files missing, listed in order for staff and the editor, downloaded, and withdrawn with every file", async () => {
  await run(async ({ database, files, pia, boss }) => {
    const send = await fullSend(pia);
    assert.equal(await stored(files), 83);
    const over = await submit(api("/api/player/video", "POST", pia, { ...send, clips: [...send.clips, send.clips[0]] }));
    assert.deepEqual([over.status, await errorOf(over)], [400, "Add at most 80 clips."], "the server refuses the 81st");

    assert.equal((await submit(api("/api/player/video", "POST", pia, send))).status, 200, "the first send");
    const id = (await database.prepare("SELECT id FROM player_videos").first<string>("id"))!;
    await markFilesMissing(database, id, ADMIN, "Clip 80 is blank");
    assert.equal((await submit(api("/api/player/video", "POST", pia, send))).status, 200, "the send after files missing");
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM player_video_files").first<number>("n"), 83, "the files are replaced, not added");

    const [admin] = await listAdminVideos(database);
    await database.prepare("UPDATE player_videos SET assigned_editor_id = 'boss', status = 'editing'").run();
    const [editor] = await listEditingVideos(database, ADMIN);
    for (const video of [admin, editor]) {
      assert.deepEqual(video.clips.map(clip => clip.url), send.clips.map(clip => clip.url), "all 80, in the order sent, so each number is the same for everyone");
      assert.equal(video.photos.length, 3);
    }

    const zip = await mediaZipRoute(api(`/api/videos/${id}/media.zip`, "GET", boss), { params: Promise.resolve({ id }) });
    assert.equal(zip.status, 200);
    const { entries } = readZip(new Uint8Array(await zip.arrayBuffer()));
    assert.deepEqual(entries.map(entry => entry.name), [...send.photos.map((_, n) => `photo-${n + 1}.png`), ...send.clips.map((_, n) => `clip-${n + 1}.mp4`)]);
    assert.deepEqual(new Uint8Array(entries.at(-1)!.data), mp4(80), "the last clip's own bytes");

    await database.prepare("UPDATE player_videos SET assigned_editor_id = NULL, status = 'admin_review'").run();
    assert.equal((await withdraw(api("/api/player/video", "DELETE", pia, { id }))).status, 200);
    assert.equal(await stored(files), 0, "no file is left");
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM deleted_file_keys").first<number>("n"), 83);
    const again = await submit(api("/api/player/video", "POST", pia, send));
    assert.deepEqual([again.status, await errorOf(again)], [400, "An uploaded file could not be found. Upload it again."], "withdrawn files are never linked again");
  });
});

test("anonymising a player with 80 clips removes every file and row", async () => {
  await run(async ({ database, files, pia }) => {
    assert.equal((await submit(api("/api/player/video", "POST", pia, await fullSend(pia)))).status, 200);
    await database.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('d1', 'pia', 'open', ?)").bind(AT).run();
    await anonymisePlayer({ database, files }, "d1", { id: "boss" });
    assert.equal(await stored(files), 0);
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM player_video_files").first<number>("n"), 0);
  });
});

test("the deleted-file check takes more keys than D1 binds in one query, alone and as a condition", async () => {
  await run(async ({ database }) => {
    const keys = Array.from({ length: 150 }, (_, n) => `videos/c-pia/${n}.mp4`), clean = notDeletedSql(keys)!;
    const allowed = async () => (await database.prepare(`SELECT 1 AS ok WHERE ${clean.sql}`).bind(...clean.values).first<number>("ok")) === 1;
    assert.deepEqual([(await deletedKeys(database, keys)).size, await allowed()], [0, true]);
    await database.prepare("INSERT INTO deleted_file_keys(file_key, created_at) VALUES ('videos/c-pia/149.mp4', ?), ('videos/c-pia/other.mp4', ?)").bind(AT, AT).run();
    assert.deepEqual([[...await deletedKeys(database, keys)], await allowed()], [["videos/c-pia/149.mp4"], false]);
    assert.equal(notDeletedSql([]), undefined);
  });
});

test("taskLane: never more than its size at once, in order, and a task that fails gives its place on", async () => {
  const lane = taskLane(3), started: number[] = [];
  let running = 0, most = 0;
  const results = await Promise.allSettled(Array.from({ length: 10 }, (_, n) => lane(async () => {
    started.push(n); most = Math.max(most, ++running);
    await new Promise(done => setTimeout(done, 1));
    running--;
    if (n % 4 === 0) throw new Error("failed");
    return n;
  })));
  assert.equal(most, 3);
  assert.deepEqual(started, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(results.map(result => result.status === "fulfilled"), [false, true, true, true, false, true, true, true, false, true]);
});
