import assert from "node:assert/strict";
import test from "node:test";
import { DELETE as deleteCv } from "../src/app/api/player/cv/route";
import { POST as choice } from "../src/app/api/player/cv/choice/route";
import { GET as ownCvFile } from "../src/app/api/player/cv/file/route";
import { DELETE as withdraw, GET as card, POST as submit } from "../src/app/api/player/video/route";
import { POST as upload } from "../src/app/api/player/video/upload/route";
import { GET as openFile } from "../src/app/api/player/video/files/[id]/route";
import { createAccountAuth } from "../src/server/account-auth";
import { cvSummary } from "../src/server/cv";
import { resetFieldCache } from "../src/server/ghl";
import { hashPassword } from "../src/server/password";
import { getPlayerDetail } from "../src/server/player-detail";
import { ghlConfig } from "../src/server/ghl";
import { submitPlayerVideo } from "../src/server/videos";
import { deleteOwnCv, withdrawPlayerVideo } from "../src/server/withdrawals";
import { cvDeletable, videoWithdrawable } from "../src/lib/withdrawals";
import type { PlayerVideoCardData } from "../src/lib/video";
import { carryOverPasswords, openPortalDb } from "./portal-db";

/*
 * Issue #163 through the real route handlers, with real session cookies from a local D1 and a local R2. GHL is a stub on the loopback address (only read); network is off.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9", PASSWORD = "withdraw-test-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");
const ENV = { APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", GHL_API_BASE: STUB };
const PDF = new TextEncoder().encode("%PDF-1.7 sample");
const MP4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, 1, 2, 3, 4]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3, 4]);
const LINK_PHOTO = "https://example.com/p1.jpg";

const contacts: Record<string, Record<string, unknown>> = {};
const realFetch = globalThis.fetch;
test.before(() => {
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    if (!url.startsWith(STUB)) throw new Error("Network is off in tests.");
    const path = url.slice(STUB.length);
    if (path.startsWith("/locations/")) return Response.json({ customFields: [{ id: "cv", name: "Approved CV Link" }, { id: "video", name: "Video Highlight" }] });
    const contact = contacts[decodeURIComponent(path.replace("/contacts/", ""))];
    return contact ? Response.json({ contact }) : new Response("missing", { status: 400 });
  }) as typeof fetch;
});
test.after(() => { globalThis.fetch = realFetch; });

type Portal = { database: D1Database; files: R2Bucket };
async function run(body: (portal: Portal) => Promise<void>) {
  const { proxy, database, files } = await openPortalDb();
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env: { ...ENV, DB: database, PORTAL_FILES: files }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  resetFieldCache();
  try { await body({ database, files }); } finally { global[CONTEXT] = previous; await proxy.dispose(); }
}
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
/** A signed-in player whose approved submission links to their own contact, with a legacy GHL CV link so Video Highlights is open. */
async function player(database: D1Database, id: string) {
  const cookie = await signedIn(database, id, "player"), at = "2026-09-01T10:00:00.000Z";
  contacts[`c-${id}`] = { id: `c-${id}`, type: "customer", contactName: `Player ${id}`, email: `${id}@example.test`, tags: [], customFields: [{ id: "cv", value: "https://example.com/legacy-cv.pdf" }, { id: "video", value: "" }] };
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
const removeCv = (cookie: string, body: unknown, origin = ORIGIN) => deleteCv(request("/api/player/cv", { method: "DELETE", cookie, body, origin }));
const removeVideo = (cookie: string, body: unknown, origin = ORIGIN) => withdraw(request("/api/player/video", { method: "DELETE", cookie, body, origin }));
const readCard = async (cookie: string) => await (await card(request("/api/player/video", { cookie }))).json() as PlayerVideoCardData;
const count = async (database: D1Database, sql: string, ...values: unknown[]) => (await database.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).bind(...values).first<{ n: number }>())!.n;
const errorOf = async (response: Response) => (await response.json() as { error: string }).error;
const params = (id: string) => ({ params: Promise.resolve({ id }) });

const FILE_ID = "0123456789abcdef0123456789abcdef.pdf";
/** A legacy own CV (issue #182 closed new own uploads): its file in R2, its row and its first event. */
async function seedOwnCv(portal: Portal, contactId: string, accountId: string, status: "own_check" | "own_failed" = "own_check", fileId = FILE_ID) {
  const at = "2026-09-01T10:00:00.000Z", key = `cv/${contactId}/${fileId}`;
  await portal.files.put(key, PDF, { httpMetadata: { contentType: "application/pdf" } });
  await portal.database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES (?,?,?,'own',?,?,'cv.pdf',?,?)").bind(contactId, accountId, `Player ${accountId}`, status, key, at, at).run();
  await portal.database.prepare("INSERT INTO player_cv_events(contact_id,actor_account_id,from_status,to_status,note,created_at) VALUES (?,?,'not_started','own_check',NULL,?)").bind(contactId, accountId, at).run();
  if (status === "own_failed") await portal.database.prepare("INSERT INTO player_cv_events(contact_id,actor_account_id,from_status,to_status,note,created_at) VALUES (?,'admin-a','own_check','own_failed','Wrong club listed',?)").bind(contactId, "2026-09-02T10:00:00.000Z").run();
  return key;
}

function put(cookie: string, bytes: Uint8Array, type: string) {
  return upload(new Request(`${ORIGIN}/api/player/video/upload`, { method: "POST", headers: { host: "portal.test", origin: ORIGIN, cookie, "content-type": type, "content-length": String(bytes.byteLength) }, body: bytes }));
}
async function uploaded(cookie: string, bytes: Uint8Array, type: string) {
  const response = await put(cookie, bytes, type);
  assert.equal(response.status, 200, `upload of ${type}`);
  return await response.json() as { id: string; url: string };
}
/** A submission with one uploaded photo, one link photo and one uploaded clip: in admin_review. */
async function submitted(cookie: string) {
  const photo = await uploaded(cookie, PNG, "image/png"), clip = await uploaded(cookie, MP4, "video/mp4");
  const body = { photos: [photo.url, LINK_PHOTO], clips: [{ url: clip.url, title: "Goal", timestamps: "0:05 - 0:10 Goal", durationSeconds: 120 }], onScreenLabel: "Header goal", clipNote: "" };
  const response = await submit(request("/api/player/video", { method: "POST", cookie, body }));
  assert.equal(response.status, 200, "submitted");
  return { photo, clip, body };
}
const videoOf = (database: D1Database, contactId: string) => database.prepare("SELECT id, status, updated_at FROM player_videos WHERE ghl_contact_id = ?").bind(contactId).first<{ id: string; status: string; updated_at: string }>();

test("the rules: an own CV in own_check or own_failed; a video in admin_review or files_missing with no editor", () => {
  for (const status of ["own_check", "own_failed"] as const) assert.equal(cvDeletable({ status, source: "own", hasFile: true }), true, status);
  for (const status of ["form_sent", "for_review", "ready_for_player", "revision_requested", "approved", "not_started"] as const) assert.equal(cvDeletable({ status, source: "own", hasFile: true }), false, status);
  assert.equal(cvDeletable({ status: "own_check", source: "generated", hasFile: true }), false, "a generated CV");
  assert.equal(cvDeletable(null), false);
  for (const status of ["admin_review", "files_missing"] as const) assert.equal(videoWithdrawable({ status, assignedEditorId: null }), true, status);
  assert.equal(videoWithdrawable({ status: "admin_review", assignedEditorId: "ed" }), false, "with an editor");
  for (const status of ["uploaded", "ready_for_editing", "editing", "final_review", "player_review", "revision", "done"] as const) assert.equal(videoWithdrawable({ status, assignedEditorId: null }), false, status);
});

test("CV delete from own_check: row and events gone, one audit row with the snapshot, key blocked, R2 object gone, admins told once, in the player's activity", async () => {
  await run(async portal => {
    const { database, files } = portal, ann = await player(database, "ann"), admin = await signedIn(database, "admin-a", "admin");
    const key = await seedOwnCv(portal, "c-ann", "ann");
    const summary = await cvSummary(database, "c-ann");
    assert.equal(summary?.fileId, FILE_ID, "the card gets the file's ID");
    const response = await removeCv(ann, { fileId: FILE_ID });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal(await cvSummary(database, "c-ann"), null, "the card shows Add your CV");
    assert.equal(await count(database, "player_cv_events WHERE contact_id = ?", "c-ann"), 0, "events gone");
    const audit = await database.prepare("SELECT * FROM player_asset_deletions").all<{ contact_id: string; actor_account_id: string; kind: string; from_status: string; snapshot: string; file_keys: string; id: string }>();
    assert.equal(audit.results.length, 1);
    const row = audit.results[0], snapshot = JSON.parse(row.snapshot) as { cv: Record<string, unknown>; events: Record<string, unknown>[] };
    assert.deepEqual([row.contact_id, row.actor_account_id, row.kind, row.from_status], ["c-ann", "ann", "cv", "own_check"]);
    assert.deepEqual(JSON.parse(row.file_keys), [key]);
    assert.deepEqual(snapshot.cv, { contact_id: "c-ann", player_account_id: "ann", player_name: "Player ann", source: "own", status: "own_check", file_key: key, file_name: "cv.pdf", review_url: null, approved_at: null, created_at: "2026-09-01T10:00:00.000Z", updated_at: "2026-09-01T10:00:00.000Z" });
    assert.deepEqual(snapshot.events, [{ actor_account_id: "ann", from_status: "not_started", to_status: "own_check", note: null, created_at: "2026-09-01T10:00:00.000Z" }]);
    assert.equal(await count(database, "deleted_file_keys WHERE file_key = ?", key), 1, "key blocked");
    assert.equal(await files.head(key), null, "R2 object gone");
    assert.equal(await count(database, "notifications WHERE account_id = 'admin-a' AND kind = 'cv_deleted'"), 1, "the admin is told once");
    assert.equal(await count(database, "notifications WHERE account_id = 'ann'"), 0, "the player is not");
    assert.equal((await ownCvFile(request("/api/player/cv/file", { cookie: ann }))).status, 404);

    const again = await removeCv(ann, { fileId: FILE_ID });
    assert.equal(again.status, 409, "a second delete");
    assert.match(await errorOf(again), /Your CV has changed/);
    assert.equal(await count(database, "player_asset_deletions"), 1, "nothing half-applied");
    assert.equal(await count(database, "notifications WHERE kind = 'cv_deleted'"), 1, "still one notice");

    const detail = await getPlayerDetail(await ghlConfig(), database, "c-ann");
    assert.ok(detail && "activity" in detail && detail.activity.some(event => event.title === "Uploaded CV deleted by the player"), "staff see it in the player's history");
    void admin;
  });
});

test("issue #695: CV delete also deletes the public copy of the form photo and clears its key", async () => {
  await run(async portal => {
    const { database, files } = portal, ann = await player(database, "ann"), key = await seedOwnCv(portal, "c-ann", "ann");
    const publicKey = "cv-photos/0b1f1c4e-6a3c-4a58-9d57-5d6e0f6a1b11.jpg", other = "cv-photos/7c3f2a10-1b2c-4d3e-8f40-5a6b7c8d9e01.jpg";
    await files.put(publicKey, PNG, { httpMetadata: { contentType: "image/png" } });
    await files.put(other, PNG, { httpMetadata: { contentType: "image/png" } });
    await database.prepare("INSERT INTO player_cv_answers(contact_id, answers, revision, public_photo_key, updated_at) VALUES ('c-ann', '{}', 1, ?, '2026-09-01T10:00:00.000Z')").bind(publicKey).run();
    const response = await removeCv(ann, { fileId: FILE_ID });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal(await files.head(key), null, "the CV file is gone");
    assert.equal(await files.head(publicKey), null, "the public photo copy is gone");
    assert.ok(await files.head(other), "another player's copy is not touched");
    assert.equal((await database.prepare("SELECT public_photo_key FROM player_cv_answers WHERE contact_id = 'c-ann'").first<{ public_photo_key: string | null }>())!.public_photo_key, null, "the key is cleared");
  });
});

test("CV delete from own_failed: a later CV starts with no old note", async () => {
  await run(async portal => {
    const ann = await player(portal.database, "ann");
    await seedOwnCv(portal, "c-ann", "ann", "own_failed");
    assert.equal((await cvSummary(portal.database, "c-ann"))?.note, "Wrong club listed");
    assert.equal((await removeCv(ann, { fileId: FILE_ID })).status, 200);
    assert.equal((await choice(request("/api/player/cv/choice", { method: "POST", cookie: ann }))).status, 200, "the player starts again");
    const fresh = await cvSummary(portal.database, "c-ann");
    assert.deepEqual([fresh?.status, fresh?.source, fresh?.note, fresh?.fileId], ["form_sent", "generated", null, undefined], "no old note, no delete button on a generated CV");
  });
});

test("CV delete is refused: generated or later statuses (409), another file or player (409), bad body (400), signed out (401), another origin (403), too many (429)", async () => {
  await run(async portal => {
    const { database } = portal, ann = await player(database, "ann"), bob = await player(database, "bob"), admin = await signedIn(database, "admin-a", "admin");
    assert.equal((await choice(request("/api/player/cv/choice", { method: "POST", cookie: bob }))).status, 200);
    await database.prepare("UPDATE player_cvs SET file_key = ? WHERE contact_id = 'c-bob'").bind(`cv/c-bob/${FILE_ID}`).run();
    assert.equal((await removeCv(bob, { fileId: FILE_ID })).status, 409, "a generated CV in form_sent");
    for (const status of ["approved", "ready_for_player", "for_review"]) {
      await database.prepare("UPDATE player_cvs SET status = ?, source = 'own' WHERE contact_id = 'c-bob'").bind(status).run();
      assert.equal((await removeCv(bob, { fileId: FILE_ID })).status, 409, status);
    }
    assert.equal(await count(database, "player_cvs WHERE contact_id = 'c-bob'"), 1, "bob's CV stays");

    const key = await seedOwnCv(portal, "c-ann", "ann");
    assert.equal((await removeCv(ann, { fileId: "ffffffffffffffffffffffffffffffff.pdf" })).status, 409, "a file the page did not show");
    assert.equal((await removeCv(bob, { fileId: FILE_ID })).status, 409, "bob cannot reach ann's CV: the key is rebuilt under his own contact");
    for (const body of [{}, { fileId: "../c-ann/x.pdf" }, { fileId: FILE_ID, contactId: "c-ann" }, undefined]) assert.equal((await removeCv(ann, body)).status, 400, JSON.stringify(body));
    assert.equal((await removeCv("", { fileId: FILE_ID })).status, 401, "signed out");
    assert.equal((await removeCv(admin, { fileId: FILE_ID })).status, 403, "not a player");
    assert.equal((await removeCv(ann, { fileId: FILE_ID }, "https://evil.test")).status, 403, "another origin");
    assert.equal(await count(database, "player_cvs WHERE file_key = ?", key), 1, "ann's CV untouched");
    assert.equal(await count(database, "player_asset_deletions"), 0);
    for (let attempt = 0; attempt < 5; attempt++) await removeCv(ann, { fileId: "ffffffffffffffffffffffffffffffff.pdf" });
    assert.equal((await removeCv(ann, { fileId: "ffffffffffffffffffffffffffffffff.pdf" })).status, 429, "at most 10 an hour");
  });
});

test("CV delete when the R2 delete fails: the request succeeds, the failure is logged, the key stays blocked", async () => {
  await run(async portal => {
    await player(portal.database, "ann");
    const key = await seedOwnCv(portal, "c-ann", "ann");
    const logged: string[] = [], realError = console.error;
    console.error = (line: unknown) => { logged.push(String(line)); };
    try {
      const broken = { delete: async () => { throw new Error("R2 down"); } };
      await deleteOwnCv(await ghlConfig(), portal.database, broken, { id: "ann", email: "ann@example.test", role: "player" } as never, { fileId: FILE_ID });
    } finally { console.error = realError; }
    assert.ok(logged.some(line => line.includes("cv_file_cleanup_failed")));
    assert.equal(await count(portal.database, "player_cvs"), 0);
    assert.equal(await count(portal.database, "deleted_file_keys WHERE file_key = ?", key), 1);
  });
});

test("video withdraw from admin_review: row, files and events gone, audit snapshot, keys blocked, R2 objects gone, admins told once, the card shows the form", async () => {
  await run(async ({ database, files }) => {
    const pia = await player(database, "pia"), admin = await signedIn(database, "admin-a", "admin");
    const { photo, clip } = await submitted(pia);
    const before = await readCard(pia);
    assert.ok(before.state === "video" && before.video.canWithdraw && before.video.id, "the card offers Withdraw");
    const video = (await videoOf(database, "c-pia"))!;
    assert.equal(video.status, "admin_review");
    const rows = { files: (await database.prepare("SELECT id, kind, url, file_key FROM player_video_files WHERE video_id = ? ORDER BY created_at, rowid").bind(video.id).all()).results, events: await count(database, "player_video_events WHERE video_id = ?", video.id) };

    const response = await removeVideo(pia, { id: video.id });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal(await count(database, "player_videos"), 0);
    assert.equal(await count(database, "player_video_files"), 0, "files cascade");
    assert.equal(await count(database, "player_video_events"), 0, "events cascade");
    const audit = (await database.prepare("SELECT * FROM player_asset_deletions").first<{ kind: string; from_status: string; snapshot: string; file_keys: string; actor_account_id: string }>())!;
    assert.deepEqual([audit.kind, audit.from_status, audit.actor_account_id], ["video", "admin_review", "pia"]);
    const keys = [`videos/c-pia/${photo.id}`, `videos/c-pia/${clip.id}`];
    assert.deepEqual(JSON.parse(audit.file_keys), keys);
    const snapshot = JSON.parse(audit.snapshot) as { video: { id: string; status: string }; files: { id: string; kind: string; url: string; file_key: string | null }[]; events: unknown[] };
    assert.deepEqual([snapshot.video.id, snapshot.video.status], [video.id, "admin_review"]);
    assert.deepEqual(snapshot.files.map(file => ({ id: file.id, kind: file.kind, url: file.url, file_key: file.file_key })), rows.files, "the snapshot holds the deleted file rows");
    assert.equal(snapshot.events.length, rows.events);
    for (const key of keys) {
      assert.equal(await count(database, "deleted_file_keys WHERE file_key = ?", key), 1, `${key} blocked`);
      assert.equal(await files.head(key), null, `${key} gone from R2`);
    }
    assert.equal(await count(database, "notifications WHERE account_id = 'admin-a' AND kind = 'video_withdrawn'"), 1, "the admin is told once");
    assert.deepEqual(await readCard(pia), { state: "form", cvUrl: "https://example.com/legacy-cv.pdf", label: "Player pia" });
    assert.equal((await openFile(new Request(`${ORIGIN}/api/player/video/files/${clip.id}`, { headers: { host: "portal.test", cookie: pia } }), params(clip.id))).status, 404, "the player's file link is closed");
    assert.equal((await openFile(new Request(`${ORIGIN}/api/player/video/files/${clip.id}`, { headers: { host: "portal.test", cookie: admin } }), params(clip.id))).status, 404, "and the admin's");

    const again = await removeVideo(pia, { id: video.id });
    assert.equal(again.status, 409, "a second withdraw");
    assert.equal(await count(database, "notifications WHERE kind = 'video_withdrawn'"), 1, "still one notice");
  });
});

test("issue #820: the largest submission the rules accept is withdrawn: its snapshot fits a D1 row and the uploaded photo leaves R2", async () => {
  await run(async ({ database, files }) => {
    const pia = await player(database, "pia"), photo = await uploaded(pia, PNG, "image/png");
    // The most bytes per character: a link stored percent-encoded (9 for each), a text that JSON escapes (6 for each).
    const link = (start: string) => start + "€".repeat(2000 - start.length), escaped = (length: number) => "\u0001".repeat(length), times = "0:00 - 2:00 ";
    const clips = Array.from({ length: 80 }, (_, n) => ({ url: link(`https://youtu.be/clip${n}?x=`), title: escaped(120), timestamps: times + escaped(1000 - times.length), linkKind: "full", durationSeconds: 5400 }));
    const sent = await submit(request("/api/player/video", { method: "POST", cookie: pia, body: { photos: [photo.url, link("https://example.com/a?x="), link("https://example.com/b?x=")], clips, clipNote: escaped(1000) } }));
    assert.equal(sent.status, 200, await sent.clone().text());
    const video = (await videoOf(database, "c-pia"))!, key = `videos/c-pia/${photo.id}`;

    const response = await removeVideo(pia, { id: video.id });
    assert.equal(response.status, 200, await response.clone().text());
    assert.deepEqual([await count(database, "player_videos"), await count(database, "player_video_files"), await files.head(key)], [0, 0, null]);
    const audit = (await database.prepare("SELECT snapshot, file_keys FROM player_asset_deletions").first<{ snapshot: string; file_keys: string }>())!;
    assert.ok(Buffer.byteLength(audit.snapshot) < 1_600_000, `${Buffer.byteLength(audit.snapshot)} bytes: room for the notes of many rounds under D1's 2,000,000`);
    const kept = (JSON.parse(audit.snapshot) as { files: { url: string; title: string | null; timestamps: string | null; link_kind: string | null }[] }).files;
    assert.deepEqual([kept.length, kept[3].title, kept[3].timestamps, kept[3].link_kind, JSON.parse(audit.file_keys)], [83, clips[0].title, clips[0].timestamps, "full", [key]], "every file, with its title, timestamps and link kind whole");
    assert.ok(kept[3].url.startsWith("https://youtu.be/clip0?x=%E2%82%AC"));
  });
});

test("video withdraw: a reused file is refused as gone; a new submission is allowed and an old ID cannot touch it", async () => {
  await run(async ({ database }) => {
    const pia = await player(database, "pia");
    const { body } = await submitted(pia);
    const old = (await videoOf(database, "c-pia"))!;
    assert.equal((await removeVideo(pia, { id: old.id })).status, 200);
    const reused = await submit(request("/api/player/video", { method: "POST", cookie: pia, body }));
    assert.equal(reused.status, 400);
    assert.equal(await errorOf(reused), "An uploaded file could not be found. Upload it again.");
    assert.equal(await count(database, "player_videos"), 0, "nothing written");
    await submitted(pia);
    const fresh = (await videoOf(database, "c-pia"))!;
    assert.equal(fresh.status, "admin_review", "a new submission is allowed");
    assert.equal((await removeVideo(pia, { id: old.id })).status, 409, "a delayed withdraw with the old ID");
    assert.deepEqual(await videoOf(database, "c-pia"), fresh, "the new video is untouched");
  });
});

test("video withdraw from files_missing works; with an editor or from ready_for_editing on it is refused (409) and not offered", async () => {
  await run(async ({ database }) => {
    const pia = await player(database, "pia");
    await submitted(pia);
    const video = (await videoOf(database, "c-pia"))!;
    for (const [status, editor] of [["admin_review", "ed-1"], ["ready_for_editing", "ed-1"], ["ready_for_editing", null], ["editing", "ed-1"], ["player_review", "ed-1"], ["done", "ed-1"]] as const) {
      await database.prepare("UPDATE player_videos SET status = ?, assigned_editor_id = ? WHERE id = ?").bind(status, editor, video.id).run();
      const shown = await readCard(pia);
      assert.ok(shown.state !== "video" || !shown.video.canWithdraw, `${status} not offered`);
      assert.equal((await removeVideo(pia, { id: video.id })).status, 409, `${status} with ${editor}`);
    }
    assert.equal(await count(database, "player_videos"), 1);
    await database.prepare("UPDATE player_videos SET status = 'files_missing', assigned_editor_id = NULL, missing_files_note = 'Clip 1 is blank' WHERE id = ?").bind(video.id).run();
    assert.equal((await removeVideo(pia, { id: video.id })).status, 200, "files_missing");
    assert.equal((await database.prepare("SELECT from_status FROM player_asset_deletions").first<{ from_status: string }>())?.from_status, "files_missing");
  });
});

test("video withdraw: another player's video is a 404; bad body 400; signed out 401; another origin 403", async () => {
  await run(async ({ database }) => {
    const pia = await player(database, "pia"), olu = await player(database, "olu");
    await submitted(pia);
    const video = (await videoOf(database, "c-pia"))!;
    assert.equal((await removeVideo(olu, { id: video.id })).status, 404, "another player's ID");
    for (const body of [{}, { id: "" }, { id: video.id, contactId: "c-pia" }]) assert.equal((await removeVideo(pia, body)).status, 400, JSON.stringify(body));
    assert.equal((await removeVideo("", { id: video.id })).status, 401);
    assert.equal((await removeVideo(pia, { id: video.id }, "https://evil.test")).status, 403);
    assert.equal(await count(database, "player_videos"), 1, "untouched");
  });
});

test("video withdraw races: footage swapped between the read and the batch is a 409; a withdrawal between resolve and submit makes the submission write nothing", async () => {
  await run(async ({ database, files }) => {
    const pia = await player(database, "pia");
    await submitted(pia);
    const video = (await videoOf(database, "c-pia"))!;
    // The correction lands after the withdraw's read: its batch sees a new updated_at.
    const swapped = { prepare: (sql: string) => database.prepare(sql), batch: async (statements: D1PreparedStatement[]) => { await database.prepare("UPDATE player_videos SET updated_at = '2030-01-01T00:00:00.000Z'").run(); return database.batch(statements); } } as unknown as D1Database;
    await assert.rejects(withdrawPlayerVideo(swapped, files, "c-pia", { kind: "player", id: "pia" }, { id: video.id }), (error: Error & { status?: number }) => error.status === 409);
    assert.equal(await count(database, "player_videos"), 1);
    assert.equal(await count(database, "player_asset_deletions"), 0, "no audit row");

    // A correction (files_missing) whose key was blocked after resolveFootage: the batch writes nothing.
    await database.prepare("UPDATE player_videos SET status = 'files_missing' WHERE id = ?").bind(video.id).run();
    const fileRows = await count(database, "player_video_files"), events = await count(database, "player_video_events");
    const blocked = "videos/c-pia/ffffffffffffffffffffffffffffffff.mp4";
    await database.prepare("INSERT INTO deleted_file_keys(file_key, created_at) VALUES (?, '2026-09-03T00:00:00.000Z')").bind(blocked).run();
    const input = { photos: [{ url: LINK_PHOTO, fileKey: null }, { url: "https://example.com/p2.jpg", fileKey: null }], clips: [{ url: "/api/player/video/files/ffffffffffffffffffffffffffffffff.mp4", title: "Goal", timestamps: "", durationSeconds: 10, fileKey: blocked }], onScreenLabel: "x", clipNote: "" };
    const who = { contactId: "c-pia", name: "Player pia", cvUrl: "", videoUrl: "" }, actor = { kind: "player" as const, id: "pia" };
    await assert.rejects(submitPlayerVideo(database, who, actor, input), (error: Error & { status?: number }) => error.status === 400 && /could not be found/.test(error.message));
    assert.equal((await videoOf(database, "c-pia"))?.status, "files_missing", "the submission is unchanged");
    assert.deepEqual([await count(database, "player_video_files"), await count(database, "player_video_events")], [fileRows, events], "no file or event written");

    // A new submission with a blocked key writes no video at all.
    await database.prepare("DELETE FROM player_videos").run();
    await assert.rejects(submitPlayerVideo(database, who, actor, input), (error: Error & { status?: number }) => error.status === 400);
    assert.equal(await count(database, "player_videos"), 0);
    assert.equal(await count(database, "player_video_events"), 0);
  });
});

test("the cards: Delete CV only on an own CV the team has not passed; Withdraw submission only when the video offers it", async () => {
  const React = await import("react"), { renderToStaticMarkup } = await import("react-dom/server");
  Object.assign(globalThis, { React });
  const { CvCard } = await import("../src/components/cv-card"), { PlayerVideoDetail } = await import("../src/components/player-video-board");
  const cv = (status: "own_check" | "own_failed" | "form_sent", source: "own" | "generated", fileId?: string) => renderToStaticMarkup(React.createElement(CvCard, { cv: { status, source, note: null, hasFile: true, ...(fileId ? { fileId } : {}) }, oldLink: "" }));
  assert.match(cv("own_check", "own", FILE_ID), />Delete CV</);
  assert.match(cv("own_failed", "own", FILE_ID), />Delete CV</);
  assert.doesNotMatch(cv("form_sent", "generated"), /Delete CV/);
  assert.doesNotMatch(cv("own_check", "own"), /Delete CV/, "no file ID from the server, no button");
  const video = (canWithdraw: boolean) => renderToStaticMarkup(React.createElement(PlayerVideoDetail, { card: { state: "video", cvUrl: "", video: { status: "admin_review", onScreenLabel: "", clipNote: "", missingFilesNote: null, revisionsLeft: 3, photos: [], clips: [], finalUrl: "", revisions: [], id: "v1", canWithdraw } }, onDone: () => undefined }));
  assert.match(video(true), />Withdraw submission</);
  assert.doesNotMatch(video(false), /Withdraw submission/);
});
