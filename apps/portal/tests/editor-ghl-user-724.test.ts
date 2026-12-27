import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GhlUserSetting } from "../src/components/ghl-user-setting";
import { createAccountAuth } from "../src/server/account-auth";
import { listGhlUserChoices, withGhlUserNames } from "../src/server/editor-ghl-user";
import { getLocationUsers, resetUsersCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { patchUser } from "../src/server/user-admin";
import { userById } from "../src/server/users";
import { ownerWarning } from "../src/server/video-ghl-payload";
import { runVideoGhlWrite } from "../src/server/video-ghl-writes";
import { assignEditor, listAdminVideos } from "../src/server/videos";
import { approvedCv, TEST_SECRET, openPortalDb, sessionCookieFor } from "./portal-db";

/*
 * Issue #724: an admin saves the GHL user of a Highlight Editor, and Owner on video assignment uses it before the email match. A local D1 and a fake GHL (its fetch, on a dead
 * port). No network, no real GHL call.
 */
const boss = { kind: "admin" as const, id: "boss" };
const LOCAL = "http://localhost:3000";
const T0 = "2026-12-22T00:00:00.000Z", NOW = Date.parse(T0);
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };

/** `ga@` matches editor a's email (any case), nobody matches b or c, and `gx`/`gy` match no editor. */
const GHL_USERS = [
  { id: "ga", name: "Alex One", email: "A@example.test" },
  { id: "gx", name: "Xia Two", email: "xia@example.test" },
  { id: "gy", firstName: "Yan", lastName: "Three", email: "yan@example.test" },
];

/** The fake GHL: the location's users and the contact endpoints. `owners` lists every Owner written, `userReads` counts the list reads. */
function fakeGhl() {
  const state = { userReads: 0, usersStatus: 200, failOwner: 0, onUsers: null as null | (() => Promise<unknown>), owners: [] as [contact: string, userId: unknown][] };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input instanceof Request ? input.url : input)), method = init?.method ?? "GET";
    if (url.pathname === "/users/") {
      state.userReads++;
      const hook = state.onUsers; state.onUsers = null; await hook?.();
      return state.usersStatus === 200 ? reply({ users: GHL_USERS }) : reply({ message: "down" }, state.usersStatus);
    }
    const body = JSON.parse(String(init?.body ?? "{}")) as { assignedTo?: string };
    if (method === "PUT" && "assignedTo" in body) {
      if (state.failOwner > 0) { state.failOwner--; return reply({ message: "Server error" }, 422); }
      state.owners.push([url.pathname.split("/")[2], body.assignedTo]);
    }
    return reply({});
  };
  const config = async (): Promise<GhlConfig> => ({ token: "ghl-test-token", locationId: "loc-724", contactType: "customer", fetchImpl, baseUrl: "http://127.0.0.1:9" });
  return { state, config };
}

type World = { database: D1Database; ghl: ReturnType<typeof fakeGhl>; clock: { now: number } };
async function account(database: D1Database, id: string, role: string, hub: string | null) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES (?,?,?,?,'active',1,0)").bind(id, `Name ${id}`, `${id}@example.test`, role).run();
  if (hub) await database.prepare("INSERT INTO user_hub_access(user_id,hub) VALUES (?,?)").bind(id, hub).run();
}
/** An admin, Highlight Editors a, b and c, and a staff member without that workspace. */
async function withWorld(run: (world: World) => Promise<void>) {
  resetUsersCache();
  const { proxy, database } = await openPortalDb();
  try {
    await account(database, "boss", "admin", null);
    for (const id of ["a", "b", "c"]) await account(database, id, "staff", "highlight_editors");
    await account(database, "rec", "staff", "recruitment");
    await run({ database, ghl: fakeGhl(), clock: { now: NOW } });
  } finally { await proxy.dispose(); }
}

const link = (database: D1Database, id: string, userId: string | null) => database.prepare("UPDATE account SET ghl_user_id=? WHERE id=?").bind(userId, id).run();
/** Puts a video through the real assignment (round robin goes a, b, c, a). */
async function assign(database: D1Database, id: string) {
  await database.prepare("INSERT INTO player_videos(id,ghl_contact_id,player_name,status,created_at,updated_at) VALUES (?,?,?,'admin_review',?,?)").bind(id, `contact-${id}`, `Player ${id}`, T0, T0).run();
  await database.prepare("INSERT INTO player_video_files(id,video_id,kind,url,created_at) VALUES (?,?,'photo','https://example.com/p.jpg',?)").bind(`file-${id}`, id, T0).run();
  await approvedCv(database, `contact-${id}`);
  await assignEditor(database, id, boss, {}, T0);
}
const run = ({ database, ghl, clock }: World, id: string) => quietly(() => runVideoGhlWrite({ database, ghl: ghl.config, environment: "production", now: () => clock.now }, id));
const job = async (database: D1Database, id: string) => (await database.prepare("SELECT * FROM video_ghl_writes WHERE video_id=?").bind(id).first<{ owner_done_at: string | null; attempts: number; last_error: string | null; next_at: string; failed_at: string | null }>())!;
const warningOf = async (database: D1Database, id: string) => (await listAdminVideos(database, { now: NOW })).find(row => row.id === id)?.ownerWarning;

test("the GHL users carry a name: GHL's own, else the first and last name", async () => {
  resetUsersCache();
  assert.deepEqual((await getLocationUsers(await fakeGhl().config())).map(user => user.name), ["Alex One", "Xia Two", "Yan Three"]);
});

test("AC4: Owner is the saved GHL user, even when the editor's email matches another GHL user or none, and no user list is read", async () => {
  await withWorld(async world => {
    const { database, ghl } = world;
    await link(database, "a", "gx");
    await link(database, "b", "gy");
    for (const id of ["v1", "v2"]) { await assign(database, id); assert.equal(await run(world, id), "done"); }
    assert.deepEqual(ghl.state.owners, [["contact-v1", "gx"], ["contact-v2", "gy"]]);
    assert.equal(ghl.state.userReads, 0);
    assert.equal(await warningOf(database, "v2"), undefined);
  });
});

test("AC5: with no saved GHL user Owner is the email match, and with no match the admin sees the warning", async () => {
  await withWorld(async world => {
    const { database, ghl } = world;
    await assign(database, "v1");
    await assign(database, "v2");
    assert.equal(await run(world, "v1"), "done");
    assert.equal(await run(world, "v2"), "retry");
    assert.deepEqual(ghl.state.owners, [["contact-v1", "ga"]]);
    assert.equal(await warningOf(database, "v2"), ownerWarning("b@example.test"));
  });
});

test("AC7: a reassign uses the saved GHL user first, then the email match", async () => {
  await withWorld(async world => {
    const { database, ghl } = world;
    await link(database, "b", "gy");
    await assign(database, "v1");
    await run(world, "v1");
    const to = async (editorId: string, expectedEditorId: string) => {
      await assignEditor(database, "v1", boss, { action: "reassign", editorId, expectedEditorId, expectedStatus: "ready_for_editing" }, T0);
      assert.equal(await run(world, "v1"), "done");
    };
    await to("b", "a");
    await to("a", "b");
    assert.deepEqual(ghl.state.owners.map(([, userId]) => userId), ["ga", "gy", "ga"]);
  });
});

const auth = (database: D1Database) => createAccountAuth(database, { APP_URL: LOCAL, environment: "local", BETTER_AUTH_SECRET: TEST_SECRET });
const request = (path: string, cookie: string, body?: unknown) => new Request(`${LOCAL}${path}`, { method: body === undefined ? "GET" : "PATCH", headers: { origin: LOCAL, cookie, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
type Answer = { error?: string; ghlUserId?: string | null; suggestedId?: string | null; users?: { id: string; name: string; email: string; takenBy: string | null }[] };
const answer = async (response: Response) => ({ status: response.status, body: await response.json() as Answer });
/** The two API calls of the user page, as the signed-in `viewer` ("" is signed out). `database` may be a wrapped one. */
async function api({ database, ghl }: World, viewer = "boss", writeDatabase = database) {
  const cookie = viewer ? await sessionCookieFor(database, viewer) : "";
  return {
    patch: async (id: string, body: unknown) => answer(await patchUser({ database: writeDatabase, auth: auth(database), environment: "local", ghl: ghl.config }, request(`/api/users/${id}`, cookie, body), id)),
    choices: async (id: string) => answer(await quietly(() => listGhlUserChoices({ database, auth: auth(database), ghl: ghl.config }, request(`/api/users/${id}/ghl-users`, cookie), id))),
  };
}
const saved = async (database: D1Database, id: string) => (await database.prepare("SELECT ghl_user_id FROM account WHERE id=?").bind(id).first<{ ghl_user_id: string | null }>())!.ghl_user_id;
const audits = async (database: D1Database, id: string) => (await database.prepare("SELECT metadata_json FROM audit_events WHERE affected_user_id=? AND action='user.updated' ORDER BY rowid").bind(id).all<{ metadata_json: string }>()).results.map(row => JSON.parse(row.metadata_json) as Record<string, string>);

test("AC9 permission: only an admin who manages users lists the GHL users or saves one", async () => {
  await withWorld(async world => {
    for (const [viewer, status] of [["", 401], ["a", 403], ["rec", 403]] as const) {
      const calls = await api(world, viewer);
      assert.equal((await calls.choices("b")).status, status);
      assert.equal((await calls.patch("b", { ghlUserId: "gx" })).status, status);
    }
    assert.equal(await saved(world.database, "b"), null);
    const admin = await api(world);
    assert.equal((await admin.choices("b")).status, 200);
    assert.equal((await admin.patch("b", { ghlUserId: "gx" })).body.ghlUserId, "gx");
    assert.equal(await saved(world.database, "b"), "gx");
    assert.deepEqual(await audits(world.database, "b"), [{ ghl_user_id: "gx" }]);
  });
});

test("AC9 unknown: an ID that is not one of the location's users, or an account that is not a Highlight Editor, is refused", async () => {
  await withWorld(async world => {
    const admin = await api(world);
    assert.equal((await admin.patch("a", { ghlUserId: "nope" })).status, 400);
    assert.equal((await admin.patch("rec", { ghlUserId: "gx" })).status, 400);
    assert.equal((await admin.patch("a", { ghlUserId: "gx", hubs: ["recruitment"] })).status, 400, "not an editor after this change");
    assert.equal(await saved(world.database, "a"), null);
    assert.equal(await saved(world.database, "rec"), null);
  });
});

test("AC9 duplicate: a GHL user that another editor has shows as taken and saving it is refused, naming that editor", async () => {
  await withWorld(async world => {
    const admin = await api(world);
    await admin.patch("a", { ghlUserId: "gx" });
    assert.deepEqual((await admin.choices("b")).body.users?.map(user => [user.id, user.takenBy]), [["ga", null], ["gx", "Name a"], ["gy", null]]);
    const refused = await admin.patch("b", { ghlUserId: "gx" });
    assert.equal(refused.status, 409);
    assert.match(refused.body.error!, /Name a/);
    assert.equal(await saved(world.database, "b"), null);
    // Another admin links the same user between the check and the write: the unique index refuses it, with the same answer.
    const racing = new Proxy(world.database, { get(target, key) {
      if (key === "batch") return async (statements: D1PreparedStatement[]) => { await link(target, "c", "gy"); return target.batch(statements); };
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    } });
    const lost = await (await api(world, "boss", racing)).patch("b", { ghlUserId: "gy" });
    assert.equal(lost.status, 409);
    assert.match(lost.body.error!, /Name c/);
    assert.equal(await saved(world.database, "b"), null);
  });
});

test("AC9 null: null clears the GHL user without reading GHL, and an unchanged value changes nothing", async () => {
  await withWorld(async world => {
    const { database, ghl } = world;
    const admin = await api(world);
    await link(database, "a", "gx");
    ghl.state.usersStatus = 500;
    assert.equal((await admin.patch("a", { ghlUserId: "gx" })).status, 200);
    assert.deepEqual(await audits(database, "a"), []);
    const cleared = await admin.patch("a", { ghlUserId: null });
    assert.deepEqual([cleared.status, cleared.body.ghlUserId], [200, null]);
    assert.equal(await saved(database, "a"), null);
    assert.deepEqual(await audits(database, "a"), [{ ghl_user_id: "" }]);
    assert.equal(ghl.state.userReads, 0);
  });
});

test("the email match is suggested, not stored, only while nothing is saved and nobody else has that user", async () => {
  await withWorld(async world => {
    const { database } = world;
    const admin = await api(world);
    assert.equal((await admin.choices("a")).body.suggestedId, "ga");
    assert.equal(await saved(database, "a"), null);
    assert.equal((await admin.choices("b")).body.suggestedId, null);
    await link(database, "b", "ga");
    assert.equal((await admin.choices("a")).body.suggestedId, null, "taken");
    await link(database, "b", null);
    await link(database, "a", "gx");
    assert.equal((await admin.choices("a")).body.suggestedId, null, "something is saved");
  });
});

test("a GHL user list that cannot be loaded: one try, 502 on the list and on a save, and the saved value stays", async () => {
  await withWorld(async world => {
    const { database, ghl } = world;
    const admin = await api(world);
    await link(database, "a", "gx");
    ghl.state.usersStatus = 500;
    const listed = await admin.choices("a");
    assert.deepEqual([listed.status, listed.body], [502, { error: "GHL users could not be loaded" }]);
    assert.equal(ghl.state.userReads, 1);
    assert.equal((await quietly(() => admin.patch("a", { ghlUserId: "gy" }))).status, 502);
    assert.equal(await saved(database, "a"), "gx");
  });
});

test("an account that stops being a Highlight Editor loses its GHL user", async () => {
  await withWorld(async world => {
    const { database, ghl } = world;
    const admin = await api(world);
    await link(database, "a", "gx");
    await link(database, "b", "gy");
    await admin.patch("a", { name: "Still an editor", hubs: ["highlight_editors", "recruitment"] });
    assert.equal(await saved(database, "a"), "gx");
    await admin.patch("a", { hubs: ["recruitment"] });
    await admin.patch("b", { role: "closer" });
    assert.deepEqual([await saved(database, "a"), await saved(database, "b")], [null, null]);
    assert.equal(ghl.state.userReads, 0);
  });
});

test("the Users list names the linked GHL user, and does not call GHL when nobody is linked", async () => {
  await withWorld(async ({ database, ghl }) => {
    const rows = async () => [(await userById("a", database))!, (await userById("b", database))!];
    await withGhlUserNames(await rows(), { ghl: ghl.config });
    assert.equal(ghl.state.userReads, 0);
    await link(database, "a", "gy");
    assert.deepEqual((await withGhlUserNames(await rows(), { ghl: ghl.config })).map(row => row.ghlUserName), ["Yan Three", null]);
    resetUsersCache();
    ghl.state.usersStatus = 500;
    assert.deepEqual((await quietly(async () => withGhlUserNames(await rows(), { ghl: ghl.config }))).map(row => [row.ghlUserId, row.ghlUserName]), [["gy", null], [null, null]]);
  });
});

test("AC6: saving the GHL user queues the Owner writes that gave up or found no match again; a set Owner is not written again", async () => {
  await withWorld(async world => {
    const { database, ghl, clock } = world;
    const admin = await api(world);
    // a is the only editor left, with three videos: one gets its Owner (email match), one gives up on a GHL error, one finds no match.
    await database.prepare("DELETE FROM user_hub_access WHERE user_id IN ('b','c')").run();
    for (const id of ["set", "gaveup", "unmatched"]) await assign(database, id);
    assert.equal(await run(world, "set"), "done");
    ghl.state.failOwner = 5;
    for (let attempt = 0; attempt < 5; attempt++) { await run(world, "gaveup"); clock.now = Date.parse((await job(database, "gaveup")).next_at); }
    assert.ok((await job(database, "gaveup")).failed_at);
    await database.prepare("UPDATE account SET email='nobody@example.test' WHERE id='a'").run();
    assert.equal(await run(world, "unmatched"), "retry");
    const writtenBefore = ghl.state.owners.length;

    assert.equal((await admin.patch("a", { ghlUserId: "gx" })).status, 200);
    for (const id of ["gaveup", "unmatched"]) {
      const row = await job(database, id);
      assert.deepEqual([row.attempts, row.failed_at, row.last_error], [0, null, null], id);
      clock.now = Date.parse(row.next_at);
      assert.equal(await run(world, id), "done", id);
    }
    assert.equal(await run(world, "set"), "busy", "nothing left to write");
    assert.deepEqual(ghl.state.owners.slice(writtenBefore), [["contact-gaveup", "gx"], ["contact-unmatched", "gx"]]);
  });
});

test("AC6: a run that was already under way when the GHL user was saved does not put its old failure back", async () => {
  await withWorld(async world => {
    const { database, ghl, clock } = world;
    const admin = await api(world);
    await database.prepare("UPDATE account SET email='nobody@example.test' WHERE id='a'").run();
    await assign(database, "v1");
    await run(world, "v1");
    clock.now = Date.parse((await job(database, "v1")).next_at);
    resetUsersCache();
    ghl.state.onUsers = () => admin.patch("a", { ghlUserId: "gx" });
    await run(world, "v1");
    const row = await job(database, "v1");
    assert.deepEqual([row.attempts, row.last_error, await warningOf(database, "v1")], [0, null, undefined]);
    clock.now = Date.parse(row.next_at);
    assert.equal(await run(world, "v1"), "done");
    assert.deepEqual(ghl.state.owners, [["contact-v1", "gx"]]);
  });
});

test("AC9 dropdown: the GHL user setting shows on a Highlight Editor's page and on nobody else's", () => {
  // As tests/user-detail-ui.test.ts: the design-system sources compile with the classic runtime and look up a global React.
  Object.assign(globalThis, { React });
  const page = (role: string, hubs: string[], ghlUserId: string | null = null) => renderToStaticMarkup(createElement(GhlUserSetting, { user: { id: "u1", role, hubs, ghlUserId }, onSaved: () => undefined }) as never);
  const editor = page("staff", ["highlight_editors"], "gx");
  assert.match(editor, /GHL user/);
  assert.match(editor, /<select[^>]*>.*No GHL user.*<option value="gx" selected="">/, "the saved value is selected before the list has loaded");
  assert.match(editor, /Save GHL user.*Clear GHL user/);
  assert.match(editor, /Loading GHL users/);
  assert.equal(page("staff", ["recruitment"]), "");
  assert.equal(page("admin", ["highlight_editors"]), "", "an admin has every workspace but is not a Highlight Editor");
  assert.equal(page("closer", ["closers"]), "");
});
