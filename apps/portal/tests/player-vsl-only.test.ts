import assert from "node:assert/strict";
import test from "node:test";
import { GET } from "../src/app/api/players/route";
import { DELETE } from "../src/app/api/players/[id]/vsl-only/route";
import { createAccountAuth } from "../src/server/account-auth";
import { activeFilterCount, DEFAULT_QUERY, parsePlayerQuery, playerQueryString } from "../src/lib/player-query";
import { hashPassword } from "../src/server/password";
import { openPortalDb, carryOverPasswords } from "./portal-db";

/*
 * Issue #532 (decision 8, AC10): the "VSL only" mark. The Players list shows it on the row and filters by it (`vsl=1`); an admin removes it on Player Detail through
 * DELETE /api/players/{id}/vsl-only, which writes one `player.vsl_only_removed` audit row. Staff get 403, no session 401, no such player 404.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", PASSWORD = "vsl-only-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");

async function withBindings<T>(env: Record<string, unknown>, run: () => Promise<T>) {
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  try { return await run(); } finally { global[CONTEXT] = previous; }
}
const bindings = (database: D1Database, files: R2Bucket) => ({ DB: database, PORTAL_FILES: files, APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", GHL_API_BASE: "http://127.0.0.1:9" });
async function signedIn(database: D1Database, id: string, role: string) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,'active',1,?,0,0)")
    .bind(id, id, `${id}@example.test`, role, await hashPassword(PASSWORD)).run();
  await carryOverPasswords(database);
  const login = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, {
    method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: `${id}@example.test`, password: PASSWORD }),
  }));
  assert.equal(login.status, 200, `${id} signs in`);
  return login.headers.get("set-cookie")!.split(";")[0];
}
async function seed(database: D1Database, rows: { id: string; vsl: boolean }[]) {
  await database.prepare("INSERT OR IGNORE INTO player_seed(id,apply_id,applied_by,applied_at) VALUES (1,'apply-1','admin','t')").run();
  for (const row of rows) {
    const snapshot = { id: row.id, name: `Player ${row.id}`, window: "Single", passportRegion: "", passportCountry: [], positions: ["ST"], partners: [], paymentPlan: "", preferredCountries: [], club: "", cvUrl: "", videoUrl: "", tmUrl: "", dateOfBirth: null };
    await database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,list_json,vsl_only,added_by,created_at,updated_at) VALUES (?,?,?,?,'onboarding',?,?,'apply-1','t','t')")
      .bind(row.id, "Player", row.id, `${row.id}@example.test`, JSON.stringify(snapshot), row.vsl ? 1 : 0).run();
  }
}
const remove = (id: string, cookie = "", origin = ORIGIN) =>
  DELETE(new Request(`${ORIGIN}/api/players/${id}/vsl-only`, { method: "DELETE", headers: { host: "portal.test", origin, ...(cookie ? { cookie } : {}) } }), { params: Promise.resolve({ id }) });
const list = async (query: string, cookie: string) => {
  const response = await GET(new Request(`${ORIGIN}/api/players?${query}`, { headers: { host: "portal.test", cookie } }));
  assert.equal(response.status, 200, query);
  return (await response.json() as { rows: { id: string; vslOnly?: boolean }[] }).rows.filter(row => row.id.startsWith("v"));
};
const audits = async (database: D1Database) =>
  (await database.prepare("SELECT actor_user_id, metadata_json FROM audit_events WHERE action = 'player.vsl_only_removed'").all<{ actor_user_id: string; metadata_json: string }>()).results;

test("the vsl filter key is read, written back and counted as a filter", () => {
  assert.equal(DEFAULT_QUERY.vsl, "");
  assert.equal(parsePlayerQuery("vsl=1").vsl, "1");
  assert.equal(parsePlayerQuery("vsl=yes").vsl, "", "an unknown value falls back to the default");
  assert.equal(playerQueryString({ ...DEFAULT_QUERY, vsl: "1" }), "vsl=1");
  assert.equal(activeFilterCount({ ...DEFAULT_QUERY, vsl: "1" }), 1);
});

test("GET /api/players: rows carry vslOnly and vsl=1 lists only the marked players", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings(bindings(database, files), async () => {
      const admin = await signedIn(database, "admin-v", "admin");
      await seed(database, [{ id: "v1", vsl: true }, { id: "v2", vsl: false }]);
      const all = await list("tab=onboarding&pageSize=100", admin);
      assert.deepEqual(Object.fromEntries(all.map(row => [row.id, Boolean(row.vslOnly)])), { v1: true, v2: false });
      assert.deepEqual((await list("tab=onboarding&vsl=1&pageSize=100", admin)).map(row => row.id), ["v1"]);
    });
  } finally { await proxy.dispose(); }
});

test("DELETE /api/players/{id}/vsl-only: 401 signed out, 403 for staff, 404 for no such player; an admin removes the mark with one audit row", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings(bindings(database, files), async () => {
      await seed(database, [{ id: "v1", vsl: true }]);
      assert.equal((await remove("v1")).status, 401);
      const staff = await signedIn(database, "staff-v", "staff");
      assert.equal((await remove("v1", staff)).status, 403);
      const admin = await signedIn(database, "admin-w", "admin");
      assert.equal((await remove("v1", admin, "https://evil.test")).status, 403, "another origin");
      assert.equal((await remove("missing", admin)).status, 404);
      assert.equal((await database.prepare("SELECT vsl_only FROM player_contacts WHERE contact_id = 'v1'").first<{ vsl_only: number }>())!.vsl_only, 1, "nothing changed yet");
      assert.deepEqual(await audits(database), []);

      const first = await remove("v1", admin);
      assert.equal(first.status, 200);
      assert.deepEqual(await first.json(), { vslOnly: false, changed: true });
      assert.equal((await database.prepare("SELECT vsl_only FROM player_contacts WHERE contact_id = 'v1'").first<{ vsl_only: number }>())!.vsl_only, 0);
      const again = await remove("v1", admin);
      assert.deepEqual(await again.json(), { vslOnly: false, changed: false }, "a second click changes nothing");
      const rows = await audits(database);
      assert.equal(rows.length, 1, "one audit row");
      assert.equal(rows[0].actor_user_id, "admin-w");
      assert.deepEqual(JSON.parse(rows[0].metadata_json), { contactId: "v1", from: "vsl_only", to: "none" });
    });
  } finally { await proxy.dispose(); }
});
