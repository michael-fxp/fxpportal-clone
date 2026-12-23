import assert from "node:assert/strict";
import test from "node:test";
import { createAccountAuth } from "../src/server/account-auth";
import { ghlConfig, getPlayer, resetFieldCache } from "../src/server/ghl";
import { hashPassword } from "../src/server/password";
import { clearLocalPlayerSql, listAdminVideos, listEditingVideos, localPlayerSql, seedVideoSql } from "../src/server/videos";
import { resolveOwnContact } from "../src/server/own-contact";
import { GET as card, POST as submit } from "../src/app/api/player/video/route";
import { POST as decide } from "../src/app/api/player/video/decision/route";
import { PUT as saveYoutubeLink } from "../src/app/api/player/video/youtube/route";
import { postEntries } from "../src/server/payments-ledger";
import type { NewEntry } from "../src/server/payments-ledger";
import { adminShortlist, contactYoutube } from "../src/server/shortlist";
import { POST as watchGuide } from "../src/app/api/player/video/filming-guide/route";
import { GUIDE_REQUIRED } from "../src/lib/filming-guide";
import { POST as assign } from "../src/app/api/videos/[id]/assign/route";
import { POST as check } from "../src/app/api/videos/[id]/check/route";
import { POST as final } from "../src/app/api/videos/[id]/final/route";
import { POST as review } from "../src/app/api/videos/[id]/review/route";
import { POST as start } from "../src/app/api/videos/[id]/start/route";
import { POST as labelRoute } from "../src/app/api/videos/[id]/label/route";
import { ACTIVITY_SOURCES } from "../src/server/activity-log";
import { GET as editingBoard } from "../src/app/api/videos/editing/route";
import { GET as adminBoard } from "../src/app/api/videos/route";
import type { AdminVideo, PlayerVideoCardData } from "../src/lib/video";
import { ghlStubAnswer } from "../scripts/verify/ghl-read-stub-answer";
import { carryOverPasswords, openPortalDb } from "./portal-db";
import { attachItems } from "./video-items";

/*
 * The player's side of plan 0076 through the real route handlers, with real session cookies from a local D1. GHL is a stub on the loopback address, answered by a fake global fetch.
 * Every request is recorded, so the tests can prove GHL is only read and that nothing goes to Resend (acceptance 24).
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9", PASSWORD = "player-video-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");
/** Issue #164: Video Highlights needs an approved CV or a legacy GHL CV link; fixture players have the legacy link unless a test passes `cv: ""`. */
const LEGACY_CV = "https://example.com/legacy-cv.pdf";
const ENV = { APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", GHL_API_BASE: STUB };
const PHOTOS = ["https://example.com/p1.jpg", "https://example.com/p2.jpg"], CLIPS = [{ url: "https://youtu.be/clip1", title: "Header goal", timestamps: "0:00 - 2:00 Full spell", durationSeconds: null }];
const VALID = { photos: PHOTOS, clips: CLIPS, onScreenLabel: "Header goal", clipNote: "Jersey 9, blue" };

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

let current: D1Database;
async function run<T>(body: (database: D1Database) => Promise<T>) {
  const { proxy, database, files } = await openPortalDb();
  current = database;
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  const deferred: Promise<unknown>[] = [];
  global[CONTEXT] = { env: { ...ENV, DB: database, PORTAL_FILES: files }, cf: {}, ctx: { waitUntil: (work: Promise<unknown>) => { deferred.push(work); }, passThroughOnException: () => undefined } };
  resetFieldCache(); requests.length = 0;
  try { return await body(database); } finally { await Promise.allSettled(deferred); global[CONTEXT] = previous; await proxy.dispose(); }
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
const send = (cookie: string, body: unknown = VALID, origin = ORIGIN) => submit(request("/api/player/video", { method: "POST", cookie, body, origin }));
const decision = (cookie: string, body: unknown, origin = ORIGIN) => decide(request("/api/player/video/decision", { method: "POST", cookie, body, origin }));
const read = async (cookie: string) => await (await card(request("/api/player/video", { cookie }))).json() as PlayerVideoCardData;
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const STAFF = { review, assign, check, start, final };
/** Since issue #699 a send for final check needs all 5 items; the editor's final video and CapCut come in the body, the three others are attached here, as the editor would have uploaded them. */
async function staff(action: keyof typeof STAFF, id: string, cookie: string, body: unknown = {}) {
  if (action === "final" && typeof body === "object" && body && "finalUrl" in body) await attachItems(current, id);
  return STAFF[action](request(`/api/videos/${id}/${action}`, { method: "POST", cookie, body }), params(id));
}
const errorOf = async (response: Response) => (await response.json() as { error: string }).error;
const rowOf = async (database: D1Database, contactId: string) => database.prepare("SELECT id, status, revision_count, missing_files_note, approved_at, cv_url FROM player_videos WHERE ghl_contact_id = ?").bind(contactId).first<{ id: string; status: string; revision_count: number; missing_files_note: string | null; approved_at: string | null; cv_url: string | null }>();
const eventsOf = async (database: D1Database, id: string) => (await database.prepare("SELECT from_status, to_status, actor_id FROM player_video_events WHERE video_id = ? ORDER BY created_at, rowid").bind(id).all<{ from_status: string | null; to_status: string; actor_id: string }>()).results;
const count = async (database: D1Database, sql: string) => (await database.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).first<{ n: number }>())!.n;
const snapshot = async (database: D1Database) => JSON.stringify([(await database.prepare("SELECT * FROM player_videos ORDER BY id").all()).results, (await database.prepare("SELECT id FROM player_video_files ORDER BY id").all()).results, await count(database, "player_video_events")]);
/** Nothing went to GHL except reads, and nothing anywhere else. The Assign job (issue #696) writes only in production, so a local run skips it; its writes are proved in video-round-robin-696.test.ts. */
function assertOnlyGhlReads() {
  assert.deepEqual(requests.filter(call => call.method !== "GET"), [], "no GHL write");
  assert.deepEqual(requests.filter(call => !call.url.startsWith(STUB)), [], "no Resend call or any other host");
}
async function staffSide(database: D1Database) { return { admin: await signedIn(database, "boss", "admin"), carla: await signedIn(database, "carla", "staff", ["highlight_editors"]) }; }
/** Moves a submitted video on to Player Review, through the real staff routes. */
async function toPlayerReview(id: string, admin: string, carla: string, version = 1) {
  for (const [action, cookie, body] of [
    ...(version === 1 ? [["assign", admin, {}], ["start", carla, {}]] as const : []),
    ["final", carla, { finalUrl: `https://example.com/final-${version}.mp4`, capcutUrl: "https://example.com/capcut" }],
    ["check", admin, { decision: "pass" }],
  ] as const) assert.equal((await staff(action, id, cookie, body)).status, 200, `${action} of version ${version}`);
}

test("a full player run across the three boards: submit, missing files, correct, assign, final, check, revision, final, check, approve. GHL is only read and no mail goes out (acceptance 14, 16, 19, 20, 24)", async () => {
  await run(async database => {
    const { admin, carla } = await staffSide(database), pia = await player(database, "pia", { cv: "https://example.com/cv.pdf" });
    assert.deepEqual(await read(pia), { state: "form", cvUrl: "https://example.com/cv.pdf", label: "Player pia" });

    assert.equal((await send(pia)).status, 200);
    const row = (await rowOf(database, "c-pia"))!;
    assert.equal(row.status, "admin_review", "it goes straight to Review");
    assert.deepEqual((await eventsOf(database, row.id)).map(event => [event.from_status, event.to_status, event.actor_id]), [[null, "uploaded", "pia"], ["uploaded", "admin_review", "pia"]]);
    const board = await (await adminBoard(request("/api/videos", { cookie: admin }))).json() as { videos: AdminVideo[] };
    assert.deepEqual([board.videos[0].status, board.videos[0].playerName, board.videos[0].photos, board.videos[0].clips, board.videos[0].cvUrl], ["admin_review", "Player pia", PHOTOS, CLIPS, "https://example.com/cv.pdf"]);

    assert.equal((await staff("review", row.id, admin, { decision: "missing", note: "Second photo is blurred" })).status, 200);
    const missing = await read(pia);
    assert.ok(missing.state === "video" && missing.video.status === "files_missing" && missing.video.missingFilesNote === "Second photo is blurred", "the admin's note is on the card");
    const corrected = ["https://example.com/p1.jpg", "https://example.com/p3.jpg", "https://example.com/p4.jpg"];
    assert.equal((await send(pia, { ...VALID, photos: corrected, clipNote: "Jersey 10" })).status, 200);
    const back = (await listAdminVideos(database))[0];
    assert.deepEqual([back.id, back.status, back.photos, back.clipNote, back.missingFilesNote], [row.id, "admin_review", corrected, "Jersey 10", null], "the same video, back in Review, with the new links only");
    assert.deepEqual((await eventsOf(database, row.id)).slice(-2).map(event => [event.from_status, event.to_status]), [["files_missing", "uploaded"], ["uploaded", "admin_review"]]);

    await staff("assign", row.id, admin, {});
    let seen = await read(pia);
    assert.ok(seen.state === "video" && seen.video.finalUrl === "", "no final link yet");
    await staff("start", row.id, carla);
    await staff("final", row.id, carla, { finalUrl: "https://example.com/final-1.mp4", capcutUrl: "https://example.com/capcut" });
    seen = await read(pia);
    assert.ok(seen.state === "video" && seen.video.status === "final_review" && seen.video.finalUrl === "" && !seen.video.deliverables, "a link the admin has not checked stays hidden, and so do the other four items (issue #699)");
    await staff("check", row.id, admin, { decision: "pass" });
    seen = await read(pia);
    assert.ok(seen.state === "video" && seen.video.finalUrl === "https://example.com/final-1.mp4" && seen.video.revisionsLeft === 3);
    assert.deepEqual(seen.video.deliverables?.map(item => item.item), ["final", "capcut", "ig_reel", "ig_thumbnail", "yt_cover"], "issue #699: from Player Review on the player sees all 5 items");
    assert.ok(!JSON.stringify(seen).includes(row.id) && !JSON.stringify(seen).includes("carla"), "no video ID or editor reaches the player");

    assert.equal((await decision(pia, { decision: "revise", note: "  " })).status, 400, "a revision needs a note");
    assert.equal((await decision(pia, { decision: "revise", note: "Trim the intro" })).status, 200);
    seen = await read(pia);
    assert.ok(seen.state === "video" && seen.video.status === "revision" && seen.video.revisionsLeft === 2 && seen.video.finalUrl === "");
    const onEditing = (await listEditingVideos(database, { kind: "editor", id: "carla" }))[0];
    assert.deepEqual([onEditing.status, onEditing.latestNote, onEditing.revisionCount], ["revision", "Trim the intro", 1], "the editor gets the player's note");
    await toPlayerReview(row.id, admin, carla, 2);
    seen = await read(pia);
    assert.ok(seen.state === "video" && seen.video.finalUrl === "https://example.com/final-2.mp4", "the newest final link");

    assert.equal((await decision(pia, { decision: "approve" })).status, 200);
    seen = await read(pia);
    assert.ok(seen.state === "video" && seen.video.status === "done" && seen.video.finalUrl === "https://example.com/final-2.mp4");
    const done = (await rowOf(database, "c-pia"))!;
    assert.ok(done.approved_at);
    const editing = await (await editingBoard(request("/api/videos/editing", { cookie: carla }))).json() as { videos: { status: string }[] };
    assert.equal((await listAdminVideos(database))[0].status, "done", "Records on the admin board");
    assert.equal(editing.videos[0].status, "done", "Done on the editor board");
    assertOnlyGhlReads();
  });
});

test("refused submissions name the field and write nothing: too few or too many photos, no clip, a link that is not http or https (acceptance 15)", async () => {
  await run(async database => {
    const pia = await player(database, "pia"), before = await snapshot(database);
    const cases: [unknown, RegExp][] = [
      [{ ...VALID, photos: [PHOTOS[0]] }, /at least 2 photo/],
      [{ ...VALID, photos: [] }, /at least 2 photo/],
      [{ clips: CLIPS }, /at least 2 photo/],
      [{ ...VALID, photos: [...PHOTOS, "https://example.com/3.jpg", "https://example.com/4.jpg"] }, /at most 3 photo/],
      [{ ...VALID, clips: [] }, /at least one clip/],
      [{ photos: PHOTOS }, /at least one clip/],
      [{ ...VALID, photos: ["javascript:alert(1)", PHOTOS[1]] }, /photo link must be a full link/],
      [{ ...VALID, photos: ["data:text/html,x", PHOTOS[1]] }, /photo link must be a full link/],
      [{ ...VALID, clips: ["ftp://example.com/c.mp4"] }, /clip link must be a full link/],
      [{ ...VALID, clips: ["just some words"] }, /clip link must be a full link/],
    ];
    for (const [body, message] of cases) {
      const response = await send(pia, body);
      assert.equal(response.status, 400, JSON.stringify(body));
      assert.match(await errorOf(response), message);
    }
    assert.equal(await snapshot(database), before);
  });
});

test("no route can reach another player's video: the contact comes from the session, and a body naming a video or contact is refused (acceptance 17)", async () => {
  await run(async database => {
    const { admin, carla } = await staffSide(database), ann = await player(database, "ann"), bea = await player(database, "bea");
    assert.equal((await send(ann, { ...VALID, clipNote: "Ann's note" })).status, 200);
    const anns = (await rowOf(database, "c-ann"))!;
    await toPlayerReview(anns.id, admin, carla);

    assert.deepEqual(await read(bea), { state: "form", cvUrl: LEGACY_CV, label: "Player bea" }, "Bea sees her own empty state, nothing of Ann's");
    const before = await snapshot(database);
    for (const body of [{ decision: "approve", videoId: anns.id }, { decision: "approve", id: anns.id }, { decision: "approve", contactId: "c-ann" }, { decision: "revise", note: "x", ghl_contact_id: "c-ann" }]) {
      assert.equal((await decision(ann, body)).status, 400, "even the owner's request is refused with a named video");
      assert.equal((await decision(bea, body)).status, 400);
    }
    assert.equal((await decide(new Request(`${ORIGIN}/api/player/video/decision?id=${anns.id}&contactId=c-ann`, { method: "POST", headers: { host: "portal.test", origin: ORIGIN, cookie: bea, "content-type": "application/json" }, body: JSON.stringify({ decision: "approve" }) }))).status, 404, "a query string changes nothing: Bea has no video");
    assert.equal((await decision(bea, { decision: "approve" })).status, 404);
    for (const body of [{ ...VALID, contactId: "c-ann" }, { ...VALID, videoId: anns.id }]) assert.equal((await send(bea, body)).status, 400);
    assert.equal(await snapshot(database), before, "Ann's video is untouched");
    assert.equal((await rowOf(database, "c-bea")), null);
    assertOnlyGhlReads();
  });
});

test("the player routes: same origin, a session, the player role, and a usable contact", async () => {
  await run(async database => {
    const { admin, carla } = await staffSide(database), closer = await signedIn(database, "cole", "closer"), pia = await player(database, "pia");
    assert.equal((await card(request("/api/player/video"))).status, 401);
    assert.equal((await send("")).status, 401);
    assert.equal((await decision("", { decision: "approve" })).status, 401);
    for (const cookie of [admin, carla, closer]) {
      assert.equal((await card(request("/api/player/video", { cookie }))).status, 403);
      assert.equal((await send(cookie)).status, 403);
      assert.equal((await decision(cookie, { decision: "approve" })).status, 403);
    }
    assert.equal((await send(pia, VALID, "https://evil.test")).status, 403, "cross origin");
    assert.equal((await decision(pia, { decision: "approve" }, "https://evil.test")).status, 403, "cross origin");
    await database.prepare("UPDATE account SET must_change_password = 1 WHERE id = 'pia'").run();
    assert.equal((await send(pia)).status, 401, "a pending password change (no session while the password must change)");
    await database.prepare("UPDATE account SET must_change_password = 0 WHERE id = 'pia'").run();

    contacts["c-pia"].email = "guardian@example.test";
    assert.deepEqual(await read(pia), { state: "not_ready" }, "a contact matched through another email");
    assert.equal((await send(pia)).status, 409);
    assert.equal(await rowOf(database, "c-pia"), null);
  });
});

test("one open video: a second submission is refused, in every status past the form, and after a finished video too (acceptance 18)", async () => {
  await run(async database => {
    const { admin, carla } = await staffSide(database), pia = await player(database, "pia");
    assert.equal((await send(pia)).status, 200);
    const row = (await rowOf(database, "c-pia"))!, before = await snapshot(database);
    const second = await send(pia, { ...VALID, clipNote: "another" });
    assert.equal(second.status, 409);
    assert.match(await errorOf(second), /already have a video/);
    assert.equal(await snapshot(database), before);
    await toPlayerReview(row.id, admin, carla);
    assert.equal((await send(pia)).status, 409, "during Player Review");
    assert.equal((await decision(pia, { decision: "approve" })).status, 200);
    const third = await send(pia);
    assert.equal(third.status, 409, "a finished video does not open the form again");
    assert.match(await errorOf(third), /already complete/);
    assert.equal(await count(database, "player_videos WHERE ghl_contact_id = 'c-pia'"), 1);
  });
});

test("two submissions at once make one video, and submitting is rate limited per player", async () => {
  await run(async database => {
    const pia = await player(database, "pia"), bea = await player(database, "bea");
    const answers = await Promise.all([send(pia), send(pia)]);
    assert.deepEqual(answers.map(answer => answer.status).sort(), [200, 409]);
    assert.equal(await count(database, "player_videos WHERE ghl_contact_id = 'c-pia'"), 1);
    assert.equal(await count(database, "player_video_files"), 3, "only the winner's links");
    for (let attempt = 3; attempt <= 30; attempt++) assert.equal((await send(pia, {})).status, 400, `attempt ${attempt}`);
    assert.equal((await send(pia, {})).status, 429, "the 31st in an hour");
    assert.equal((await send(bea)).status, 200, "another player has their own count");
  });
});

test("the limit of 3: the fourth request sent straight to the route is refused and changes nothing, and the player can still approve (acceptance 20, 21)", async () => {
  await run(async database => {
    const { admin, carla } = await staffSide(database), pia = await player(database, "pia");
    await send(pia);
    const { id } = (await rowOf(database, "c-pia"))!;
    await toPlayerReview(id, admin, carla);
    for (const round of [1, 2, 3]) {
      assert.equal((await decision(pia, { decision: "revise", note: `Change ${round}` })).status, 200);
      const seen = await read(pia);
      assert.ok(seen.state === "video" && seen.video.revisionsLeft === 3 - round, `${3 - round} left`);
      await toPlayerReview(id, admin, carla, round + 1);
    }
    const before = await snapshot(database), refused = await decision(pia, { decision: "revise", note: "A fourth one" });
    assert.equal(refused.status, 409);
    assert.match(await errorOf(refused), /All 3 revision requests/);
    assert.equal(await snapshot(database), before);
    assert.equal((await rowOf(database, "c-pia"))!.revision_count, 3);
    assert.equal((await decision(pia, { decision: "approve" })).status, 200, "approving is still open");
    assert.equal((await rowOf(database, "c-pia"))!.status, "done");
  });
});

test("a move from the wrong status is refused and changes nothing, and a double click only counts once", async () => {
  await run(async database => {
    const { admin, carla } = await staffSide(database), pia = await player(database, "pia");
    await send(pia);
    const { id } = (await rowOf(database, "c-pia"))!;
    let before = await snapshot(database);
    for (const body of [{ decision: "approve" }, { decision: "revise", note: "Too early" }]) assert.equal((await decision(pia, body)).status, 409, "still in Review");
    assert.equal(await snapshot(database), before);
    await toPlayerReview(id, admin, carla);
    const [first, second] = await Promise.all([decision(pia, { decision: "revise", note: "Once" }), decision(pia, { decision: "revise", note: "Twice" })]);
    assert.deepEqual([first.status, second.status].sort(), [200, 409]);
    assert.equal((await rowOf(database, "c-pia"))!.revision_count, 1);
    before = await snapshot(database);
    assert.equal((await decision(pia, { decision: "approve" })).status, 409, "the video is with the editor again");
    assert.equal(await snapshot(database), before);
  });
});

test("a GHL video link means complete, unless the player has a video in the workflow; a legacy GHL CV link opens the form (acceptance 22, 23; issue #164)", async () => {
  await run(async database => {
    const old = await player(database, "old", { video: "https://example.com/old.mp4", cv: "https://example.com/cv.pdf" }), noCv = await player(database, "nocv", { cv: "" });
    assert.deepEqual(await read(noCv), { state: "form", cvUrl: "", label: "Player nocv" }, "issue #182: video form opens alongside CV form without waiting for an approved CV");
    assert.deepEqual(await read(old), { state: "complete", cvUrl: "https://example.com/cv.pdf", videoUrl: "https://example.com/old.mp4" });
    const refused = await send(old);
    assert.equal(refused.status, 409);
    assert.match(await errorOf(refused), /already complete/);
    assert.equal(await rowOf(database, "c-old"), null, "no form for them, on the server too");

    assert.equal((await send(noCv)).status, 200, "footage submission succeeds without an approved CV");
    contacts["c-nocv"].customFields = [{ id: "video", value: "https://example.com/late.mp4" }];
    const open = await read(noCv);
    assert.ok(open.state === "video" && open.video.status === "admin_review", "a video link set later does not strand the open video");
  });
});

test("an approved CV from plan 0075 is the CV of the player's card and of the admin card, which needs no GHL link; any other CV status leaves GHL's link; editors get neither", async () => {
  await run(async database => {
    const { admin, carla } = await staffSide(database), pia = await player(database, "pia", { cv: "" }), ola = await player(database, "ola", { cv: "https://example.com/old-cv.pdf" });
    const cvAt = async (contactId: string, status: string) => {
      await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES (?,'x','x','own',?,'cv/x.pdf','x.pdf','t','t') ON CONFLICT(contact_id) DO UPDATE SET status = excluded.status").bind(contactId, status).run();
    };
    const adminCv = async (contactId: string) => (await listAdminVideos(database)).find(video => video.contactId === contactId)?.cvUrl;
    // Issue #182: video form is open without an approved CV.
    assert.equal((await send(pia)).status, 200); assert.equal((await send(ola)).status, 200);
    for (const status of ["own_check", "own_failed", "form_sent", "for_review", "ready_for_player", "revision_requested"]) {
      await cvAt("c-pia", status); await cvAt("c-ola", status);
      assert.equal(await adminCv("c-pia"), "", `${status}: no CV yet`);
      assert.equal(await adminCv("c-ola"), "https://example.com/old-cv.pdf", `${status}: the old link stays until approval`);
      assert.equal((await read(pia) as { cvUrl: string }).cvUrl, "", status);
      assert.equal((await read(ola) as { cvUrl: string }).cvUrl, "https://example.com/old-cv.pdf", status);
    }
    await cvAt("c-pia", "approved"); await cvAt("c-ola", "approved");
    assert.equal(await adminCv("c-pia"), "/api/cv-review/c-pia/file", "plan 0113: the original for admins; a CV only in D1 no longer reads No CV, though it came after the submission");
    assert.equal(await adminCv("c-ola"), "/api/cv-review/c-ola/file", "the approved CV wins over the old GHL link");
    assert.equal((await read(pia) as { cvUrl: string }).cvUrl, "/api/player/cv/file");
    assert.equal((await rowOf(database, "c-pia"))!.cv_url, null, "the stored copy is still GHL's");
    const id = (await rowOf(database, "c-pia"))!.id;
    assert.equal((await staff("assign", id, admin, {})).status, 200);
    const editing = await (await editingBoard(request("/api/videos/editing", { cookie: carla }))).text();
    assert.ok(editing.includes("Player pia") && !editing.includes("cvUrl") && !editing.includes("cv-review"), "an editor gets no CV");
    assertOnlyGhlReads();
  });
});

test("the editor board carries no CV link, and the seed still makes every status, on a player's contact when asked", async () => {
  await run(async database => {
    const { carla } = await staffSide(database), pia = await player(database, "pia", { cv: "https://example.com/cv.pdf" });
    await database.exec(seedVideoSql({ statuses: ["player_review"], contactId: "c-pia", revisions: 3, editorId: "carla", suffix: "t" }).replaceAll("\n", " "));
    const seeded = await read(pia);
    assert.ok(seeded.state === "video" && seeded.video.status === "player_review" && seeded.video.revisionsLeft === 0 && seeded.video.finalUrl === "https://example.com/seed/final.mp4");
    const editing = await (await editingBoard(request("/api/videos/editing", { cookie: carla }))).text();
    assert.ok(editing.includes("Seed Player"));
    assert.ok(!editing.includes("cvUrl") && !editing.includes("cv.pdf"));
    await database.prepare("DELETE FROM player_videos").run();

    await database.exec(seedVideoSql({ statuses: ["uploaded"], contactId: "c-pia", suffix: "u" }).replaceAll("\n", " "));
    const uploaded = await read(pia);
    assert.ok(uploaded.state === "video" && uploaded.video.status === "uploaded");
    assert.equal((await send(pia)).status, 200, "a seeded uploaded video can go on to Review");
    assert.equal((await rowOf(database, "c-pia"))!.status, "admin_review");
  });
});

test("the local helpers: the throwaway player and the GHL read stub work with the real sign-in and `getPlayer`, and the stub refuses writes", async () => {
  await run(async database => {
    const options = { contactId: "local-video-player", email: "player@example.test", name: "Local Player", cvUrl: "", videoUrl: "https://example.com/old.mp4" };
    await database.exec(localPlayerSql({ email: options.email, name: options.name, contactId: options.contactId, passwordHash: await hashPassword(PASSWORD), now: "2026-11-06T00:00:00.000Z" }).replaceAll("\n", " "));
    const login = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: options.email, password: PASSWORD }) }));
    assert.equal(login.status, 200);
    const fetchImpl = (async (input: unknown, init?: RequestInit) => {
      const answer = ghlStubAnswer(init?.method ?? "GET", String(input).slice(STUB.length), options);
      return Response.json(answer.body, { status: answer.status });
    }) as typeof fetch;
    const config = { ...await ghlConfig(), fetchImpl };
    resetFieldCache();
    assert.equal((await getPlayer(config, options.contactId))?.videoUrl, "https://example.com/old.mp4");
    const own = await resolveOwnContact(config, database, { id: `local-player-${options.email}`, email: options.email, name: options.name });
    assert.equal(own.status, "ready");
    assert.equal(ghlStubAnswer("PUT", "/contacts/local-video-player", options).status, 405);
    assert.equal(ghlStubAnswer("POST", "/contacts/local-video-player/tags", options).status, 405);
    resetFieldCache();
    await database.exec(clearLocalPlayerSql(options.email, options.contactId).replaceAll("\n", " "));
    assert.equal(await count(database, "account WHERE role = 'player'"), 0);
  });
});

test("a portal-only (skipped-) player sends footage: the video is keyed by the stored contact ID, it is on the admin board, the upload is in their activity, another player cannot see it, and GHL is never asked", async () => {
  await run(async database => {
    const { admin } = await staffSide(database), bea = await player(database, "bea"), pia = await signedIn(database, "pia", "player"), at = "2026-09-01T10:00:00.000Z";
    await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id) VALUES ('s-pia',?,?,?,'pia@example.test','skipped-pia',?,'[]','approved','pia')")
      .bind(at, at, at, JSON.stringify({ firstName: "Pia", lastName: "Portal", playerEmail: "pia@example.test" })).run();
    assert.equal((await send(pia, VALID, "https://evil.test")).status, 403, "cross origin");
    assert.equal((await send(pia, { ...VALID, clips: ["ftp://x"] })).status, 400, "links are checked");
    // Issue #182: a portal-only player can submit footage immediately without waiting for CV approval.
    assert.deepEqual(await read(pia), { state: "form", cvUrl: "", label: "Pia Portal" });
    await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES ('skipped-pia','pia','Pia Portal','own','approved','cv/skipped-pia/x.pdf','x.pdf',?,?)").bind(at, at).run();
    assert.deepEqual(await read(pia), { state: "form", cvUrl: "/api/player/cv/file", label: "Pia Portal" });
    assert.equal((await send(pia)).status, 200);
    const board = await (await adminBoard(request("/api/videos", { cookie: admin }))).json() as { videos: AdminVideo[] };
    assert.ok(board.videos.some(video => video.contactId === "skipped-pia" && video.playerName === "Pia Portal"), "on the admin board");
    assert.equal((await read(bea)).state, "form", "another player sees only their own card");
    const { getOwnPlayerDetail } = await import("../src/server/player-detail");
    const own = await getOwnPlayerDetail(await ghlConfig(), database, { id: "pia", email: "pia@example.test", name: "pia" });
    assert.ok(own.status === "ready" && own.detail.activity.some(event => event.title === "Highlight footage sent"));
    assert.ok(!requests.some(entry => entry.url.includes("skipped-")));
  });
});

test("issue #138: GET /api/player/video sends the player's own revision requests, oldest first, with their notes, their clips and a derived state; nothing from staff or another player is inside `revisions`", async () => {
  await run(async database => {
    const { admin, carla } = await staffSide(database), pia = await player(database, "pia"), ola = await player(database, "ola");
    for (const cookie of [pia, ola]) assert.equal((await send(cookie)).status, 200);
    const { id } = (await rowOf(database, "c-pia"))!, other = (await rowOf(database, "c-ola"))!.id;
    await toPlayerReview(id, admin, carla);
    let seen = await read(pia);
    assert.ok(seen.state === "video");
    assert.deepEqual(seen.video.revisions, [], "no request yet");
    await toPlayerReview(other, admin, carla);
    assert.equal((await decision(ola, { decision: "revise", note: "OLA-PRIVATE-NOTE" })).status, 200);

    assert.equal((await decision(pia, { decision: "revise", note: "Trim the intro.\n<b>Not bold</b>" })).status, 200);
    // The editor's next cut is returned by the admin with a staff note before it reaches the player again.
    assert.equal((await staff("final", id, carla, { finalUrl: "https://example.com/final-x.mp4", capcutUrl: "https://example.com/capcut-secret" })).status, 200);
    assert.equal((await staff("check", id, admin, { decision: "return", note: "STAFF-SECRET-NOTE" })).status, 200);
    await toPlayerReview(id, admin, carla, 2);
    const late = { url: "https://youtu.be/lategoal", title: "Late goal", timestamps: "", durationSeconds: null }, untitled = { ...late, url: "https://youtu.be/volley", title: "Volley" }; // A clip without a title is an upload (unit test in player-revisions.test.ts).
    const added = await decision(pia, { decision: "revise", note: "Add my late goal", clips: [late, untitled] });
    assert.equal(added.status, 200, await added.clone().text());

    seen = await read(pia);
    assert.ok(seen.state === "video");
    const revisions = seen.video.revisions;
    assert.deepEqual(revisions.map(({ number, note, clips, state }) => ({ number, note, clips, state })), [
      { number: 1, note: "Trim the intro.\n<b>Not bold</b>", clips: [], state: "returned" },
      { number: 2, note: "Add my late goal", clips: [{ title: "Late goal", url: late.url }, { title: "Volley", url: untitled.url }], state: "with_editor" },
    ]);
    assert.ok(revisions.every(revision => /^\d{4}-\d{2}-\d{2}T/.test(revision.requestedAt)));
    const inside = JSON.stringify(revisions), whole = JSON.stringify(seen);
    for (const hidden of ["STAFF-SECRET-NOTE", "capcut", "carla", "boss", "Name ", "final-", "OLA-PRIVATE-NOTE", "ola", id, other, "actor", "c-pia"]) assert.ok(!inside.includes(hidden), `revisions carry no ${hidden}`);
    for (const hidden of ["STAFF-SECRET-NOTE", "capcut", "carla", "OLA-PRIVATE-NOTE", "c-ola", id, other]) assert.ok(!whole.includes(hidden), `the response carries no ${hidden}`);
    assert.deepEqual(Object.keys(revisions[0]).sort(), ["clips", "note", "number", "requestedAt", "state"]);
    assertOnlyGhlReads();
  });
});

/* ---------- Issue #367: the 2-minute minimum and the on-screen label from the CV, through the real routes ---------- */

const linkClip = (timestamps: string) => ({ url: "https://youtu.be/clip1", title: "Match", timestamps });
const cvAnswers = (database: D1Database, contactId: string, answers: Record<string, unknown>) =>
  database.prepare("INSERT INTO player_cv_answers(contact_id, answers, revision, portal_flow, updated_at) VALUES (?, ?, 1, 1, '2026-12-01T10:00:00.000Z') ON CONFLICT(contact_id) DO UPDATE SET answers = excluded.answers")
    .bind(contactId, JSON.stringify({ name: "", position: "", personal: { dob: "" }, ...answers })).run();
const label = (id: string, cookie: string, decision: unknown) => labelRoute(request(`/api/videos/${id}/label`, { method: "POST", cookie, body: { decision } }), params(id));

test("issue #367: links count their timestamp ranges: 1:59 is refused with the total named and nothing stored, 2:00 is accepted", async () => {
  await run(async database => {
    const pia = await player(database, "pia");
    const short = await send(pia, { ...VALID, clips: [linkClip("0:00 - 1:00 first half"), { ...linkClip("1:10-2:09"), url: "https://youtu.be/clip2" }] });
    assert.equal(short.status, 400, "1:59 of link times");
    assert.match(await errorOf(short), /Your clips add up to 1:59\. Send at least 2:00 of footage/);
    assert.equal(await count(database, "player_videos"), 0, "a refusal stores nothing");
    assert.equal((await send(pia, { ...VALID, clips: [linkClip("no times here")] })).status, 400, "a link with no times it can read counts 0:00");
    const ok = await send(pia, { ...VALID, clips: [linkClip("0:00 - 1:00 first half"), { ...linkClip("1:10-2:10"), url: "https://youtu.be/clip2" }] });
    assert.equal(ok.status, 200, "2:00 of link times");
    assertOnlyGhlReads();
  });
});

test("issue #367: the label is built from the CV, follows its primary position, is never typed by the player, and a free-text label sent before is kept", async () => {
  await run(async database => {
    const { admin, carla } = await staffSide(database), pia = await player(database, "pia");
    await cvAnswers(database, "c-pia", { name: "Pia Cruz", position: "ST, RW", personal: { dob: "2007-04-12" } });
    let seen = await read(pia);
    assert.ok(seen.state === "form" && seen.label === "Pia Cruz · ST · 2007", "the form shows the CV label");
    await cvAnswers(database, "c-pia", { name: "Pia Cruz", position: "CM, ST", personal: { dob: "2007-04-12" } });
    seen = await read(pia);
    assert.ok(seen.state === "form" && seen.label === "Pia Cruz · CM · 2007", "a new primary position changes the label");

    assert.equal((await send(pia, { ...VALID, onScreenLabel: "Typed by hand" })).status, 200, "a free-text label from an older page is ignored, not refused");
    const id = (await rowOf(database, "c-pia"))!.id;
    let board = (await listAdminVideos(database))[0];
    assert.deepEqual([board.onScreenLabel, board.labelSuggestion ?? null], ["Pia Cruz · CM · 2007", null]);
    assert.equal((await database.prepare("SELECT on_screen_label, label_from_cv FROM player_videos WHERE id = ?").bind(id).first<{ on_screen_label: string; label_from_cv: number }>())!.on_screen_label, "Pia Cruz · CM · 2007", "stored at send");
    await cvAnswers(database, "c-pia", { name: "Pia Cruz", position: "CAM", personal: { dob: "2007-04-12" } });
    board = (await listAdminVideos(database))[0];
    assert.equal(board.onScreenLabel, "Pia Cruz · CAM · 2007", "an open video follows the CV");
    await staff("assign", id, admin, {});
    const editing = (await listEditingVideos(database, { kind: "editor", id: "carla" }))[0];
    assert.equal(editing.onScreenLabel, "Pia Cruz · CAM · 2007", "the editor board gets the same label");
    assert.ok(!("labelSuggestion" in editing), "an editor gets no suggestion data");
    void carla;

    // A video sent before #367 keeps its free-text label, whatever the CV says.
    await database.exec(seedVideoSql({ statuses: ["editing"], suffix: "old", contactId: "c-old", playerName: "Old Player" }).replaceAll("\n", " "));
    await cvAnswers(database, "c-old", { name: "Old Player", position: "GK", personal: { dob: "2001-01-01" } });
    const old = (await listAdminVideos(database)).find(video => video.contactId === "c-old")!;
    const stored = await database.prepare("SELECT on_screen_label FROM player_videos WHERE ghl_contact_id = 'c-old'").first<{ on_screen_label: string }>();
    assert.equal(old.onScreenLabel, stored!.on_screen_label, "the old label is unchanged");
    assertOnlyGhlReads();
  });
});

test("issue #367: a suggested label waits for the admin doing the footage check: approve makes it the label, decline goes back to the CV label, each logged with who and when", async () => {
  await run(async database => {
    const { admin, carla } = await staffSide(database), pia = await player(database, "pia"), bea = await player(database, "bea");
    await cvAnswers(database, "c-pia", { name: "Pia Cruz", position: "ST", personal: { dob: "2007-04-12" } });
    assert.equal((await send(pia, { ...VALID, labelSuggestion: "x".repeat(121) })).status, 400, "a suggestion is at most 120 characters");
    assert.equal((await send(pia, { ...VALID, labelSuggestion: "  Pia Cruz · Striker · 2007  " })).status, 200);
    const id = (await rowOf(database, "c-pia"))!.id;
    let video = (await listAdminVideos(database)).find(item => item.id === id)!;
    assert.deepEqual([video.onScreenLabel, video.labelSuggestion], ["Pia Cruz · ST · 2007", { text: "Pia Cruz · Striker · 2007", state: "suggested", decidedBy: null, decidedAt: null }], "the CV label stays until approved");
    let mine = await read(pia);
    assert.ok(mine.state === "video" && mine.video.labelSuggestion?.state === "suggested" && !("decidedBy" in mine.video.labelSuggestion), "the player sees where it stands, without staff names");

    assert.equal((await label(id, carla, "approve")).status, 403, "an editor cannot decide");
    assert.equal((await label(id, pia, "approve")).status, 403, "the player cannot decide");
    assert.equal((await label(id, admin, "maybe")).status, 400, "only approve or decline");
    assert.equal((await label(id, admin, "approve")).status, 200);
    assert.equal((await label(id, admin, "decline")).status, 409, "decided once");
    video = (await listAdminVideos(database)).find(item => item.id === id)!;
    assert.equal(video.onScreenLabel, "Pia Cruz · Striker · 2007", "approved: the label is the suggestion");
    assert.equal(video.labelSuggestion?.state, "approved");
    assert.equal(video.labelSuggestion?.decidedBy, "Name boss");
    mine = await read(pia);
    assert.ok(mine.state === "video" && mine.video.onScreenLabel === "Pia Cruz · Striker · 2007");

    await cvAnswers(database, "c-bea", { name: "Bea Lim", position: "CB", personal: { dob: "2006-02-02" } });
    assert.equal((await send(bea, { ...VALID, labelSuggestion: "Bea the Wall" })).status, 200);
    const beaId = (await rowOf(database, "c-bea"))!.id;
    assert.equal((await label(beaId, admin, "decline")).status, 200);
    const declined = (await listAdminVideos(database)).find(item => item.id === beaId)!;
    assert.deepEqual([declined.onScreenLabel, declined.labelSuggestion?.state], ["Bea Lim · CB · 2006", "declined"], "declined: back to the CV label");

    const sql = ACTIVITY_SOURCES.filter(source => source.key === "video").map(source => source.sql).join(" UNION ALL ");
    const rows = (await database.prepare(`SELECT * FROM (${sql})`).all<Record<string, unknown>>()).results.filter(row => String(Object.values(row)[0]).startsWith("video-label-"));
    assert.deepEqual(rows.map(row => [Object.values(row)[3], Object.values(row)[8]]).sort(), [["label_approved", "boss"], ["label_declined", "boss"]], "each decision is in the activity log with who made it");
    assert.ok(rows.every(row => typeof Object.values(row)[1] === "string" && String(Object.values(row)[1]).startsWith("20")), "and when");
    assert.equal((await label("missing-video", admin, "approve")).status, 404);
    assertOnlyGhlReads();
  });
});

/* ---------- Issue #228: the filming guide gate through the real routes ---------- */

const GUIDE = "https://media.example.test/filming-guide.mp4";
const setGuide = (database: D1Database, value: string | null) => value === null
  ? database.prepare("DELETE FROM portal_settings WHERE key = 'filming_guide_video_url'").run()
  : database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES ('filming_guide_video_url', ?, '2026-12-01', 'boss') ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(value).run();
const watched = (cookie: string, body: unknown = { watched: true }, origin = ORIGIN) => watchGuide(request("/api/player/video/filming-guide", { method: "POST", cookie, body, origin }));

test("issue #228: with no guide set the gate is off and the form is as before; with one, a new form is locked until the player watches and ticks, then opens without a reload", async () => {
  await run(async database => {
    const pia = await player(database, "pia");
    assert.deepEqual(await read(pia), { state: "form", cvUrl: LEGACY_CV, label: "Player pia" }, "no setting: no `guide` on the card");
    assert.equal((await watched(pia)).status, 409, "no guide to watch yet");

    await setGuide(database, GUIDE);
    assert.deepEqual(await read(pia), { state: "form", cvUrl: LEGACY_CV, label: "Player pia", guide: { videoUrl: GUIDE, watchedAt: null } });
    const refused = await send(pia);
    assert.equal(refused.status, 409, "the server holds a first submission until the guide is watched");
    assert.equal(await errorOf(refused), GUIDE_REQUIRED);
    assert.equal(await rowOf(database, "c-pia"), null);

    const first = await watched(pia), body = await first.json() as { stored: boolean; watchedAt: string };
    assert.equal(first.status, 200);
    assert.equal(body.stored, true);
    const card = await read(pia);
    assert.ok(card.state === "form" && card.guide?.watchedAt === body.watchedAt, "the next read (any device) has the time");
    assert.equal((await send(pia)).status, 200, "the submission goes through once watched");
    assertOnlyGhlReads();
  });
});

test("issue #228: the tick is the session's own account only, same origin, idempotent, and refuses any other body", async () => {
  await run(async database => {
    const pia = await player(database, "pia"), ola = await player(database, "ola"), { admin } = await staffSide(database);
    await setGuide(database, GUIDE);
    assert.equal((await watched("")).status, 401, "signed out");
    assert.equal((await watched(pia, { watched: true }, "https://evil.test")).status, 403, "cross-origin");
    assert.equal((await watched(admin)).status, 403, "staff have no guide to tick");
    for (const body of [{}, { watched: false }, { watched: true, accountId: "ola" }, { watched: "yes" }]) assert.equal((await watched(pia, body)).status, 400, JSON.stringify(body));
    assert.equal(await count(database, "player_filming_guide"), 0, "nothing stored by a refused tick");

    const one = await (await watched(pia)).json() as { stored: boolean; watchedAt: string };
    const two = await (await watched(pia)).json() as { stored: boolean; watchedAt: string };
    assert.deepEqual([one.stored, two.stored, two.watchedAt], [true, false, one.watchedAt], "a second tick keeps the first time");
    assert.deepEqual((await database.prepare("SELECT account_id, video_url FROM player_filming_guide").all()).results, [{ account_id: "pia", video_url: GUIDE }], "pia's own account only");
    assert.equal(await count(database, "plan_events WHERE kind = 'filming_guide_watched' AND submission_id = 's-pia' AND actor_user_id = 'pia'"), 1, "one evidence row on pia's registration");
    const olaCard = await read(ola);
    assert.ok(olaCard.state === "form" && olaCard.guide?.watchedAt === null, "another player is still locked");
  });
});

test("issue #228: never gated: a video in the workflow (any status), a GHL video, a files-missing resubmission and a revision request", async () => {
  await run(async database => {
    const { admin } = await staffSide(database), pia = await player(database, "pia"), old = await player(database, "old", { video: "https://example.com/old.mp4" });
    assert.equal((await send(pia)).status, 200, "sent before the gate was switched on");
    await setGuide(database, GUIDE);
    const sent = await read(pia);
    assert.ok(sent.state === "video" && !("guide" in sent), "a video record: no gate on the card");
    assert.ok(!("guide" in await read(old)), "a GHL video: complete, no gate");

    const row = (await rowOf(database, "c-pia"))!;
    assert.equal((await staff("review", row.id, admin, { decision: "missing", note: "Clip 1 is private" })).status, 200);
    assert.equal((await send(pia)).status, 200, "a files-missing resubmission is not gated");
    assert.equal(await count(database, "player_filming_guide"), 0, "and nothing was ticked");

    await database.exec(seedVideoSql({ statuses: ["player_review"], contactId: "c-ola", suffix: "r" }).replaceAll("\n", " "));
    const ola = await player(database, "ola");
    assert.equal((await decision(ola, { decision: "revise", note: "Use the second goal", clips: [{ url: "https://youtu.be/second-goal", title: "Second goal" }] })).status, 200, "a revision request is not gated");
  });
});

test("issue #228: clip links are YouTube only on the server; photo links keep any https link; a revision's added clips follow the same rule", async () => {
  await run(async database => {
    const pia = await player(database, "pia");
    const refused = await send(pia, { ...VALID, clips: [{ ...CLIPS[0], url: "https://drive.google.com/file/d/abc/view" }] });
    assert.equal(refused.status, 400);
    assert.match(await errorOf(refused), /YouTube link/);
    assert.equal(await rowOf(database, "c-pia"), null);
    assert.equal((await send(pia, { ...VALID, photos: ["https://drive.google.com/p1.jpg", "https://example.com/p2.jpg"], clips: [{ ...CLIPS[0], url: "https://www.youtube.com/shorts/abc123" }] })).status, 200);
    await database.exec(seedVideoSql({ statuses: ["player_review"], contactId: "c-ola", suffix: "y" }).replaceAll("\n", " "));
    const ola = await player(database, "ola");
    const revision = await decision(ola, { decision: "revise", note: "Add this", clips: [{ url: "https://vimeo.com/123", title: "Goal" }] });
    assert.equal(revision.status, 400);
    assert.match(await errorOf(revision), /YouTube link/);
  });
});

/**
 * Issue #701: the YouTube step after the player approves the video. It is on the card only once the video is Done and `shortlist_v1` is on; the link is the confirmation (the route refuses anything
 * that is not a YouTube video link); once it is saved the card says where the player goes by payment: the settle date for a balance, the Shortlist form's coming-soon card for paid in full.
 */
test("issue #701: the YouTube step shows only once the video is approved and shortlist_v1 is on; the saved link opens the step that follows by payment", async () => {
  await run(async database => {
    const { admin, carla } = await staffSide(database), pia = await player(database, "pia");
    const setting = (value: string) => database.prepare("INSERT INTO portal_settings(key, value, updated_at) VALUES ('shortlist_v1', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(value, "2026-12-01T00:00:00.000Z").run();
    const youtubeOf = async () => { const seen = await read(pia); assert.equal(seen.state, "video"); return seen.state === "video" ? seen.youtube : undefined; };
    const link = (url: unknown) => saveYoutubeLink(request("/api/player/video/youtube", { method: "PUT", cookie: pia, body: { url } }));
    await setting("on");
    assert.equal((await send(pia)).status, 200);
    const row = (await rowOf(database, "c-pia"))!;
    assert.equal(await youtubeOf(), undefined, "submitted: no step yet");
    await toPlayerReview(row.id, admin, carla);
    assert.equal(await youtubeOf(), undefined, "in Player Review, not approved: no step yet");
    assert.equal((await link("https://youtu.be/dQw4w9WgXcQ")).status, 409, "and no link can be saved yet");
    assert.equal((await decision(pia, { decision: "approve" })).status, 200);

    await setting("off");
    assert.equal(await youtubeOf(), undefined, "approved with the setting off: today's card");
    assert.equal((await link("https://youtu.be/dQw4w9WgXcQ")).status, 404);
    await setting("on");
    assert.deepEqual(await youtubeOf(), { url: "" }, "approved with the setting on: the step, with no link and nothing after it");
    const seen = await read(pia);
    assert.ok(seen.state === "video" && seen.video.deliverables?.map(item => item.item).sort().join() === "capcut,final,ig_reel,ig_thumbnail,yt_cover", "the files for YouTube are on the card");

    for (const bad of ["", "not a link", "https://vimeo.com/123", "https://www.youtube.com/channel/UCabcdefghijklmnopqrstu", "http://www.youtube.com/watch?v=dQw4w9WgXcQ", 42]) {
      const refused = await link(bad);
      assert.equal(refused.status, 400, String(bad));
      assert.equal(await errorOf(refused), "Use the link of your highlights video on YouTube");
    }
    assert.equal(await count(database, "player_video_youtube"), 0, "nothing saved by a refused link");
    for (const good of ["https://youtu.be/dQw4w9WgXcQ?si=abc", "https://www.youtube.com/shorts/dQw4w9WgXcQ", "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5s"]) {
      assert.equal((await link(good)).status, 200, good);
      assert.deepEqual(await youtubeOf(), { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }, "paid status unknown (no price): saved, nothing follows");
    }
    assert.equal(await count(database, "plan_events WHERE kind = 'youtube_link_set'"), 3, "each save is logged on the registration");
    assert.equal(await contactYoutube(database, "c-pia"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "staff read it where issue #297 shows it: the Players table");
    assert.equal((await adminShortlist({ database }, "c-pia"))?.youtubeUrl, "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "and Player Detail's Shortlist card");

    // A balance: the settle date follows, with the amount left.
    const entry = (entryId: string, type: NewEntry["type"], amountMinor: number, relatedEntryId?: string): NewEntry => ({
      entryId, type, submissionId: "s-pia", currency: "EUR", amountMinor, actorUserId: "boss", at: "2026-12-02T10:00:00.000Z", ...(relatedEntryId ? { relatedEntryId } : {}), ...(type === "price" ? {} : { paidOn: "2026-12-02" }),
    });
    await postEntries(database, [entry("price", "price", 120000), entry("pay1", "payment_reported", 40000), entry("ver1", "payment_verified", 40000, "pay1")]);
    const owing = await youtubeOf();
    assert.ok(owing?.next?.kind === "settle" && owing.next.owingMinor === 80000 && owing.next.card.canSet, "a balance of 800: the settle date is asked");
    // Paid in full: the Shortlist form is coming.
    await postEntries(database, [entry("pay2", "payment_reported", 80000), entry("ver2", "payment_verified", 80000, "pay2")]);
    assert.deepEqual((await youtubeOf())?.next, { kind: "shortlist", form: null });
    assertOnlyGhlReads();
  });
});
