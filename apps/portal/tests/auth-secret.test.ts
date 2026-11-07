import assert from "node:assert/strict";
import test from "node:test";
import pkg from "../package.json";
import { GET as authGet, POST as authPost } from "../src/app/api/auth/[...all]/route";
import { GET as health } from "../src/app/api/health/route";
import { PATCH as patchUserRoute } from "../src/app/api/users/[id]/route";
import { STAGING_EMAIL_MESSAGE } from "../src/lib/mail-guard";
import { parseEnvironment } from "../src/lib/version";
import { librarySecret, localFallbackAllowed, MISSING_SECRET } from "../src/server/better-auth";
import { setPassword } from "../src/server/credentials";
import { openPortalDb, sessionCookieFor, TEST_SECRET } from "./portal-db";

/*
 * Plan 0081, retro round 1. Fix 1: no random or default secret on a built or deployed Worker; a missing secret is loud (503 at sign-in, get-session and /api/health,
 * a log line naming the setting, never a value); a local development run keeps one random secret per process, shared by every copy of the module.
 * Fix 2: the user PATCH route passes the environment, so the staging email guard holds through the real route.
 */
const LOCAL = "http://localhost:3000";

/** Runs with a fake Cloudflare context and NODE_ENV (null: unset), then restores both. Captures console.error. */
async function withWorker<T>(env: Record<string, unknown>, run: (errors: string[]) => Promise<T>, nodeEnv: string | null = process.env.NODE_ENV ?? null): Promise<T> {
  const context = Symbol.for("__cloudflare-context__"), global = globalThis as unknown as Record<symbol, unknown>, previous = global[context];
  const saved = { APP_ENV: process.env.APP_ENV, BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET, NODE_ENV: process.env.NODE_ENV }, realError = console.error, errors: string[] = [];
  delete process.env.APP_ENV; delete process.env.BETTER_AUTH_SECRET;
  if (nodeEnv === null) delete (process.env as Record<string, string | undefined>).NODE_ENV; else (process.env as Record<string, string | undefined>).NODE_ENV = nodeEnv;
  console.error = (...parts: unknown[]) => { errors.push(parts.map(String).join(" ")); };
  global[context] = { env, cf: {}, ctx: { waitUntil: () => undefined } };
  try { return await run(errors); } finally {
    global[context] = previous; console.error = realError;
    for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
}
const database = { prepare: () => ({ first: async () => ({ 1: 1 }) }) };
const signIn = () => authPost(new Request(`${LOCAL}/api/auth/sign-in/email`, { method: "POST", headers: { origin: LOCAL, "content-type": "application/json" }, body: JSON.stringify({ email: "boss@example.test", password: "made-up-password-123" }) }));
const getSession = (cookie = "") => authGet(new Request(`${LOCAL}/api/auth/get-session`, { headers: cookie ? { cookie } : {} }));

test("two copies of the module, as the bundler makes, share one local secret", async () => {
  const copy = await import("../src/server/better-auth.ts?copy=second") as typeof import("../src/server/better-auth");
  assert.equal(copy.librarySecret("local", undefined, "development"), librarySecret("local", undefined, "development"));
  assert.equal(copy.librarySecret("local", undefined, "test"), TEST_SECRET);
  assert.match(TEST_SECRET, /^[a-f0-9]{64}$/);
});

test("a built run refuses with no secret for production, staging, local and an unknown APP_ENV; only a local development or test run gets the random one", () => {
  for (const nodeEnv of ["production", "", "staging"]) {
    for (const appEnv of ["production", "staging", "local", "prod", undefined]) {
      assert.throws(() => librarySecret(parseEnvironment(appEnv), undefined, nodeEnv), (error: Error) => error.name === MISSING_SECRET && error.message === "BETTER_AUTH_SECRET is not set.", `${appEnv} on NODE_ENV ${nodeEnv}`);
    }
  }
  for (const appEnv of ["production", "staging"] as const) for (const nodeEnv of ["development", "test"]) assert.throws(() => librarySecret(appEnv, undefined, nodeEnv), { name: MISSING_SECRET });
  assert.equal(localFallbackAllowed("local", "development"), true);
  assert.equal(localFallbackAllowed("local", "test"), true);
  assert.equal(localFallbackAllowed("local", undefined), false);
  assert.equal(librarySecret("staging", "set-secret", "production"), "set-secret");
});

test("no secret on a deployed or built Worker: sign-in and get-session answer 503 and log the setting's name, never a value", async () => {
  // null: NODE_ENV unset, which counts as deployed.
  const cases: [Record<string, unknown>, string | null][] = [
    [{ APP_ENV: "staging" }, "production"], [{ APP_ENV: "production" }, "production"], [{}, "production"], [{ APP_ENV: "prod" }, "production"], [{ APP_ENV: "local" }, null], [{}, null], [{ APP_ENV: "staging" }, "development"],
  ];
  for (const [env, nodeEnv] of cases) {
    await withWorker({ DB: database, APP_URL: LOCAL, ...env }, async errors => {
      const label = `${JSON.stringify(env)} on NODE_ENV ${nodeEnv}`;
      assert.equal((await signIn()).status, 503, label);
      assert.equal((await getSession()).status, 503, label);
      assert.equal((await getSession("better-auth.session_token=x.y")).status, 503, label);
      assert.ok(errors.length >= 3 && errors.every(line => line.includes("BETTER_AUTH_SECRET")), label);
    }, nodeEnv);
  }
  // A set secret is never printed.
  await withWorker({ DB: database, APP_URL: LOCAL, APP_ENV: "staging", BETTER_AUTH_SECRET: "made-up-secret-value" }, async errors => {
    assert.equal((await getSession()).status, 200);
    assert.equal(errors.some(line => line.includes("made-up-secret-value")), false);
  }, "production");
});

test("/api/health answers 503 with ready:false when the secret is missing or can't be opened, and ready:true with one or on a local development run", async () => {
  for (const [env, nodeEnv] of [[{ APP_ENV: "staging" }, "production"], [{ APP_ENV: "production" }, "production"], [{}, "production"], [{}, null], [{ APP_ENV: "staging", BETTER_AUTH_SECRET: "encrypted:bm90LWEtcmVhbC12YWx1ZQ==" }, "production"]] as const) {
    await withWorker({ DB: database, ...env }, async errors => {
      const response = await health();
      assert.equal(response.status, 503, JSON.stringify(env));
      assert.equal(JSON.stringify(await response.json()).startsWith('{"ready":false,'), true);
      assert.ok(errors.some(line => line.includes("BETTER_AUTH_SECRET")));
      assert.equal(errors.some(line => line.includes("bm90LWEtcmVhbC12YWx1ZQ")), false);
    }, nodeEnv);
  }
  await withWorker({ DB: database, APP_ENV: "staging", BETTER_AUTH_SECRET: "made-up-secret-value" }, async () => {
    const response = await health();
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ready: true, version: pkg.version, environment: "staging" });
  }, "production");
  await withWorker({ DB: database }, async () => assert.equal((await health()).status, 200), "development");
});

test("a local development run with no secret signs in through the route and the session holds on the next request", async () => {
  const { proxy, database: db } = await openPortalDb();
  try {
    await db.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('boss','Boss','boss@example.test','admin','active',1,0)").run();
    await setPassword(db, "boss", "made-up-password-123");
    await withWorker({ DB: db, APP_URL: LOCAL }, async () => {
      const response = await signIn();
      assert.equal(response.status, 200);
      const cookie = response.headers.getSetCookie().find(line => line.includes("session_token="))!.split(";")[0];
      assert.equal(((await (await getSession(cookie)).json()) as { user: { id: string } }).user.id, "boss");
    }, "development");
  } finally { await proxy.dispose(); }
});

test("PATCH /api/users/<id> on staging: a real address gets 400 with the staging message and the row is unchanged; a made-up one and production are as before", async () => {
  const { proxy, database: db } = await openPortalDb();
  try {
    await db.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('boss','Boss','boss@example.test','admin','active',1,0),('worker','W','worker@example.test','staff','active',1,0)").run();
    const cookie = await sessionCookieFor(db, "boss");
    const patch = (email: string) => patchUserRoute(new Request(`${LOCAL}/api/users/worker`, { method: "PATCH", headers: { origin: LOCAL, cookie, "content-type": "application/json" }, body: JSON.stringify({ email }) }), { params: Promise.resolve({ id: "worker" }) });
    const email = async () => (await db.prepare("SELECT email FROM account WHERE id='worker'").first<{ email: string }>())!.email;
    await withWorker({ DB: db, APP_URL: LOCAL, APP_ENV: "staging", BETTER_AUTH_SECRET: TEST_SECRET }, async () => {
      const refused = await patch("real.person@gmail.com");
      assert.equal(refused.status, 400);
      assert.deepEqual(await refused.json(), { error: STAGING_EMAIL_MESSAGE });
      assert.equal(await email(), "worker@example.test");
      assert.equal((await patch("other@example.test")).status, 200);
      assert.equal(await email(), "other@example.test");
    });
    await withWorker({ DB: db, APP_URL: LOCAL, APP_ENV: "production", BETTER_AUTH_SECRET: TEST_SECRET }, async () => {
      assert.equal((await patch("real.person@gmail.com")).status, 200);
      assert.equal(await email(), "real.person@gmail.com");
    });
  } finally { await proxy.dispose(); }
});
