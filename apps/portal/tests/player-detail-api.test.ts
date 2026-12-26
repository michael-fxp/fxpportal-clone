import assert from "node:assert/strict";
import test from "node:test";
import { GET } from "../src/app/api/players/[id]/route";
import { createAccountAuth } from "../src/server/account-auth";
import { resetFieldCache } from "../src/server/ghl";
import { hashPassword } from "../src/server/password";
import { openPortalDb, carryOverPasswords } from "./portal-db";

/*
 * Plan 0068: GET /api/players/[id] through the real route handler, with real session cookies from a local D1. GHL is a stub on the loopback address
 * (`GHL_API_BASE`), answered by a fake global fetch, so nothing leaves the process; every request it gets is recorded to prove the route only reads.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9", PASSWORD = "detail-test-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");
const fields = [{ id: "ps", name: "Program Status" }, { id: "pp", name: "Primary Position" }];
const contacts: Record<string, Record<string, unknown>> = {
  c1: { id: "c1", type: "customer", contactName: "James T.", email: "james@example.test", tags: ["pro_pathway", "shortlist_completed"], customFields: [{ id: "pp", value: "ST" }] },
  lead1: { id: "lead1", type: "lead", contactName: "Not A Player" },
};
const realFetch = globalThis.fetch, requests: { method: string; url: string }[] = [];
test.before(() => {
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input), method = init?.method ?? "GET";
    requests.push({ method, url });
    if (!url.startsWith(STUB)) throw new Error("Network is off in tests.");
    const path = url.slice(STUB.length);
    if (path.startsWith("/locations/")) return Response.json({ customFields: fields });
    const id = decodeURIComponent(path.replace("/contacts/", "")), contact = contacts[id];
    // GHL answers 400, not 404, for a well-formed contact ID it does not know (QA, plan 0068); "nobody" stands for a plain 404.
    return contact ? Response.json({ contact }) : new Response("missing", { status: id === "nobody" ? 404 : 400 });
  }) as typeof fetch;
});
test.after(() => { globalThis.fetch = realFetch; });

async function withBindings<T>(env: Record<string, unknown>, run: () => Promise<T>) {
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  try { return await run(); } finally { global[CONTEXT] = previous; }
}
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
const ask = (id: string, cookie = "") => GET(new Request(`${ORIGIN}/api/players/${encodeURIComponent(id)}`, { headers: { host: "portal.test", ...(cookie ? { cookie } : {}) } }), { params: Promise.resolve({ id }) });

test("GET /api/players/[id]: 401 signed out, 403 for closer, staff and player, 404 for a missing or wrong-type contact, 200 with the detail for an admin; always no-store, never a write", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    resetFieldCache();
    await withBindings({ DB: database, PORTAL_FILES: files, APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", GHL_API_BASE: STUB }, async () => {
      const signedOut = await ask("c1");
      assert.equal(signedOut.status, 401); assert.equal(signedOut.headers.get("cache-control"), "no-store");
      for (const role of ["closer", "staff", "player"]) {
        const response = await ask("c1", await signedIn(database, `${role}-a`, role));
        assert.equal(response.status, 403, role); assert.equal(response.headers.get("cache-control"), "no-store");
      }
      assert.equal(requests.length, 0, "nobody but an admin reaches GHL");
      const admin = await signedIn(database, "admin-a", "admin");
      for (const id of ["nobody", "aaaaaaaaaaaaaaaaaaaa", "lead1", "bad id!"]) {
        const response = await ask(id, admin);
        assert.equal(response.status, 404, id); assert.equal(response.headers.get("cache-control"), "no-store");
      }
      const before = await (await ask("c1", admin)).json() as { player: { list: unknown } };
      assert.equal(before.player.list, null, "plan 0083: no player_contacts row is not in a list, whatever GHL's tags say");
      await database.prepare("INSERT INTO player_contacts(contact_id,status,added_by,created_at,updated_at) VALUES ('c1','active','apply-1','t','t')").run();
      const ok = await ask("c1", admin);
      assert.equal(ok.status, 200); assert.equal(ok.headers.get("cache-control"), "no-store");
      const body = await ok.json() as Record<string, unknown> & { player: Record<string, unknown>; nextAction: { kind: string } };
      assert.deepEqual(Object.keys(body).sort(), ["activity", "closer", "copiedAt", "cv", "doneVideoUrl", "edit", "filmingGuide", "guardian", "intake", "levels", "nextAction", "pause", "payment", "player", "registration", "submission", "video"]);
      assert.equal(body.player.id, "c1"); assert.equal(body.player.name, "James T."); assert.deepEqual(body.player.positions, ["ST"]); assert.equal(body.player.list, "active");
      assert.deepEqual([body.submission, body.payment, body.guardian, body.activity], [null, null, null, []], "a player with no portal registration");
      assert.equal(body.nextAction.kind, "assets");
      assert.ok(requests.every(request => request.method === "GET" && request.url.startsWith(STUB)), "GHL reads only, on the stub");
    });
  } finally { await proxy.dispose(); }
});
