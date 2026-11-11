import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { parseEnvFile } from "../src/lib/env-file";
import { createAccountAuth } from "../src/server/account-auth";
import { createLibrary } from "../src/server/better-auth";
import { dashEnabled, DASH_BLOCKED_PATHS, loadDash } from "../src/server/better-auth-dash";
import { hashPassword, verifyPassword } from "../src/server/password";
import { openPortalDb, carryOverPasswords, TEST_SECRET } from "./portal-db";

/*
 * Plan 0081: the dashboard plugin runs on staging; plan 0090 adds production. Each needs its key. Off on a local run or an unknown environment, whatever key is present, and sign-in makes no call to any Better Auth host. With it on, its hooks must not undo the portal's
 * token removal or refusal, /dash/* needs a vendor-signed JWT, and the open invitation routes stay 404. fetch is always a fake: nothing here reaches the vendor, and the "vendor" signing key is made here.
 */
const ORIGIN = "https://portal.test", KEY = "made-up-dash-key", PASSWORD = "made-up-password-123";
const HOSTS = /better-auth\.com/;
type Call = { url: string; body?: string };
const outbound: Call[] = [];
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const kid = "made-up-vendor-key", jwk = { ...publicKey.export({ format: "jwk" }), kid, alg: "EdDSA", use: "sig" };
const realFetch = globalThis.fetch;
test.before(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    outbound.push({ url, body: typeof init?.body === "string" ? init.body : undefined });
    if (url.includes("/api/auth/jwks")) return Response.json({ keys: [jwk] });
    if (url.includes("/check-jti")) return Response.json({ valid: true });
    return Response.json({});
  }) as typeof fetch;
});
test.after(() => { globalThis.fetch = realFetch; });

const base64 = (value: string | Buffer) => Buffer.from(value).toString("base64url");
/** A token as the vendor would sign it, from a key this test holds. */
function vendorJwt(claims: Record<string, unknown> = {}, signer = privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const payload = { apiKeyHash: createHash("sha256").update(KEY).digest("hex"), iat: now, exp: now + 300, jti: randomUUID(), ...claims };
  const signing = `${base64(JSON.stringify({ alg: "EdDSA", kid }))}.${base64(JSON.stringify(payload))}`;
  return `${signing}.${base64(sign(null, Buffer.from(signing), signer))}`;
}
const staging = (database: D1Database, extra = {}) => createAccountAuth(database, { APP_URL: ORIGIN, environment: "staging", BETTER_AUTH_SECRET: TEST_SECRET, BETTER_AUTH_API_KEY: KEY, ...extra });
const request = (path: string, init: RequestInit & { json?: unknown } = {}) => new Request(`${ORIGIN}/api/auth/${path}`, { method: init.method ?? (init.json !== undefined ? "POST" : "GET"), headers: { ...(init.json !== undefined ? { "content-type": "application/json" } : {}), ...init.headers as Record<string, string> }, body: init.json !== undefined ? JSON.stringify(init.json) : undefined });
const signInRequest = (email: string, password: string, cookie = "") => request("sign-in/email", { json: { email, password }, headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) } });
const seed = async (database: D1Database, id: string, status = "active", role = "staff") => {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,?,1,?,0,0)").bind(id, `Made Up ${id}`, `${id}@example.test`, role, status, await hashPassword(PASSWORD)).run();
  await carryOverPasswords(database);
};
const inPortal = async (run: (database: D1Database) => Promise<void>) => {
  const { proxy, database } = await openPortalDb(); outbound.length = 0;
  try { await run(database); } finally { await proxy.dispose(); }
};
/** The plugin sends its events in the background: give them a moment. */
const settle = () => new Promise(done => setTimeout(done, 80));

test("dashEnabled: staging or production with a non-empty key (plan 0090); local never; anything else is off", () => {
  assert.equal(dashEnabled({ appEnv: "staging", key: "k" }), true);
  assert.equal(dashEnabled({ appEnv: "production", key: "k" }), true);
  for (const [appEnv, key] of [["staging", ""], ["staging", "  "], ["staging", undefined], ["production", ""], ["production", "  "], ["production", undefined], ["local", "k"], ["PRODUCTION", "k"], ["unknown", "k"], ["STAGING", "k"], [undefined, "k"]] as const) assert.equal(dashEnabled({ appEnv, key }), false, `${appEnv} ${key}`);
});

test("the plugin loads on staging and production with a key (plan 0090), never on a local run or without a key", async () => {
  assert.equal((await loadDash({ appEnv: "production", key: KEY }))?.id, "dash");
  assert.equal(await loadDash({ appEnv: "production", key: "" }), undefined);
  assert.equal(await loadDash({ appEnv: "production", key: undefined }), undefined);
  assert.equal(await loadDash({ appEnv: "local", key: KEY }), undefined);
  assert.equal(await loadDash({ appEnv: undefined, key: KEY }), undefined);
  assert.equal(await loadDash({ appEnv: "staging", key: "" }), undefined);
  assert.equal((await loadDash({ appEnv: "staging", key: KEY }))?.id, "dash");
});

test("next.config no longer swaps the package for a stub in production builds (plan 0090); the packages stay pinned", async () => {
  const text = readFileSync(resolve("next.config.ts"), "utf8");
  assert.doesNotMatch(text, /resolveAlias|infraStub/);
  assert.match(readFileSync(resolve("src/server/auth.ts"), "utf8"), /BETTER_AUTH_API_KEY: dashEnvironment \? await envValue\("BETTER_AUTH_API_KEY"\) : undefined/, "a local run does not read the key");
  assert.match(readFileSync(resolve("package.json"), "utf8"), /"@better-auth\/infra": "0\.4\.27"/, "pinned");
  assert.match(readFileSync(resolve("package.json"), "utf8"), /"better-auth": "1\.7\.18"/, "pinned");
});

test("production's settings file has its own secret (plan 0090, names only); staging's has the key", () => {
  const names = (file: string) => Object.keys(parseEnvFile(readFileSync(resolve(file), "utf8")));
  assert.equal(names(".env.production").includes("BETTER_AUTH_SECRET"), true);
  assert.equal(names(".env.staging").includes("BETTER_AUTH_API_KEY"), true);
});

test("a local run with the key set: /dash is 404 and no Better Auth host is called through sign-in, sign-out and password change", async () => inPortal(async database => {
  await seed(database, "someone");
  for (const environment of ["local"] as const) {
    const auth = createAccountAuth(database, { APP_URL: ORIGIN, environment, BETTER_AUTH_SECRET: TEST_SECRET, BETTER_AUTH_API_KEY: KEY });
    assert.equal((await auth.handler(request("dash/config"))).status, 404);
    assert.equal((await auth.handler(request("dash/list-users", { headers: { authorization: `Bearer ${vendorJwt()}` } }))).status, 404);
    const login = await auth.handler(signInRequest("someone@example.test", PASSWORD));
    assert.equal(login.status, 200);
    const cookie = login.headers.getSetCookie().find(line => line.includes("session_token="))!.split(";")[0], headers = { origin: ORIGIN, cookie };
    assert.equal((await auth.handler(request("settings/change-password", { json: { newPassword: "a-new-password-22", confirmPassword: "a-new-password-22" }, headers }))).status, 200);
    assert.equal((await auth.handler(request("sign-out", { json: {}, headers }))).status, 200);
    await auth.handler(signInRequest("someone@example.test", "a-new-password-22"));
    await database.prepare("UPDATE credential SET password=? WHERE userId='someone'").bind(await hashPassword(PASSWORD)).run();
    await database.prepare("DELETE FROM auth_rate_limits").run();
  }
  await settle();
  assert.deepEqual(outbound.map(call => call.url).filter(url => HOSTS.test(url)), []);
  // And staging or production without a key is off too.
  for (const environment of ["staging", "production"] as const) {
    const noKey = createAccountAuth(database, { APP_URL: ORIGIN, environment, BETTER_AUTH_SECRET: TEST_SECRET, BETTER_AUTH_API_KEY: "" });
    assert.equal((await noKey.handler(request("dash/config"))).status, 404);
    assert.equal((await noKey.handler(signInRequest("someone@example.test", PASSWORD))).status, 200);
    await database.prepare("DELETE FROM auth_rate_limits").run();
  }
  await settle();
  assert.deepEqual(outbound.map(call => call.url).filter(url => HOSTS.test(url)), []);
}));

test("production with the key (plan 0090): /dash/config needs a vendor-signed token, the invitation routes stay 404, sign-in still answers without a token", async () => inPortal(async database => {
  await seed(database, "someone");
  const auth = createAccountAuth(database, { APP_URL: ORIGIN, environment: "production", BETTER_AUTH_SECRET: TEST_SECRET, BETTER_AUTH_API_KEY: KEY });
  assert.notEqual((await auth.handler(request("dash/config"))).status, 200, "no token, no config");
  assert.equal((await auth.handler(request("dash/config", { headers: { authorization: `Bearer ${vendorJwt()}` } }))).status, 200);
  for (const path of DASH_BLOCKED_PATHS) assert.equal((await auth.handler(request(path.slice(1)))).status, 404, path);
  const login = await auth.handler(signInRequest("someone@example.test", PASSWORD));
  assert.deepEqual([login.status, await login.json()], [200, { success: true }]);
}));

test("plugin on: the body still holds no token, the refusal still refuses, sign-out works, get-session makes no vendor call", async () => inPortal(async database => {
  await seed(database, "someone"); await seed(database, "off", "disabled");
  const auth = staging(database);
  const login = await auth.handler(signInRequest("someone@example.test", PASSWORD));
  assert.deepEqual([login.status, await login.json()], [200, { success: true }]);
  const cookie = login.headers.getSetCookie().find(line => line.includes("session_token="))!.split(";")[0];
  const refused = await auth.handler(signInRequest("off@example.test", PASSWORD));
  assert.deepEqual([refused.status, await refused.json()], [401, { error: "Invalid email or password" }]);
  assert.equal(await database.prepare("SELECT 1 FROM session WHERE userId='off'").first(), null);
  await settle(); outbound.length = 0;
  assert.equal((await auth.api.getSession({ headers: new Headers({ cookie }) }))?.user.id, "someone");
  const get = await auth.handler(request("get-session", { headers: { cookie } }));
  assert.deepEqual(Object.keys(await get.json() as object).sort(), ["session", "user"]);
  await settle();
  assert.deepEqual(outbound.map(call => new URL(call.url).host), [], "no vendor call to read a session");
  assert.equal((await auth.handler(request("sign-out", { json: {}, headers: { origin: ORIGIN, cookie } }))).status, 200);
  assert.equal(await auth.api.getSession({ headers: new Headers({ cookie }) }), null);
}));

test("plugin on, /dash: 401 without a valid vendor JWT, the four invitation routes and their spellings stay 404, and other library paths stay 404", async () => inPortal(async database => {
  const auth = staging(database);
  assert.equal((await auth.handler(request("dash/list-users"))).status, 401);
  assert.equal((await auth.handler(request("dash/config"))).status, 401);
  assert.equal((await auth.handler(request("dash/validate", { headers: { authorization: "Bearer not-a-token" } }))).status, 401);
  const stranger = generateKeyPairSync("ed25519").privateKey;
  assert.equal((await auth.handler(request("dash/list-users", { headers: { authorization: `Bearer ${vendorJwt({}, stranger)}` } }))).status, 401, "a key that is not the vendor's");
  assert.equal((await auth.handler(request("dash/list-users", { headers: { authorization: `Bearer ${vendorJwt({ apiKeyHash: "x".repeat(64) })}` } }))).status, 401, "a token for another project");
  for (const path of DASH_BLOCKED_PATHS) for (const spelling of [path, `${path}/`, path.replace("/dash/", "/dash//"), path.replace("/dash/", "/dash/%2F"), path.toUpperCase(), path.replace("invitation", "%69nvitation")]) {
    for (const method of ["GET", "POST"]) {
      const answer = await auth.handler(new Request(`${ORIGIN}/api/auth${spelling}`, { method, headers: { "content-type": "application/json", origin: "https://dash.better-auth.com" }, ...(method === "POST" ? { body: JSON.stringify({ token: "x", email: "someone@example.test" }) } : {}) }));
      assert.ok([403, 404].includes(answer.status), `${method} ${spelling} ${answer.status}`);
      if (method === "GET") assert.equal(answer.status, 404, `GET ${spelling}`);
    }
  }
  for (const path of ["sign-up/email", "set-password", "update-user", "events/list", "get-session/raw"]) assert.equal((await auth.handler(request(path, { json: {}, headers: { origin: ORIGIN } }))).status, 404, path);
}));

test("plugin on, a vendor token: execute-adapter reads only the library's models and their fields; set-password really works, as the owner accepted", async () => inPortal(async database => {
  await seed(database, "seed-admin", "active", "admin");
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('p','P','p@example.test','player','active',1,0)").run();
  const auth = staging(database), bearer = () => ({ authorization: `Bearer ${vendorJwt()}` });
  const run = (body: unknown) => auth.handler(request("dash/execute-adapter", { json: body, headers: bearer() }));
  for (const model of ["guardian_contacts", "onboarding_submissions", "payments", "player_pause", "legacy_credentials", "search_contact"]) {
    const answer = await run({ action: "findMany", model });
    assert.ok(answer.status >= 400, `${model} is refused (${answer.status})`);
    assert.equal((await answer.text()).includes("example.test"), false);
  }
  const users = await run({ action: "findMany", model: "user" });
  assert.equal(users.status, 200);
  const rows = (await users.json() as { result: Record<string, unknown>[] }).result;
  assert.ok(rows.length >= 2);
  for (const row of rows) { assert.equal("password_hash" in row, false); assert.equal("role" in row, false, "not a library field"); assert.equal("must_change_password" in row, false); }
  // What Decision 16 accepts: a vendor token can read the library's own credential model and set a password, then sign in as that account.
  const credentials = await run({ action: "findMany", model: "account" });
  assert.equal(credentials.status, 200);
  assert.ok((await credentials.json() as { result: { password?: string }[] }).result.some(row => row.password?.startsWith("pbkdf2-sha256$")));
  const set = await auth.handler(request("dash/set-password", { json: { password: "set-by-a-vendor-token-1" }, headers: { authorization: `Bearer ${vendorJwt({ userId: "seed-admin" })}` } }));
  assert.equal(set.status, 200, await set.clone().text());
  assert.equal(await verifyPassword("set-by-a-vendor-token-1", (await database.prepare("SELECT password FROM credential WHERE userId='seed-admin'").first<{ password: string }>())!.password), true);
  assert.equal((await auth.handler(signInRequest("seed-admin@example.test", "set-by-a-vendor-token-1"))).status, 200, "and sign in as that admin");
}));

test("plugin on: a sign-in event holds only that account's name and email plus the tester's details; a failed sign-in event holds only what was typed", async () => inPortal(async database => {
  await seed(database, "seed-closer");
  const auth = staging(database, { cf: { country: "PH", city: "Manila" } });
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('ghost','Ghost','ghost@example.test','player','active',1,0)").run();
  await auth.handler(signInRequest("seed-closer@example.test", PASSWORD));
  await auth.handler(signInRequest("seed-closer@example.test", "wrong-password-1"));
  await settle();
  const sent = outbound.filter(call => HOSTS.test(call.url));
  assert.ok(sent.length > 0, "the plugin did send events");
  const text = sent.map(call => call.body ?? "").join("\n");
  assert.ok(text.includes("seed-closer@example.test"));
  assert.equal(text.includes("ghost@example.test"), false);
  assert.equal(text.includes("password_hash"), false); assert.equal(text.includes(PASSWORD), false); assert.equal(text.includes("wrong-password-1"), false);
  assert.equal(text.includes("pbkdf2"), false);
  const tokens = (await database.prepare("SELECT token FROM session").all<{ token: string }>()).results.map(row => row.token);
  for (const token of tokens) assert.equal(text.includes(token), false, "no session token in an event");
}));

/** Events as the plugin sends them: the body of each POST to /api/v1/events/track. */
const events = (calls: Call[]) => calls.filter(call => HOSTS.test(call.url) && new URL(call.url).pathname === "/api/v1/events/track").map(call => JSON.parse(call.body ?? "{}") as { eventType: string; eventData: Record<string, unknown> });

test("retro round 2, bug 6: work after the response goes to the background handler, and the event send completes inside what it holds", async () => inPortal(async database => {
  await seed(database, "seed-closer");
  const held: Promise<unknown>[] = [], done: string[] = [];
  // Like workerd: nothing keeps a send alive unless it is held. Each send takes a while, and is marked when it has really finished.
  const before = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const answer = await before(input, init), url = input instanceof Request ? input.url : String(input);
    if (url.includes("/api/v1/events/track")) { await new Promise(wait => setTimeout(wait, 150)); done.push(JSON.parse(String(init?.body)).eventType); }
    return answer;
  }) as typeof fetch;
  try {
    const auth = staging(database, { background: (work: Promise<unknown>) => { held.push(work); } });
    const login = await auth.handler(signInRequest("seed-closer@example.test", PASSWORD));
    assert.deepEqual([login.status, await login.json()], [200, { success: true }]);
    assert.ok(held.length > 0, "the library handed its after-response work to the handler");
    assert.equal(done.length, 0, "nothing has finished when the response is out");
    // What waitUntil does: hold every piece of work, including work that hands on more, until all of it has settled.
    for (let seen = 0; seen < held.length;) { const batch = held.slice(seen); seen = held.length; await Promise.allSettled(batch); }
    assert.ok(done.includes("user_signed_in") && done.includes("session_created"), `sent inside the held work: ${done.join(", ")}`);
    const sent = events(outbound);
    assert.ok(sent.length >= 2);
    const text = JSON.stringify(sent);
    assert.ok(text.includes("seed-closer@example.test") && text.includes("Made Up seed-closer"));
    assert.equal(text.includes(PASSWORD), false);
    assert.match(readFileSync(resolve("src/server/auth.ts"), "utf8"), /background: work => ctx\.waitUntil\(work\)/, "getAuth holds the work with the request's waitUntil, called on ctx");
  } finally { globalThis.fetch = before; }
}));

test("retro round 2, item 6a (Decision 19): a failed sign-in sends the plugin's failure event, and the client, the throttle and the sign-in history see what they did before", async () => inPortal(async database => {
  await seed(database, "seed-closer"); await seed(database, "off", "disabled");
  const auth = staging(database, { cf: { country: "PH", city: "Manila" } });
  /** Buckets are hashed: one per email and one for the IP, so the counts alone show both throttles. */
  const attempts = async () => (await database.prepare("SELECT attempts FROM auth_rate_limits ORDER BY attempts").all<{ attempts: number }>()).results.map(row => row.attempts);
  const historyOf = async (id: string) => (await database.prepare("SELECT status FROM sign_in_sessions WHERE account_id=? ORDER BY rowid").bind(id).all<{ status: string }>()).results.map(row => row.status);
  for (const [email, password] of [["seed-closer@example.test", "wrong-password-1"], ["nobody@example.test", "wrong-password-2"], ["off@example.test", PASSWORD]]) {
    const answer = await auth.handler(signInRequest(email, password));
    assert.deepEqual([answer.status, await answer.json()], [401, { error: "Invalid email or password" }], email);
    assert.equal(answer.headers.getSetCookie().some(line => line.includes("session_token=") && !/max-age=0/i.test(line)), false, `${email}: no session cookie`);
  }
  await settle();
  const failed = events(outbound).filter(event => event.eventType === "user_sign_in_failed");
  assert.deepEqual(failed.map(event => event.eventData.userEmail).sort(), ["nobody@example.test", "off@example.test", "seed-closer@example.test"], "one failure event per failed sign-in, with the email as typed");
  const closer = failed.find(event => event.eventData.userEmail === "seed-closer@example.test")!;
  assert.deepEqual([closer.eventData.userId, closer.eventData.userName], ["seed-closer", "Made Up seed-closer"]);
  assert.equal(failed.find(event => event.eventData.userEmail === "nobody@example.test")!.eventData.userName, "unknown");
  const text = JSON.stringify(failed);
  for (const secret of ["wrong-password-1", "wrong-password-2", PASSWORD, "pbkdf2"]) assert.equal(text.includes(secret), false, secret);
  // Sign-in history and the throttle, as before: one failure row for each known account, and the per-email and per-IP counters.
  assert.deepEqual(await historyOf("seed-closer"), ["failure"]);
  assert.deepEqual(await historyOf("off"), ["failure"]);
  assert.deepEqual(await attempts(), [1, 1, 1, 3]);
  const ok = await auth.handler(signInRequest("seed-closer@example.test", PASSWORD));
  assert.deepEqual([ok.status, await ok.json()], [200, { success: true }]);
  assert.deepEqual(await historyOf("seed-closer"), ["failure", "success"]);
  assert.deepEqual(await attempts(), [1, 1, 2, 4]);
}));

test("no mail callback is set, so the plugin's mail routes send nothing", async () => inPortal(async database => {
  const library = await createLibrary({ database, baseURL: ORIGIN, environment: "staging", secret: TEST_SECRET, dashKey: KEY, throttle: async () => undefined, mayStartSession: async () => true });
  const { options } = await library.$context;
  assert.equal(options.emailVerification?.sendVerificationEmail, undefined);
  assert.equal(options.emailAndPassword?.sendResetPassword, undefined);
}));
