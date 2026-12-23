import assert from "node:assert/strict";
import test from "node:test";
import { getLocationUsers, resetUsersCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { ownerWarning } from "../src/server/video-ghl-payload";
import { runVideoGhlWrite } from "../src/server/video-ghl-writes";
import { assignEditor, listAdminVideos } from "../src/server/videos";
import { openPortalDb } from "./portal-db";

/*
 * Issue #724: an admin saves the GHL user of a Highlight Editor, and Owner on video assignment uses it before the email match. A local D1 and a fake GHL (its fetch, on a dead
 * port). No network, no real GHL call.
 */
const boss = { kind: "admin" as const, id: "boss" };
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
