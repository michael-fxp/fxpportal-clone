import assert from "node:assert/strict";
import test from "node:test";
import { crc32 as nodeCrc32 } from "node:zlib";
import { createAccountAuth } from "../src/server/account-auth";
import { resetFieldCache } from "../src/server/ghl";
import { hashPassword } from "../src/server/password";
import { POST as submit } from "../src/app/api/player/video/route";
import { POST as upload } from "../src/app/api/player/video/upload/route";
import { GET as mediaZipRoute } from "../src/app/api/videos/[id]/media.zip/route";
import { GET as mediaCheckRoute } from "../src/app/api/videos/[id]/media/route";
import { PLAN_HEADER, mediaZipGate, withoutPlanHeader } from "../src/server/media-zip-gate";
import { MEDIA_ZIP_LINKS, linksText, mediaZipName } from "../src/server/video-media-zip";
import { originalFileName } from "../src/server/video-files";
import { carryOverPasswords, openPortalDb } from "./portal-db";
import { readZip } from "./zip-read";

/*
 * Issue #697: Download all. The player's own file names are kept (x-file-name, then R2 object metadata, then the row's file_name), `GET /api/videos/<id>/media.zip` streams the photos and clips of one video
 * into a store-only ZIP, and only the video's assigned editor or an admin gets it. Real route handlers, real session cookies, a local D1 and R2 (wrangler's simulator); GHL is a stub as in player-video-upload.test.ts.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9", PASSWORD = "player-video-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");
const ENV = { APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", GHL_API_BASE: STUB };

const contacts: Record<string, Record<string, unknown>> = {};
const realFetch = globalThis.fetch;
test.before(() => {
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input), method = init?.method ?? "GET";
    if (!url.startsWith(STUB)) throw new Error("Network is off in tests.");
    const path = url.slice(STUB.length);
    if (method === "GET" && path.startsWith("/locations/")) return Response.json({ customFields: [{ id: "cv", name: "Approved CV Link" }, { id: "video", name: "Video Highlight" }] });
    const contact = contacts[decodeURIComponent(path.replace("/contacts/", ""))];
    return contact ? Response.json({ contact }) : new Response("missing", { status: 400 });
  }) as typeof fetch;
});
test.after(() => { globalThis.fetch = realFetch; });

async function run<T>(body: (database: D1Database) => Promise<T>) {
  const { proxy, database, files } = await openPortalDb();
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env: { ...ENV, DB: database, PORTAL_FILES: files }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  resetFieldCache();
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
async function player(database: D1Database, id: string) {
  const cookie = await signedIn(database, id, "player"), at = "2026-09-01T10:00:00.000Z";
  contacts[`c-${id}`] = { id: `c-${id}`, type: "customer", contactName: `Player ${id}`, email: `${id}@example.test`, tags: [], customFields: [{ id: "cv", value: "" }, { id: "video", value: "" }] };
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id) VALUES (?,?,?,?,?,?,'{}','[]','approved',?)")
    .bind(`s-${id}`, at, at, at, `${id}@example.test`, `c-${id}`, id).run();
  return cookie;
}
const request = (path: string, { method = "GET", body, cookie = "" }: { method?: string; body?: unknown; cookie?: string } = {}) => {
  const headers: Record<string, string> = { host: "portal.test", origin: ORIGIN };
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`${ORIGIN}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
};
const bucket = () => (globalThis as unknown as Record<symbol, { env: { PORTAL_FILES: R2Bucket } }>)[CONTEXT].env.PORTAL_FILES;

const png = (seed: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, seed, seed + 1, seed + 2, seed + 3]);
const mp4 = (seed: number) => new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, seed, seed + 1, seed + 2, seed + 3]);
/** The player's upload: `name` goes in `x-file-name` percent-encoded, as the browser sends it. */
async function uploaded(cookie: string, bytes: Uint8Array, type: string, name?: string) {
  const headers: Record<string, string> = { host: "portal.test", origin: ORIGIN, "content-type": type, "content-length": String(bytes.byteLength), cookie };
  if (name !== undefined) headers["x-file-name"] = encodeURIComponent(name);
  const response = await upload(new Request(`${ORIGIN}/api/player/video/upload`, { method: "POST", headers, body: bytes }));
  assert.equal(response.status, 200, `upload of ${name ?? "an unnamed file"}`);
  return await response.json() as { id: string; url: string; kind: string };
}
const download = (cookie: string, id: string) => mediaZipRoute(request(`/api/videos/${id}/media.zip`, { cookie }), { params: Promise.resolve({ id }) });
const check = (cookie: string, id: string) => mediaCheckRoute(request(`/api/videos/${id}/media`, { cookie }), { params: Promise.resolve({ id }) });
/** The log lines of the refused downloads while `body` runs. */
async function refusals(body: () => Promise<unknown>) {
  const lines: Record<string, unknown>[] = [], warn = console.warn;
  console.warn = (line: string) => { lines.push(JSON.parse(line)); };
  try { await body(); } finally { console.warn = warn; }
  return lines;
}
const archive = async (response: Response) => new Uint8Array(await response.arrayBuffer());
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

test("the player's file names are kept: x-file-name, cleaned, into the object's metadata and then the row; a file sent without one has none", async () => {
  await run(async database => {
    const pia = await player(database, "pia");
    const named = await uploaded(pia, png(1), "image/png", "My Face.png"), unsafe = await uploaded(pia, png(2), "image/png", "../../etc/Selfie: me?.PNG"), bare = await uploaded(pia, png(3), "image/png");
    assert.equal((await bucket().head(`videos/c-pia/${named.id}`))?.customMetadata?.fileName, "My Face.png", "kept as object metadata");
    assert.equal((await bucket().head(`videos/c-pia/${unsafe.id}`))?.customMetadata?.fileName, "Selfie me .PNG", "no folders, no characters a file system refuses");
    assert.equal((await bucket().head(`videos/c-pia/${bare.id}`))?.customMetadata?.fileName, undefined, "no name sent: none stored");
    const clip = await uploaded(pia, mp4(1), "video/mp4", "Training.mp4");
    const sent = await submit(request("/api/player/video", { method: "POST", cookie: pia, body: {
      photos: [named.url, unsafe.url, bare.url], clips: [{ url: clip.url, title: "", timestamps: "0:05 - 0:10 Dribbling", durationSeconds: 130 }], onScreenLabel: "", clipNote: "",
    } }));
    assert.equal(sent.status, 200);
    const rows = (await database.prepare("SELECT kind, file_name FROM player_video_files ORDER BY kind DESC, rowid").all<{ kind: string; file_name: string | null }>()).results;
    assert.deepEqual(rows.map(row => [row.kind, row.file_name || null]), [["photo", "My Face.png"], ["photo", "Selfie me .PNG"], ["photo", null], ["clip", "Training.mp4"]], "the row keeps the name, or none");
  });
  assert.equal(originalFileName(null), "");
  assert.equal(originalFileName("%E0%A4%A"), "", "a broken escape is no name");
  assert.equal(originalFileName(encodeURIComponent("Zoë – clip.mp4")), "Zoë – clip.mp4");
  const long = originalFileName(encodeURIComponent(`${"x".repeat(300)}.mp4`));
  assert.ok(long.length === 150 && long.endsWith(".mp4"), "cut to 150 characters, the extension kept");
});

test("media.zip: every uploaded photo and clip under its own name (a repeat as (2), a nameless one as Clip 1), links in links.txt, bytes and CRCs exact", async () => {
  await run(async database => {
    const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]), boss = await signedIn(database, "boss", "admin"), pia = await player(database, "pia");
    const photos = [png(10), png(20)], clips = [mp4(10), mp4(20)];
    const one = await uploaded(pia, photos[0], "image/png", "My Face.png"), two = await uploaded(pia, photos[1], "image/png", "my face.PNG");
    const clipOne = await uploaded(pia, clips[0], "video/mp4"), clipTwo = await uploaded(pia, clips[1], "video/mp4", "Training: session 1.mp4");
    const sent = await submit(request("/api/player/video", { method: "POST", cookie: pia, body: {
      photos: [one.url, two.url, "https://example.com/p3.jpg"], onScreenLabel: "", clipNote: "",
      clips: [
        { url: clipOne.url, title: "", timestamps: "0:05 - 0:10 Good one-on-one dribbling", durationSeconds: 70 },
        { url: clipTwo.url, title: "", timestamps: "0:01 - 0:05 Strong finish", durationSeconds: 70 },
        { url: "https://youtu.be/abc", title: "Header goal", timestamps: "0:00 - 0:45\n0:50 - 0:55 Second header", durationSeconds: 3000, linkKind: "full" },
      ],
    } }));
    assert.equal(sent.status, 200);
    const video = (await database.prepare("SELECT id, player_name FROM player_videos WHERE ghl_contact_id = 'c-pia'").first<{ id: string; player_name: string }>())!;
    await database.prepare("UPDATE player_videos SET assigned_editor_id = 'carla', status = 'editing' WHERE id = ?").bind(video.id).run();

    for (const cookie of [carla, boss]) {
      const response = await download(cookie, video.id);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-type"), "application/zip");
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
      const name = mediaZipName(video.player_name);
      assert.equal(response.headers.get("content-disposition"), `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`);
      const bytes = await archive(response);
      assert.equal(response.headers.get("content-length"), String(bytes.byteLength), "issue #716: the length is stated, so worker.ts can send it past OpenNext");
      const { entries, wideEnd } = readZip(bytes);
      assert.equal(wideEnd, false);
      assert.deepEqual(entries.map(entry => entry.name), ["My Face.png", "my face (2).PNG", "Clip 1.mp4", "Training session 1.mp4", MEDIA_ZIP_LINKS], "photos, then clips, each under its name, then the links");
      assert.deepEqual(entries.slice(0, 4).map(entry => hex(entry.data)), [photos[0], photos[1], clips[0], clips[1]].map(hex), "the bytes of each file");
      for (const entry of entries) { assert.equal(entry.crc, nodeCrc32(entry.data), `${entry.name}: CRC`); assert.equal(entry.method, 0, "stored"); }
      const links = new TextDecoder().decode(entries[4].data);
      assert.equal(links, linksText([
        { kind: "photo", url: "https://example.com/p3.jpg", title: null, timestamps: null, file_key: null, file_name: null, label: "Photo 3" },
        { kind: "clip", url: "https://youtu.be/abc", title: "Header goal", timestamps: "0:00 - 0:45\n0:50 - 0:55 Second header", link_kind: "full", file_key: null, file_name: null, label: "Clip 3" },
      ]));
      assert.ok(links.includes("Photo 3\n  https://example.com/p3.jpg") && links.includes("Clip 3: Header goal\n  https://youtu.be/abc\n  Type: Full video\n  Times: 0:00 - 0:45; 0:50 - 0:55 Second header"), "each link with its title, kind and times");
    }
  });
});

test("media.zip: only the assigned editor and an admin; another editor, a missing video and a held player's video are 404, a player 403, signed out 401", async () => {
  await run(async database => {
    const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]), dan = await signedIn(database, "dan", "staff", ["highlight_editors"]), boss = await signedIn(database, "boss", "admin");
    const pia = await player(database, "pia"), olu = await player(database, "olu");
    const photo = await uploaded(pia, png(5), "image/png", "a.png"), clip = await uploaded(pia, mp4(5), "video/mp4", "b.mp4");
    assert.equal((await submit(request("/api/player/video", { method: "POST", cookie: pia, body: {
      photos: [photo.url, "https://example.com/p.jpg"], onScreenLabel: "", clipNote: "", clips: [{ url: clip.url, title: "", timestamps: "0:05 - 0:10 Goal", durationSeconds: 130 }],
    } }))).status, 200);
    const id = (await database.prepare("SELECT id FROM player_videos WHERE ghl_contact_id = 'c-pia'").first<{ id: string }>("id"))!;
    await database.prepare("UPDATE player_videos SET assigned_editor_id = 'carla', status = 'editing' WHERE id = ?").bind(id).run();

    assert.equal((await download(carla, id)).status, 200, "the assigned editor");
    assert.equal((await download(boss, id)).status, 200, "an admin");
    assert.equal((await download(dan, id)).status, 404, "another editor sees no such video");
    assert.equal((await download(boss, "no-such-video")).status, 404);
    for (const cookie of [pia, olu]) assert.equal((await download(cookie, id)).status, 403, "a player is not staff");
    assert.equal((await download("", id)).status, 401, "signed out");

    for (const [cookie, status] of [[carla, 200], [boss, 200], [dan, 404], [pia, 403], [olu, 403], ["", 401]] as const) assert.equal((await check(cookie, id)).status, status, "the check before the download has the same rule (issue #759)");

    // New footage of a held player (waiting for funds, no invoice details yet) answers as missing. Issue #819: a video that already has an editor stays open to them and the admin.
    const at = "2026-09-01T10:00:00.000Z";
    await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,flow_version) VALUES ('s-held',?,?,?,'held@example.test','c-held','{}','[]','awaiting_payment',2)").bind(at, at, at).run();
    await database.prepare("INSERT INTO player_videos(id,ghl_contact_id,player_name,status,assigned_editor_id,on_screen_label,clip_note,created_at,updated_at) VALUES ('v-held','c-held','Held','admin_review',NULL,'','',?,?)").bind(at, at).run();
    assert.equal((await download(carla, "v-held")).status, 404, "held player");
    assert.equal((await download(boss, "v-held")).status, 404, "held player, even to an admin");
    await database.prepare("UPDATE player_videos SET assigned_editor_id = 'carla', status = 'editing' WHERE id = 'v-held'").run();
    for (const cookie of [carla, boss]) assert.equal((await download(cookie, "v-held")).status, 200, "a video with an editor");
  });
});

test("issue #820: what the archive holds never leaves the Worker: every form of the address, with a header from outside, answers the ZIP and no R2 key", async () => {
  await run(async database => {
    const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]), pia = await player(database, "pia");
    const photo = await uploaded(pia, png(5), "image/png", "a.png"), clip = await uploaded(pia, mp4(5), "video/mp4", "b.mp4");
    assert.equal((await submit(request("/api/player/video", { method: "POST", cookie: pia, body: {
      photos: [photo.url, "https://example.com/p.jpg"], onScreenLabel: "", clipNote: "", clips: [{ url: clip.url, title: "", timestamps: "0:05 - 0:10 Goal", durationSeconds: 130 }],
    } }))).status, 200);
    const id = (await database.prepare("SELECT id FROM player_videos WHERE ghl_contact_id = 'c-pia'").first<{ id: string }>("id"))!;
    await database.prepare("UPDATE player_videos SET assigned_editor_id = 'carla', status = 'editing' WHERE id = ?").bind(id).run();
    const route = (sent: Request) => mediaZipRoute(sent, { params: Promise.resolve({ id }) });
    const forged = (path: string, value: string, init: { method?: string; range?: string } = {}) => {
      const plain = request(path, { method: init.method, cookie: carla }), headers = new Headers(plain.headers);
      headers.set(PLAN_HEADER, value);
      if (init.range) headers.set("range", init.range);
      return new Request(plain, { headers });
    };
    const isZip = async (response: Response, what: string) => {
      const bytes = await archive(response);
      assert.deepEqual([response.status, response.headers.get("content-type")], [200, "application/zip"], what);
      assert.deepEqual(readZip(bytes).entries.map(entry => entry.name), ["a.png", "b.mp4", MEDIA_ZIP_LINKS], what);
      assert.ok(!Buffer.from(bytes).includes("c-pia") && !JSON.stringify([...response.headers]).includes("c-pia"), `${what}: no contact id`);
    };
    const base = `/api/videos/${id}`, forms = [`${base}/media.zip`, `${base}/media.zip/`, `${base}//media.zip//`, `/api//videos/${id}/media.zip`, `${base}/media%2Ezip`, `${base}/%6Dedia.zip`, `${base}/MEDIA.ZIP`, `${base}/media.zip.rsc`];
    for (const value of ["1", "", "0b7e1f5a-1111-4111-8111-111111111111"]) await isZip(await route(forged(forms[0], value)), `the route alone, header "${value}"`);
    for (const path of forms) {
      let asked = "";
      // The Worker entry: the header from outside is taken off, then the gate asks the route.
      const answer = await mediaZipGate(withoutPlanHeader(forged(path, "1")), bucket(), sent => { asked = sent.headers.get(PLAN_HEADER) ?? ""; return route(sent); });
      assert.ok(answer, `${path} goes through the gate`);
      await isZip(answer, path);
      assert.match(asked, /^[0-9a-f-]{36}$/, "a new ticket each time");
      await isZip(await route(forged(path, asked)), `${path}, with a ticket used before`);
    }
    await isZip((await mediaZipGate(forged(forms[0], "1", { range: "bytes=0-10" }), bucket(), route))!, "a Range request");
    const head = (await mediaZipGate(forged(forms[0], "1", { method: "HEAD" }), bucket(), route))!;
    assert.deepEqual([head.status, head.headers.get("content-type"), Number(head.headers.get("content-length")) > 0, await head.text()], [200, "application/zip", true, ""], "a HEAD has the headers alone");
    assert.equal(withoutPlanHeader(forged(forms[0], "1")).headers.has(PLAN_HEADER), false);
  });
});

test("media.zip: a withdrawn file (issue #163) and one gone from the bucket are left out; with no files the ZIP is still valid, with links only links.txt", async () => {
  await run(async database => {
    const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]), pia = await player(database, "pia");
    const first = await uploaded(pia, png(30), "image/png", "keep.png"), second = await uploaded(pia, png(40), "image/png", "withdrawn.png"), third = await uploaded(pia, png(50), "image/png", "lost.png"), clip = await uploaded(pia, mp4(30), "video/mp4", "clip.mp4");
    assert.equal((await submit(request("/api/player/video", { method: "POST", cookie: pia, body: {
      photos: [first.url, second.url, third.url], onScreenLabel: "", clipNote: "", clips: [{ url: clip.url, title: "", timestamps: "0:05 - 0:10 Goal", durationSeconds: 130 }],
    } }))).status, 200);
    const id = (await database.prepare("SELECT id FROM player_videos WHERE ghl_contact_id = 'c-pia'").first<{ id: string }>("id"))!;
    await database.prepare("UPDATE player_videos SET assigned_editor_id = 'carla', status = 'editing' WHERE id = ?").bind(id).run();
    await database.prepare("INSERT INTO deleted_file_keys(file_key,created_at) VALUES (?, '2026-11-02T00:00:00.000Z')").bind(`videos/c-pia/${second.id}`).run();
    await bucket().delete(`videos/c-pia/${third.id}`);
    const { entries } = readZip(await archive(await download(carla, id)));
    assert.deepEqual(entries.map(entry => entry.name), ["keep.png", "clip.mp4"], "withdrawn and missing files are not in the archive");
    assert.deepEqual(await (await check(carla, id)).json(), { missing: ["withdrawn.png", "lost.png"] }, "and the check names them (issue #759)");
    const zipAfter = (missing: string) => mediaZipRoute(request(`/api/videos/${id}/media.zip?missing=${missing}&ticket=0b7e1f5a-1111-4111-8111-111111111111`, { cookie: carla }), { params: Promise.resolve({ id }) });
    assert.equal((await zipAfter("2")).status, 200, "the same files as at the check");
    const changed = await zipAfter("1");
    assert.deepEqual([changed.status, await changed.json(), changed.headers.get("set-cookie")], [409, { error: "The files changed just now. Try again." }, null], "a file that went after the check is never left out in silence");
    await database.prepare("UPDATE player_video_files SET file_name = NULL WHERE file_name = 'lost.png'").run();
    assert.deepEqual(await (await check(carla, id)).json(), { missing: ["withdrawn.png", "Photo 3"] }, "a file with no name is named as its tile");

    await database.prepare("DELETE FROM player_video_files WHERE video_id = ?").bind(id).run();
    const empty = readZip(await archive(await download(carla, id)));
    assert.deepEqual(empty.entries, [], "no files: an empty but valid ZIP");
    await database.prepare("INSERT INTO player_video_files(id,video_id,kind,url,created_at) VALUES ('l1',?, 'clip','https://youtu.be/z','2026-11-02T00:00:00.000Z')").bind(id).run();
    assert.deepEqual(readZip(await archive(await download(carla, id))).entries.map(entry => entry.name), [MEDIA_ZIP_LINKS], "a link alone: only links.txt");
  });
});

test("issue #759: a refused or failed download logs its status and reason, with no id, name or cookie; storage that cannot be read is a failure, not a missing file", async () => {
  await run(async database => {
    const carla = await signedIn(database, "carla", "staff", ["highlight_editors"]), dan = await signedIn(database, "dan", "staff", ["highlight_editors"]), pia = await player(database, "pia");
    const photo = await uploaded(pia, png(60), "image/png", "a.png"), clip = await uploaded(pia, mp4(60), "video/mp4", "b.mp4");
    assert.equal((await submit(request("/api/player/video", { method: "POST", cookie: pia, body: {
      photos: [photo.url, "https://example.com/p.jpg"], onScreenLabel: "", clipNote: "", clips: [{ url: clip.url, title: "", timestamps: "0:05 - 0:10 Goal", durationSeconds: 130 }],
    } }))).status, 200);
    const id = (await database.prepare("SELECT id FROM player_videos WHERE ghl_contact_id = 'c-pia'").first<{ id: string }>("id"))!;
    await database.prepare("UPDATE player_videos SET assigned_editor_id = 'carla', status = 'editing' WHERE id = ?").bind(id).run();
    const line = (step: string, status: number, reason: string) => ({ event: "video_download_refused", step, status, reason, dest: "none" });

    assert.deepEqual(await refusals(async () => { await download("", id); await download(dan, id); await download(pia, id); await check("", id); }), [
      line("file", 401, "no_session_cookie"), line("file", 404, "not_their_video"), line("file", 403, "no_editor_access"), line("check", 401, "no_session_cookie"),
    ]);
    const spoofed = request(`/api/videos/${id}/media`, {});
    spoofed.headers.set("sec-fetch-dest", "someone@example.test");
    assert.deepEqual(await refusals(() => mediaCheckRoute(spoofed, { params: Promise.resolve({ id }) })), [{ ...line("check", 401, "no_session_cookie"), dest: "other" }], "a header's own text never reaches the log");
    await database.prepare("DELETE FROM session WHERE userId = 'dan'").run();
    assert.deepEqual(await refusals(() => download(dan, id)), [line("file", 401, "session_ended")], "the browser sent a cookie, but its session is over");

    const files = bucket(), global = globalThis as unknown as Record<symbol, { env: { PORTAL_FILES: unknown } }>;
    global[CONTEXT].env.PORTAL_FILES = { head: async () => { throw new Error("storage is down"); } };
    try {
      assert.deepEqual(await refusals(async () => {
        const answer = await check(carla, id);
        assert.deepEqual([answer.status, await answer.json()], [500, { error: "The files could not be downloaded." }]);
      }), [line("check", 500, "failed")]);
    } finally { global[CONTEXT].env.PORTAL_FILES = files; }
  });
});

test("issue #759: the ZIP answers the page's ticket with a cookie named after it, and only a ticket of the page's shape", async () => {
  await run(async database => {
    const boss = await signedIn(database, "boss", "admin"), at = "2026-09-01T10:00:00.000Z";
    await database.prepare("INSERT INTO player_videos(id,ghl_contact_id,player_name,status,on_screen_label,clip_note,created_at,updated_at) VALUES ('v-t','c-t','Tia','editing','','',?,?)").bind(at, at).run();
    const cookieFor = async (ticket: string) => (await mediaZipRoute(request(`/api/videos/v-t/media.zip?ticket=${encodeURIComponent(ticket)}`, { cookie: boss }), { params: Promise.resolve({ id: "v-t" }) })).headers.get("set-cookie");
    assert.equal(await cookieFor("0b7e1f5a-1111-4111-8111-111111111111"), "fxp_zip_0b7e1f5a-1111-4111-8111-111111111111=1; Path=/; Max-Age=60; SameSite=Strict");
    for (const bad of ["", "short", "a=1; Domain=evil.example", "x".repeat(65)]) assert.equal(await cookieFor(bad), null, bad);
    assert.equal((await download("", "v-t")).headers.get("set-cookie"), null, "a refusal never says the download started");
  });
});
