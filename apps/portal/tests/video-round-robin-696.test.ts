import assert from "node:assert/strict";
import test from "node:test";
import { nextInRotation } from "../src/lib/editor-rotation";
import { assignEditor, listAdminVideos, listEditingVideos } from "../src/server/videos";
import { VIDEO_GHL_RETRY_BASE_MS, VIDEO_GHL_TRIES, runVideoGhlWrite, runVideoGhlWrites } from "../src/server/video-ghl-writes";
import type { VideoGhlDeps } from "../src/server/video-ghl-writes";
import { ASSIGN_TAGS, OWNER_UNMATCHED, ghlUserFor, ownerWarning, stepsDue } from "../src/server/video-ghl-payload";
import { resetUsersCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { approvedCv, openPortalDb } from "./portal-db";

/*
 * Issue #696 (epic #703): the Highlight Editor is picked by true round robin (a pointer in D1, written in the batch of the assignment), and after the assignment is saved a retried job
 * writes the tags, the contact type and the Owner to the player's GHL contact. A local D1 and a fake GHL (its fetch, on a dead port). No network, no real GHL call.
 */
const boss = { kind: "admin" as const, id: "boss" };
const T0 = "2026-12-22T00:00:00.000Z", NOW = Date.parse(T0), LOCATION = "loc-696";
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
/** The console.error lines of a run, parsed, to prove what is logged (event names and codes only). */
async function logged<T>(work: () => Promise<T>): Promise<{ result: T; lines: string[] }> {
  const lines: string[] = [], error = console.error, log = console.log;
  console.error = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); }; console.log = () => undefined;
  try { return { result: await work(), lines }; } finally { console.error = error; console.log = log; }
}

async function editors(database: D1Database, rows: readonly (readonly [id: string, role: string, status: string, hub: boolean])[]) {
  for (const [id, role, status, hub] of rows) {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES (?,?,?,?,?,1,0)").bind(id, `Name ${id}`, `${id}@Example.test`, role, status).run();
    if (hub) await database.prepare("INSERT INTO user_hub_access(user_id,hub) VALUES (?,'highlight_editors')").bind(id).run();
  }
}
const POOL = [["boss", "admin", "active", false], ["a", "staff", "active", true], ["b", "staff", "active", true], ["c", "staff", "active", true], ["gone", "staff", "disabled", true], ["nohub", "staff", "active", false], ["pia", "player", "active", true]] as const;
async function video(database: D1Database, id: string, status = "admin_review", contact = `contact-${id}`) {
  await database.prepare("INSERT INTO player_videos(id,ghl_contact_id,player_name,status,on_screen_label,clip_note,created_at,updated_at) VALUES (?,?,?,?,'Header goal','Jersey 9','2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z')").bind(id, contact, `Player ${id}`, status).run();
  await approvedCv(database, contact);
  await database.prepare("INSERT INTO player_video_files(id,video_id,kind,url,created_at) VALUES (?,?,'photo','https://example.com/p.jpg','2026-12-01T00:00:00.000Z')").bind(`file-${id}`, id).run();
}
const editorOf = async (database: D1Database, id: string) => (await database.prepare("SELECT assigned_editor_id e FROM player_videos WHERE id=?").bind(id).first<{ e: string | null }>())?.e;
const pointer = async (database: D1Database) => (await database.prepare("SELECT last_editor_id p FROM video_editor_rotation WHERE id=1").first<{ p: string | null }>())?.p ?? null;
const jobOf = (database: D1Database, id: string) => database.prepare("SELECT * FROM video_ghl_writes WHERE video_id=?").bind(id).first<Record<string, unknown>>();
const assign = (database: D1Database, id: string, at = T0) => assignEditor(database, id, boss, {}, at);
const handover = (editorId: string, expectedEditorId: string, expectedStatus: "ready_for_editing" | "editing" | "revision" = "ready_for_editing") => ({ action: "reassign" as const, editorId, expectedEditorId, expectedStatus });
/** Interleave a competing write after validation and immediately before the atomic batch. */
function beforeBatch(database: D1Database, change: () => Promise<unknown>): D1Database {
  return new Proxy(database, { get(target, key) {
    if (key === "batch") return async (statements: D1PreparedStatement[]) => { await change(); return target.batch(statements); };
    const value = Reflect.get(target, key);
    return typeof value === "function" ? value.bind(target) : value;
  } });
}

test("nextInRotation: the next ID after the last, wrapping; a vanished last editor is skipped over; a new one joins in ID order; none is null", () => {
  assert.equal(nextInRotation(["b", "a", "c"], null), "a", "the first by ID when nothing was assigned");
  assert.equal(nextInRotation(["a", "b", "c"], "a"), "b");
  assert.equal(nextInRotation(["a", "b", "c"], "c"), "a", "after the last one it wraps");
  assert.equal(nextInRotation(["a", "c"], "b"), "c", "an editor who left the list (b) does not stall the rotation");
  assert.equal(nextInRotation(["a", "b", "c"], "z"), "a", "a pointer past every ID wraps");
  assert.equal(nextInRotation(["a", "a2", "b"], "a"), "a2", "a new editor joins at the place their ID sorts to");
  assert.equal(nextInRotation(["only"], "only"), "only");
  assert.equal(nextInRotation([], "a"), null);
});

test("payload helpers: the owner is matched by email ignoring case; no match for an empty email; the steps due follow the progress", () => {
  const users = [{ id: "u1", email: "Alice@Example.test" }, { id: "u2", email: "" }];
  assert.equal(ghlUserFor(users, "  alice@example.TEST ")?.id, "u1");
  assert.equal(ghlUserFor(users, ""), undefined, "an empty email never matches a user with an empty email");
  assert.equal(ghlUserFor(users, "bob@example.test"), undefined);
  assert.deepEqual([...ASSIGN_TAGS], ["pro_pathway", "cv_complete"]);
  const none = { tags_done_at: null, type_done_at: null, owner_done_at: null };
  assert.deepEqual(stepsDue({ with_tags: 1, ...none }), ["tags", "type", "owner"]);
  assert.deepEqual(stepsDue({ with_tags: 0, ...none }), ["owner"], "a reassign owes the Owner only");
  assert.deepEqual(stepsDue({ with_tags: 1, tags_done_at: "t", type_done_at: null, owner_done_at: null }), ["type", "owner"]);
  assert.deepEqual(stepsDue({ with_tags: 1, tags_done_at: "t", type_done_at: "t", owner_done_at: "t" }), []);
  assert.equal(ownerWarning("a@example.test"), "Owner not set in GHL: no GHL user for a@example.test");
});

test("round robin: A, B, C, A whatever each editor has open; a disabled editor and one without the hub are skipped; a new editor joins; the pointer goes with the assignment", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await editors(database, POOL);
    // `a` already has two open videos: the old fewest-open rule would never have picked it.
    for (const open of ["o1", "o2"]) { await video(database, open, "editing"); await database.prepare("UPDATE player_videos SET assigned_editor_id='a' WHERE id=?").bind(open).run(); }
    const seen: string[] = [];
    for (const id of ["v1", "v2", "v3", "v4"]) { await video(database, id); await assign(database, id); seen.push((await editorOf(database, id))!); assert.equal(await pointer(database), seen.at(-1), "the pointer is the editor just assigned"); }
    assert.deepEqual(seen, ["a", "b", "c", "a"]);
    // b is disabled: the rotation goes on from a to c, then a, then c.
    await database.prepare("UPDATE account SET status='disabled' WHERE id='b'").run();
    const skipped: string[] = [];
    for (const id of ["v5", "v6", "v7"]) { await video(database, id); await assign(database, id); skipped.push((await editorOf(database, id))!); }
    assert.deepEqual(skipped, ["c", "a", "c"]);
    // b is back, and a new editor "a2" joins: the order is a, a2, b, c. The pointer is c, so the next four go a, a2, b, c.
    await database.prepare("UPDATE account SET status='active' WHERE id='b'").run();
    await editors(database, [["a2", "staff", "active", true]]);
    const joined: string[] = [];
    for (const id of ["v8", "v9", "v10", "v11"]) { await video(database, id); await assign(database, id); joined.push((await editorOf(database, id))!); }
    assert.deepEqual(joined, ["a", "a2", "b", "c"]);
    // The editor who was last loses the hub: the next video goes to the editor after their place.
    await database.prepare("DELETE FROM user_hub_access WHERE user_id='c'").run();
    await video(database, "v12"); await assign(database, "v12");
    assert.equal(await editorOf(database, "v12"), "a", "c left the list, so after c wraps to a");
    // A handover is an explicit choice: it leaves the pointer where it was.
    const before = await pointer(database);
    await assignEditor(database, "v12", boss, handover("b", "a"), T0);
    assert.equal(await editorOf(database, "v12"), "b");
    assert.equal(await pointer(database), before);
    assert.equal((await database.prepare("SELECT count(*) n FROM player_video_events WHERE video_id='v12' AND event_kind='assigned'").first<{ n: number }>())?.n, 1);
  } finally { await proxy.dispose(); }
});

test("no eligible editor: the assignment is refused with no event, no move and the pointer untouched", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await editors(database, [["boss", "admin", "active", false], ["gone", "staff", "disabled", true], ["nohub", "staff", "active", false]]);
    await video(database, "none");
    await assert.rejects(assign(database, "none"), (error: Error & { status?: number }) => error.status === 409 && /No eligible editors/.test(error.message));
    assert.equal(await editorOf(database, "none"), null);
    assert.equal((await database.prepare("SELECT count(*) n FROM player_video_events WHERE video_id='none'").first<{ n: number }>())?.n, 0);
    assert.equal(await pointer(database), null);
    assert.equal(await jobOf(database, "none"), null, "no GHL job without an assignment");
  } finally { await proxy.dispose(); }
});

test("concurrent assigns never take the same next editor: three at once go to three different editors and the next one continues the rotation", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await editors(database, POOL);
    const ids = ["p1", "p2", "p3"];
    for (const id of ids) await video(database, id);
    await Promise.all(ids.map(id => assign(database, id)));
    const picked = await Promise.all(ids.map(id => editorOf(database, id)));
    assert.deepEqual([...picked].sort(), ["a", "b", "c"], "each editor got exactly one of the three");
    const last = (await database.prepare("SELECT new_editor_id e FROM player_video_events WHERE event_kind='assigned' ORDER BY rowid DESC LIMIT 1").first<{ e: string }>())?.e;
    assert.equal(await pointer(database), last, "the pointer is the editor of the last committed assignment");
    assert.equal((await database.prepare("SELECT count(*) n FROM player_video_events WHERE event_kind='assigned'").first<{ n: number }>())?.n, 3, "one event for each assignment");
    // The rotation is whole: three more, again at once, give each editor exactly one more.
    const more = ["p4", "p5", "p6"];
    for (const id of more) await video(database, id);
    await Promise.all(more.map(id => assign(database, id)));
    assert.deepEqual([...(await Promise.all(more.map(id => editorOf(database, id))))].sort(), ["a", "b", "c"]);
    // The same video twice at once still assigns once.
    await video(database, "same");
    const twice = await Promise.allSettled([assign(database, "same"), assign(database, "same")]);
    assert.equal(twice.filter(row => row.status === "fulfilled").length, 1);
    assert.equal((await database.prepare("SELECT count(*) n FROM player_video_events WHERE video_id='same'").first<{ n: number }>())?.n, 1);
  } finally { await proxy.dispose(); }
});

test("an assignment that writes nothing leaves the pointer and the job alone (eligibility lost between the pick and the batch)", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await editors(database, [["boss", "admin", "active", false], ["a", "staff", "active", true]]);
    await video(database, "lost");
    await assert.rejects(assignEditor(beforeBatch(database, () => database.prepare("DELETE FROM user_hub_access WHERE user_id='a'").run()), "lost", boss, {}, T0), (error: Error & { status?: number }) => error.status === 409);
    assert.equal(await pointer(database), null);
    assert.equal(await editorOf(database, "lost"), null);
    assert.equal(await jobOf(database, "lost"), null);
    assert.equal((await database.prepare("SELECT count(*) n FROM player_video_events WHERE video_id='lost'").first<{ n: number }>())?.n, 0);
  } finally { await proxy.dispose(); }
});

/** The fake GHL: the location's users, the tags endpoint and the contact PUT. Every request is recorded; `failures` answers the first requests of a kind with an error. */
function fakeGhl(users: { id: string; email: string }[] = [{ id: "ghl-a", email: "A@example.TEST" }, { id: "ghl-b", email: "b@example.test" }]) {
  const state = { users, calls: [] as { method: string; path: string; body?: Record<string, unknown> }[], failTags: 0, failType: 0, failOwner: 0, failUsers: 0, readOnly: false };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url), method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    state.calls.push({ method, path: url.pathname + url.search, body });
    if (url.pathname === "/users/" && method === "GET") { if (state.failUsers > 0) { state.failUsers--; return reply({ message: "Forbidden" }, 403); } return reply({ users: state.users.map(user => ({ ...user, name: "Someone" })) }); }
    if (/^\/contacts\/[^/]+\/tags$/.test(url.pathname) && method === "POST") { if (state.failTags > 0) { state.failTags--; return reply({ message: "Bad" }, 400); } return reply({ tags: body?.tags }); }
    if (/^\/contacts\/[^/]+$/.test(url.pathname) && method === "PUT") {
      if (body && "type" in body && state.failType > 0) { state.failType--; return reply({ message: "property type should not exist" }, 422); }
      if (body && "assignedTo" in body && state.failOwner > 0) { state.failOwner--; return reply({ message: "Server error" }, 500); }
      return reply({ contact: { id: url.pathname.split("/")[2] } });
    }
    return reply({ message: "not found" }, 404);
  };
  const config = async (): Promise<GhlConfig> => ({ token: "ghl-test-token", locationId: LOCATION, contactType: "customer", fetchImpl, baseUrl: "http://127.0.0.1:9", readOnly: state.readOnly });
  return { state, config, requests: () => state.calls.map(call => `${call.method} ${call.path}`), writes: () => state.calls.filter(call => call.method !== "GET") };
}
const deps = (database: D1Database, ghl: ReturnType<typeof fakeGhl>, clock: { now: number }, environment: VideoGhlDeps["environment"] = "production"): VideoGhlDeps => ({ database, ghl: ghl.config, environment, now: () => clock.now });
const withWorld = async (run: (world: { database: D1Database; ghl: ReturnType<typeof fakeGhl>; clock: { now: number } }) => Promise<void>, users?: { id: string; email: string }[]) => {
  resetUsersCache();
  const { proxy, database } = await openPortalDb();
  try { await editors(database, POOL); await run({ database, ghl: fakeGhl(users), clock: { now: NOW } }); } finally { await proxy.dispose(); }
};

test("first assignment: the job adds pro_pathway and cv_complete, sets the contact type to customer and sets Owner to the GHL user with the editor's email (any case), nothing else", async () => {
  await withWorld(async ({ database, ghl, clock }) => {
    await video(database, "v1", "admin_review", "contact-1");
    await assign(database, "v1");
    assert.equal(await editorOf(database, "v1"), "a");
    assert.equal((await jobOf(database, "v1"))?.with_tags, 1, "queued by the assignment's own batch");
    assert.equal(ghl.state.calls.length, 0, "the assignment itself calls nothing");
    const { result, lines } = await logged(() => runVideoGhlWrite(deps(database, ghl, clock), "v1"));
    assert.equal(result, "done");
    assert.deepEqual(ghl.writes(), [
      { method: "POST", path: "/contacts/contact-1/tags", body: { tags: ["pro_pathway", "cv_complete"] } },
      { method: "PUT", path: "/contacts/contact-1", body: { type: "customer" } },
      { method: "PUT", path: "/contacts/contact-1", body: { assignedTo: "ghl-a" } },
    ]);
    assert.deepEqual(ghl.requests().filter(call => call.startsWith("GET")), [`GET /users/?locationId=${LOCATION}`], "the users list is read once");
    const job = await jobOf(database, "v1");
    assert.ok(job?.done_at && job.tags_done_at && job.type_done_at && job.owner_done_at);
    assert.equal(job?.last_error, null);
    assert.ok(lines.every(line => !line.includes("@") && !line.includes("example.test")), "no address in any log line");
    // A second run does nothing: the job is complete.
    assert.equal(await runVideoGhlWrite(deps(database, ghl, clock), "v1"), "busy");
    assert.equal(ghl.writes().length, 3);
    assert.equal((await listAdminVideos(database)).find(row => row.id === "v1")?.ownerWarning, undefined);
  });
});

test("reassign: Owner follows the new editor and nothing else is written; tags and type are not sent again", async () => {
  await withWorld(async ({ database, ghl, clock }) => {
    await video(database, "v1", "admin_review", "contact-1");
    await assign(database, "v1");
    await quietly(() => runVideoGhlWrite(deps(database, ghl, clock), "v1"));
    ghl.state.calls.length = 0;
    await assignEditor(database, "v1", boss, handover("b", "a"), T0);
    const queued = await jobOf(database, "v1");
    assert.equal(queued?.editor_id, "b");
    assert.equal(queued?.done_at, null, "the Owner is owed again");
    assert.ok(queued?.tags_done_at && queued.type_done_at, "what was written stays written");
    assert.equal(await quietly(() => runVideoGhlWrite(deps(database, ghl, clock), "v1")), "done");
    assert.deepEqual(ghl.writes(), [{ method: "PUT", path: "/contacts/contact-1", body: { assignedTo: "ghl-b" } }]);
  });
});

test("a reassign of a video assigned before this feature owes the Owner only; one whose first job never wrote the tags still owes them", async () => {
  await withWorld(async ({ database, ghl, clock }) => {
    await video(database, "old", "editing", "contact-old");
    await database.prepare("UPDATE player_videos SET assigned_editor_id='a', assigned_at=? WHERE id='old'").bind(T0).run();
    await assignEditor(database, "old", boss, handover("b", "a", "editing"), T0);
    assert.equal((await jobOf(database, "old"))?.with_tags, 0);
    await quietly(() => runVideoGhlWrite(deps(database, ghl, clock), "old"));
    assert.deepEqual(ghl.writes().map(call => call.body), [{ assignedTo: "ghl-b" }]);
    // A fresh assignment whose job is still pending when the video is handed over keeps owing the tags and the type.
    ghl.state.calls.length = 0;
    await video(database, "new", "admin_review", "contact-new");
    await assign(database, "new");
    await assignEditor(database, "new", boss, handover("c", "a"), T0);
    const job = await jobOf(database, "new");
    assert.equal(job?.with_tags, 1);
    assert.equal(job?.editor_id, "c");
    ghl.state.users = [{ id: "ghl-c", email: "c@example.test" }];
    resetUsersCache();
    await quietly(() => runVideoGhlWrite(deps(database, ghl, clock), "new"));
    assert.deepEqual(ghl.writes().map(call => call.body), [{ tags: ["pro_pathway", "cv_complete"] }, { type: "customer" }, { assignedTo: "ghl-c" }]);
  });
});

test("no GHL user has the editor's email: the assignment stands, tags and type are written, the admin board shows the warning (the editor board does not), logged by event name only; the job finds the user later", async () => {
  await withWorld(async ({ database, ghl, clock }) => {
    await video(database, "v1", "admin_review", "contact-1");
    await assign(database, "v1");
    ghl.state.users = [{ id: "ghl-x", email: "someone-else@example.test" }];
    const { result, lines } = await logged(() => runVideoGhlWrite(deps(database, ghl, clock), "v1"));
    assert.equal(result, "retry");
    assert.equal(await editorOf(database, "v1"), "a", "the assignment is not rolled back");
    assert.deepEqual(ghl.writes().map(call => call.body), [{ tags: ["pro_pathway", "cv_complete"] }, { type: "customer" }], "no Owner without a match");
    const job = await jobOf(database, "v1");
    assert.equal(job?.last_error, OWNER_UNMATCHED);
    assert.equal(job?.attempts, 1);
    assert.ok(lines.includes(JSON.stringify({ event: "video_ghl_owner_unmatched" })), "an event name and nothing else");
    assert.ok(lines.every(line => !line.includes("@")), "no address in any log line");
    const card = (await listAdminVideos(database)).find(row => row.id === "v1");
    assert.equal(card?.ownerWarning, "Owner not set in GHL: no GHL user for a@Example.test");
    const editorCard = (await listEditingVideos(database, boss)).find(row => row.id === "v1");
    assert.equal(JSON.stringify(editorCard).includes("a@Example.test"), false, "the editor's address never reaches the editor board");
    assert.equal("ownerWarning" in (editorCard ?? {}), false);
    // The job is retried after 15 minutes: the user has been added in GHL, so the Owner is set (only the owner step is repeated) and the warning goes.
    assert.equal(await runVideoGhlWrite(deps(database, ghl, clock), "v1"), "busy", "not due yet");
    clock.now += VIDEO_GHL_RETRY_BASE_MS;
    ghl.state.users = [{ id: "ghl-a", email: "a@example.test" }];
    resetUsersCache(); ghl.state.calls.length = 0;
    assert.equal(await quietly(() => runVideoGhlWrites(deps(database, ghl, clock))), 1);
    assert.deepEqual(ghl.writes().map(call => call.body), [{ assignedTo: "ghl-a" }]);
    assert.equal((await listAdminVideos(database)).find(row => row.id === "v1")?.ownerWarning, undefined);
  });
});

test("a GHL failure is retried with backoff and the assignment is never rolled back; the 5th failure gives up, logged with codes only", async () => {
  await withWorld(async ({ database, ghl, clock }) => {
    await video(database, "v1", "admin_review", "contact-1");
    await assign(database, "v1");
    ghl.state.failTags = 99;
    const all: string[] = [];
    for (let attempt = 1; attempt <= VIDEO_GHL_TRIES; attempt++) {
      const { result, lines } = await logged(() => runVideoGhlWrite(deps(database, ghl, clock), "v1"));
      all.push(...lines);
      assert.equal(result, attempt < VIDEO_GHL_TRIES ? "retry" : "failed");
      const job = await jobOf(database, "v1");
      assert.equal(job?.attempts, attempt);
      assert.match(String(job?.last_error), /^tags:ghl_400/);
      if (attempt < VIDEO_GHL_TRIES) {
        assert.equal(job?.next_at, new Date(clock.now + VIDEO_GHL_RETRY_BASE_MS * 2 ** (attempt - 1)).toISOString(), "15, 30, 60, 120 minutes");
        assert.equal(await runVideoGhlWrite(deps(database, ghl, clock), "v1"), "busy", "waits for its time");
        clock.now += VIDEO_GHL_RETRY_BASE_MS * 2 ** (attempt - 1);
      }
    }
    assert.ok((await jobOf(database, "v1"))?.failed_at);
    assert.ok(all.some(line => line.includes("video_ghl_write_gave_up")), "the give-up is logged");
    assert.ok(all.every(line => !line.includes("@") && !line.includes("example.test")));
    assert.equal(await editorOf(database, "v1"), "a", "the assignment stands");
    assert.equal(await runVideoGhlWrite(deps(database, ghl, { now: clock.now + 10 * 86_400_000 }), "v1"), "busy", "no sixth try");
    const callsAfter = ghl.state.calls.length;
    assert.equal(await quietly(() => runVideoGhlWrites(deps(database, ghl, { now: clock.now + 10 * 86_400_000 }))), 0);
    assert.equal(ghl.state.calls.length, callsAfter, "a job given up is never sent again by the cron");
  });
});

test("a refusal of the contact type never keeps the Owner from being set, and a retry repeats only the step that failed", async () => {
  await withWorld(async ({ database, ghl, clock }) => {
    await video(database, "v1", "admin_review", "contact-1");
    await assign(database, "v1");
    ghl.state.failType = 1;
    assert.equal(await quietly(() => runVideoGhlWrite(deps(database, ghl, clock), "v1")), "retry");
    const job = await jobOf(database, "v1");
    assert.ok(job?.tags_done_at && !job.type_done_at && job.owner_done_at, "tags and Owner written, the type owed");
    assert.equal(job?.last_error, "type:ghl_422");
    assert.equal((await listAdminVideos(database)).find(row => row.id === "v1")?.ownerWarning, undefined, "no owner warning when the user was found");
    clock.now += VIDEO_GHL_RETRY_BASE_MS; ghl.state.calls.length = 0;
    assert.equal(await quietly(() => runVideoGhlWrite(deps(database, ghl, clock), "v1")), "done");
    assert.deepEqual(ghl.writes().map(call => call.body), [{ type: "customer" }]);
  });
});

test("the write gate: staging and local runs skip the job for good (logged, no request, never sent later); production waits with no try counted; a portal-only contact is never written", async () => {
  await withWorld(async ({ database, ghl, clock }) => {
    await video(database, "stg", "admin_review", "contact-stg");
    await assign(database, "stg");
    ghl.state.readOnly = true;
    const staging = await logged(() => runVideoGhlWrite(deps(database, ghl, clock, "staging"), "stg"));
    assert.equal(staging.result, "skipped");
    assert.ok(staging.lines.some(line => line.includes("video_ghl_write_skipped") && line.includes("staging_read_only")));
    assert.equal(ghl.state.calls.length, 0, "not even the users list is read");
    ghl.state.readOnly = false; clock.now += 86_400_000;
    assert.equal(await runVideoGhlWrite(deps(database, ghl, clock, "staging"), "stg"), "busy", "a skipped job is final, even with the gate open later");
    assert.equal(ghl.state.calls.length, 0);

    await video(database, "prod", "admin_review", "contact-prod");
    await assign(database, "prod");
    ghl.state.readOnly = true;
    const held = await logged(() => runVideoGhlWrite(deps(database, ghl, clock, "production"), "prod"));
    assert.equal(held.result, "held");
    assert.equal((await jobOf(database, "prod"))?.attempts, 0, "no try is counted");
    assert.equal(ghl.state.calls.length, 0);
    ghl.state.readOnly = false;
    assert.equal(await quietly(() => runVideoGhlWrite(deps(database, ghl, clock, "production"), "prod")), "done", "sent once the setting is off");

    await video(database, "portal", "admin_review", "skipped-1234");
    await assign(database, "portal");
    ghl.state.calls.length = 0;
    const portalOnly = await logged(() => runVideoGhlWrite(deps(database, ghl, clock, "production"), "portal"));
    assert.equal(portalOnly.result, "skipped");
    assert.ok(portalOnly.lines.some(line => line.includes("portal_only_contact")));
    assert.equal(ghl.state.calls.length, 0, "a skipped- contact is never written, in production either");

    await video(database, "stg-open", "admin_review", "contact-stg-open");
    await assign(database, "stg-open");
    const open = await logged(() => runVideoGhlWrite(deps(database, ghl, clock, "staging"), "stg-open"));
    assert.equal(open.result, "skipped", "staging never writes, even with the GHL sync switch on");
    assert.ok(open.lines.some(line => line.includes("staging_not_production")));
    assert.equal(await runVideoGhlWrite(deps(database, ghl, clock, "local"), "stg-open"), "busy");
    assert.equal(ghl.state.calls.length, 0, "staging and local never write");
  });
});

test("the assign route: the answer never waits for GHL; with GHL not configured the job fails by code, the assignment stays and no request leaves the process", async () => {
  const { proxy, database, files } = await openPortalDb();
  const realFetch = globalThis.fetch, outbound: string[] = [], waiting: Promise<unknown>[] = [], CONTEXT = Symbol.for("__cloudflare-context__");
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  globalThis.fetch = (async (input: unknown) => { outbound.push(String(input)); throw new Error("Network is off in tests."); }) as typeof fetch;
  global[CONTEXT] = { env: { DB: database, PORTAL_FILES: files }, cf: {}, ctx: { waitUntil: (work: Promise<unknown>) => { waiting.push(work); }, passThroughOnException: () => undefined } };
  try {
    const { createAccountAuth } = await import("../src/server/account-auth");
    const { hashPassword } = await import("../src/server/password");
    const { carryOverPasswords } = await import("./portal-db");
    const { POST } = await import("../src/app/api/videos/[id]/assign/route");
    await editors(database, [["a", "staff", "active", true]]);
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES ('boss','Boss','boss@example.test','admin','active',1,?,0,0)").bind(await hashPassword("round-robin-696-password")).run();
    await carryOverPasswords(database);
    const login = await createAccountAuth(database, { APP_URL: "http://localhost:3000" }).handler(new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000" }, body: JSON.stringify({ email: "boss@example.test", password: "round-robin-696-password" }),
    }));
    assert.equal(login.status, 200);
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    await video(database, "v1", "admin_review", "contact-1");
    const response = await quietly(() => POST(new Request("https://portal.test/api/videos/v1/assign", { method: "POST", headers: { host: "portal.test", origin: "https://portal.test", cookie, "content-type": "application/json" }, body: "{}" }), { params: Promise.resolve({ id: "v1" }) }));
    assert.equal(response.status, 200);
    assert.equal(await editorOf(database, "v1"), "a");
    assert.equal(waiting.length, 1, "the GHL job is deferred to the Worker's waitUntil, not awaited by the answer");
    await quietly(() => Promise.all(waiting));
    const job = await jobOf(database, "v1");
    assert.equal(job?.attempts, 1, "the job ran once and failed");
    assert.match(String(job?.last_error), /^config:/);
    assert.equal(await editorOf(database, "v1"), "a", "a GHL failure never rolls the assignment back");
    assert.deepEqual(outbound, [], "no request left the process");
  } finally { globalThis.fetch = realFetch; global[CONTEXT] = previous; await proxy.dispose(); }
});
