import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { betterAuth } from "better-auth";
import { sentinel as rawSentinel } from "@better-auth/infra";
import { parseEnvFile } from "../src/lib/env-file";
import { createAccountAuth } from "../src/server/account-auth";
import { createLibrary } from "../src/server/better-auth";
import { ACTIVITY_INTERVAL_MS, loadDash, loadSentinel, SENTINEL_SECURITY, SENTINEL_SETTING, sentinelEnabled } from "../src/server/better-auth-dash";
import { sentinel as stub } from "../src/server/better-auth-infra-stub";
import { hashPassword } from "../src/server/password";
import { openPortalDb, carryOverPasswords, TEST_SECRET } from "./portal-db";

/*
 * Plan 0082: activity tracking and Sentinel, staging only. Sentinel runs only when BETTER_AUTH_SENTINEL is "on", every check is log only, and whatever the vendor answers (a verdict, a 4xx the plugin
 * fails closed on, a 5xx, a timeout) a sign-in gets the answer it would get with Sentinel off. fetch is always a fake that plays the vendor: nothing here reaches it.
 */
const ORIGIN = "https://portal.test", KEY = "made-up-dash-key", PASSWORD = "made-up-password-123", WRONG = "wrong-password-1";
type Call = { url: string; path: string; body?: string };
const outbound: Call[] = [];
/** What the fake vendor answers to /api/v1/security/check. */
type Verdict = "allow" | "block" | "credential_stuffing_cooldown" | 402 | 400 | 429 | 500 | "timeout";
let verdict: Verdict = "allow";
const realFetch = globalThis.fetch;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
test.before(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input), path = new URL(url).pathname;
    const body = typeof init?.body === "string" ? init.body : input instanceof Request ? await input.clone().text() : undefined;
    outbound.push({ url, path, body });
    if (path === "/api/v1/security/check") {
      if (verdict === "timeout") return new Promise<Response>((_, reject) => { const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined); signal?.addEventListener("abort", () => reject(signal.reason ?? new DOMException("aborted", "AbortError"))); setTimeout(() => reject(new Error("the fake vendor never answered")), 10_000); });
      if (typeof verdict === "number") return json({ error: "made-up vendor error" }, verdict);
      if (verdict === "allow") return json({ action: "allow" });
      return json({ action: "block", reason: verdict === "block" ? "bot_detected" : "credential_stuffing_cooldown" });
    }
    if (path === "/api/v1/security/track-failed-login") return json({ blocked: false });
    return json({});
  }) as typeof fetch;
});
test.after(() => { globalThis.fetch = realFetch; });

const request = (path: string, init: RequestInit & { json?: unknown } = {}) => new Request(`${ORIGIN}/api/auth/${path}`, { method: init.method ?? (init.json !== undefined ? "POST" : "GET"), headers: { ...(init.json !== undefined ? { "content-type": "application/json" } : {}), ...init.headers as Record<string, string> }, body: init.json !== undefined ? JSON.stringify(init.json) : undefined });
const signIn = (email: string, password: string, headers: Record<string, string> = {}) => request("sign-in/email", { json: { email, password }, headers: { origin: ORIGIN, "cf-connecting-ip": "203.0.113.7", ...headers } });
const seed = async (database: D1Database, id: string) => {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,?,1,?,0,0)").bind(id, `Made Up ${id}`, `${id}@example.test`, "staff", "active", await hashPassword(PASSWORD)).run();
  await carryOverPasswords(database);
};
const inPortal = async (run: (database: D1Database) => Promise<void>) => {
  const { proxy, database } = await openPortalDb(); outbound.length = 0; verdict = "allow";
  try { await run(database); } finally { await proxy.dispose(); }
};
const staging = (database: D1Database, sentinel: string | undefined, extra = {}) => createAccountAuth(database, { APP_URL: ORIGIN, environment: "staging", BETTER_AUTH_SECRET: TEST_SECRET, BETTER_AUTH_API_KEY: KEY, BETTER_AUTH_SENTINEL: sentinel, ...extra });
const settle = () => new Promise(done => setTimeout(done, 80));
const security = () => outbound.filter(call => call.path.startsWith("/api/v1/security/"));
const historyOf = async (database: D1Database, id: string) => (await database.prepare("SELECT status FROM sign_in_sessions WHERE account_id=? ORDER BY rowid").bind(id).all<{ status: string }>()).results.map(row => row.status);
/** Quiet the expected "would have refused" and "sent as the one 401" warnings, and keep them to check. */
const quietly = async <T>(run: (warnings: string[]) => Promise<T>) => {
  const warnings: string[] = [], warn = console.warn, error = console.error;
  console.warn = (...args: unknown[]) => { warnings.push(args.map(String).join(" ")); };
  console.error = () => undefined;
  try { return await run(warnings); } finally { console.warn = warn; console.error = error; }
};

test("sentinelEnabled: staging, a key and exactly \"on\"; everything else is off, so the default is off", () => {
  assert.equal(sentinelEnabled({ appEnv: "staging", key: "k", setting: "on" }), true);
  assert.equal(sentinelEnabled({ appEnv: "staging", key: "k", setting: " ON " }), true);
  for (const [appEnv, key, setting] of [["staging", "k", undefined], ["staging", "k", ""], ["staging", "k", "off"], ["staging", "k", "true"], ["staging", "k", "1"], ["staging", "", "on"], ["production", "k", "on"], ["local", "k", "on"], ["unknown", "k", "on"], [undefined, "k", "on"]] as const)
    assert.equal(sentinelEnabled({ appEnv, key, setting }), false, `${appEnv} ${key} ${setting}`);
  assert.equal(SENTINEL_SETTING, "BETTER_AUTH_SENTINEL");
});

test("acceptance 34 still holds for both plugins: neither is built off staging, and the stub throws for each", async () => {
  for (const appEnv of ["production", "local", "unknown", undefined]) {
    assert.equal(await loadDash({ appEnv, key: KEY }), undefined);
    assert.equal(await loadSentinel({ appEnv, key: KEY, setting: "on" }), undefined);
  }
  assert.equal(await loadSentinel({ appEnv: "staging", key: KEY, setting: "off" }), undefined);
  assert.equal((await loadSentinel({ appEnv: "staging", key: KEY, setting: "on" }))?.id, "sentinel");
  assert.throws(() => stub(), /not part of this build/);
  const names = (file: string) => Object.keys(parseEnvFile(readFileSync(resolve(file), "utf8")));
  assert.equal(names(".env.production").includes(SENTINEL_SETTING), false, "production's file has no switch");
  assert.equal(names(".env.staging").includes(SENTINEL_SETTING), true, "staging's has it (encrypted; env-files.test.ts checks ciphertext)");
  assert.match(readFileSync(resolve("src/server/auth.ts"), "utf8"), /BETTER_AUTH_SENTINEL: environment === "staging" \? await envValue\(SENTINEL_SETTING\) : undefined/, "read on staging only");
});

test("every Sentinel check is log only, email normalization and validation are off, and the plugin order ends with the portal's answer", async () => inPortal(async database => {
  for (const [name, value] of Object.entries(SENTINEL_SECURITY)) {
    const action = (value as { action?: string }).action, enabled = (value as { enabled?: boolean }).enabled;
    assert.ok(enabled === false || action === "log", `${name}: ${JSON.stringify(value)}`);
  }
  assert.equal(SENTINEL_SECURITY.emailNormalization.enabled, false);
  assert.equal(SENTINEL_SECURITY.emailValidation.enabled, false);
  const library = await createLibrary({ database, baseURL: ORIGIN, environment: "staging", secret: TEST_SECRET, dashKey: KEY, sentinel: "on", throttle: async () => undefined, mayStartSession: async () => true });
  const { options } = await library.$context;
  assert.deepEqual(options.plugins?.map(plugin => plugin.id), ["dash", "sentinel", "fxp-sign-in-answer"]);
  assert.equal(options.rateLimit?.enabled, false, "the library's own rate limiter stays off");
  const off = await createLibrary({ database, baseURL: ORIGIN, environment: "staging", secret: TEST_SECRET, dashKey: KEY, sentinel: "off", throttle: async () => undefined, mayStartSession: async () => true });
  assert.deepEqual((await off.$context).options.plugins?.map(plugin => plugin.id), ["dash", "fxp-sign-in-answer"]);
}));

test("why the wrapper is there: the plugin as shipped fails closed, so a vendor 402 or 400 refuses a right password", async () => inPortal(async database => {
  await seed(database, "seed-closer");
  for (const status of [402, 400] as const) {
    verdict = status;
    const raw = betterAuth({ baseURL: ORIGIN, basePath: "/api/auth", secret: TEST_SECRET, database, telemetry: { enabled: false }, logger: { level: "error" }, rateLimit: { enabled: false }, user: { modelName: "account" }, account: { modelName: "credential" }, emailAndPassword: { enabled: true }, plugins: [rawSentinel({ apiKey: KEY, security: SENTINEL_SECURITY })] });
    const answer = await quietly(() => raw.handler(signIn("seed-closer@example.test", PASSWORD)));
    assert.equal(answer.status, 403, `${status}: the raw plugin refuses everyone`);
  }
}));

const MATRIX: Verdict[] = ["allow", "block", "credential_stuffing_cooldown", 402, 400, 429, 500, "timeout"];
for (const setting of ["on", "off", undefined] as const) {
  test(`kill switch ${String(setting)}: for every vendor answer a right password signs in and a wrong one gets the one 401, with the same history rows and throttle counts`, async () => inPortal(async database => {
    await seed(database, "seed-closer");
    const auth = staging(database, setting);
    await quietly(async warnings => {
      for (const answer of MATRIX) {
        verdict = answer; outbound.length = 0; warnings.length = 0;
        await database.prepare("DELETE FROM auth_rate_limits").run();
        const ok = await auth.handler(signIn("seed-closer@example.test", PASSWORD));
        assert.deepEqual([ok.status, await ok.json()], [200, { success: true }], `${String(setting)} ${answer}: right password`);
        assert.ok(ok.headers.getSetCookie().some(line => line.includes("session_token=")), "a session cookie");
        const bad = await auth.handler(signIn("seed-closer@example.test", WRONG));
        assert.deepEqual([bad.status, await bad.json()], [401, { error: "Invalid email or password" }], `${String(setting)} ${answer}: wrong password`);
        const counts = (await database.prepare("SELECT attempts FROM auth_rate_limits ORDER BY attempts").all<{ attempts: number }>()).results.map(row => row.attempts);
        assert.deepEqual(counts, [2, 2], "the IP and email throttles each counted both");
        await settle();
        const checks = security().filter(call => call.path === "/api/v1/security/check").length;
        assert.equal(checks, setting === "on" ? 2 : 0, `${String(setting)} ${answer}: one check per sign-in when on, none when off`);
        if (setting !== "on") assert.deepEqual(security(), [], "off: no Sentinel call at all");
        // On, a refusal (a verdict, or the plugin failing closed on a 400 or 402) was thrown and dropped by the wrapper: logged, never answered. Fail-open answers throw nothing.
        const refused = warnings.filter(line => line.includes("Sentinel would have refused /sign-in/email (403)")).length;
        assert.equal(refused, setting === "on" && ["block", "credential_stuffing_cooldown", 402, 400].includes(answer) ? 2 : 0, `${String(setting)} ${answer}: ${warnings.join(" | ")}`);
        assert.equal(warnings.some(line => line.includes("sent as the one 401")), false, "the wrapper, not the mapping, kept the answer");
      }
    });
    assert.deepEqual(await historyOf(database, "seed-closer"), MATRIX.flatMap(() => ["success", "failure"]), "one row per attempt, as with Sentinel off");
  }));
}

test("what Sentinel is sent: no password, only the @example.test address typed, the tester's IP, and an HMAC on failure", async () => inPortal(async database => {
  await seed(database, "seed-closer");
  const auth = staging(database, "on");
  await auth.handler(signIn("seed-closer@example.test", PASSWORD));
  await auth.handler(signIn("seed-closer@example.test", WRONG));
  await auth.handler(signIn("nobody@example.test", WRONG));
  // A real address never reaches the library on staging (plan 0081, Decision 15), so never Sentinel either.
  await auth.handler(signIn("someone@gmail.com", WRONG));
  await settle();
  const sent = outbound.filter(call => /better-auth\.com/.test(call.url));
  assert.ok(security().length >= 3, "Sentinel did run");
  const text = sent.map(call => call.body ?? "").join("\n");
  for (const secret of [PASSWORD, WRONG, "pbkdf2", TEST_SECRET]) assert.equal(text.includes(secret), false, `no ${secret.slice(0, 6)}...`);
  assert.equal(text.includes("gmail.com"), false);
  const emails = [...text.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]+/g)].map(match => match[0]);
  assert.ok(emails.length > 0);
  for (const email of emails) assert.match(email, /@example\.test$/, email);
  const failed = security().filter(call => call.path === "/api/v1/security/track-failed-login").map(call => JSON.parse(call.body!) as Record<string, unknown>);
  assert.equal(failed.length, 2, "one report per failed password");
  for (const body of failed) { assert.match(String(body.passwordHash), /^[0-9a-f]{64}$/); assert.equal(body.ip, "203.0.113.7"); }
  assert.ok(security().some(call => call.path === "/api/v1/security/clear-failed-attempts"), "a success clears the count");
}));

test("a throttled sign-in never reaches Sentinel, and made-up identification headers are dropped, so no KV lookup", async () => inPortal(async database => {
  await seed(database, "seed-closer");
  const auth = staging(database, "on");
  for (let attempt = 0; attempt < 10; attempt++) await auth.handler(signIn("seed-closer@example.test", WRONG));
  await settle(); outbound.length = 0;
  const throttled = await auth.handler(signIn("seed-closer@example.test", WRONG));
  assert.equal(throttled.status, 429);
  await settle();
  assert.deepEqual(security(), [], "the portal's throttle answered first");
  await database.prepare("DELETE FROM auth_rate_limits").run(); outbound.length = 0;
  await auth.handler(signIn("seed-closer@example.test", PASSWORD, { "x-request-id": "made-up-request", "x-sentinel-request-id": "made-up-request", "x-visitor-id": "made-up-visitor" }));
  await settle();
  assert.deepEqual(outbound.filter(call => call.path.startsWith("/api/v1/identify")), []);
  const check = JSON.parse(security().find(call => call.path === "/api/v1/security/check")!.body!) as Record<string, unknown>;
  assert.equal(check.visitorId, null); assert.equal(check.requestId, null);
}));

test("Decision 5: any other library answer becomes the one 401 with its history row, and no session cookie", async () => inPortal(async database => {
  await seed(database, "seed-closer");
  const auth = staging(database, "on");
  await database.prepare("DROP TABLE session").run();
  const answer = await quietly(async warnings => {
    const response = await auth.handler(signIn("seed-closer@example.test", PASSWORD));
    assert.ok(warnings.some(line => /answered 5\d\d by the library; sent as the one 401/.test(line)), warnings.join("\n"));
    return response;
  });
  assert.deepEqual([answer.status, await answer.json()], [401, { error: "Invalid email or password" }]);
  assert.equal(answer.headers.getSetCookie().some(line => line.includes("session_token=") && !/max-age=0/i.test(line)), false);
  assert.deepEqual(await historyOf(database, "seed-closer"), ["failure"]);
}));

test("activity tracking: lastActiveAt is written at sign-in through the background handler, then at most once per interval", async () => inPortal(async database => {
  await seed(database, "seed-closer");
  const writes: string[] = [], held: Promise<unknown>[] = [];
  const counted = new Proxy(database, { get: (target, name) => name === "prepare" ? (sql: string) => { if (/UPDATE\s+"?account"?\s+SET[^;]*lastActiveAt/i.test(sql)) writes.push(sql); return target.prepare(sql); } : (target as unknown as Record<string | symbol, unknown>)[name] instanceof Function ? ((target as unknown as Record<string | symbol, (...args: unknown[]) => unknown>)[name]).bind(target) : (target as unknown as Record<string | symbol, unknown>)[name] }) as D1Database;
  const auth = staging(counted, "off", { background: (work: Promise<unknown>) => { held.push(work); } });
  const lastActive = async () => (await database.prepare("SELECT lastActiveAt FROM account WHERE id='seed-closer'").first<{ lastActiveAt: string | null }>())?.lastActiveAt ?? null;
  assert.equal(await lastActive(), null);
  const login = await auth.handler(signIn("seed-closer@example.test", PASSWORD));
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie().find(line => line.includes("session_token="))!.split(";")[0];
  assert.ok(held.length > 0, "the write went to the background handler");
  for (let seen = 0; seen < held.length;) { const batch = held.slice(seen); seen = held.length; await Promise.allSettled(batch); }
  const first = await lastActive();
  assert.ok(first && !Number.isNaN(Date.parse(first)), `written: ${first}`);
  const atSignIn = writes.length;
  assert.ok(atSignIn >= 1);
  for (let read = 0; read < 5; read++) assert.equal((await auth.api.getSession({ headers: new Headers({ cookie }) }))?.user.id, "seed-closer");
  await Promise.allSettled(held);
  assert.equal(writes.length, atSignIn, "no further write inside the interval");
  // Older than the interval: the next session read writes once more, and only once.
  await database.prepare("UPDATE account SET lastActiveAt=? WHERE id='seed-closer'").bind(new Date(Date.now() - ACTIVITY_INTERVAL_MS - 60_000).toISOString()).run();
  for (let read = 0; read < 3; read++) await auth.api.getSession({ headers: new Headers({ cookie }) });
  for (let seen = 0; seen < held.length;) { const batch = held.slice(seen); seen = held.length; await Promise.allSettled(batch); }
  assert.equal(writes.length - atSignIn, 1, "exactly one more write");
  // Production and local: no plugin, so nothing is written.
  await database.prepare("UPDATE account SET lastActiveAt=NULL").run();
  for (const environment of ["production", "local"] as const) {
    const other = createAccountAuth(database, { APP_URL: ORIGIN, environment, BETTER_AUTH_SECRET: TEST_SECRET, BETTER_AUTH_API_KEY: KEY, BETTER_AUTH_SENTINEL: "on" });
    await database.prepare("DELETE FROM auth_rate_limits").run();
    assert.equal((await other.handler(signIn("seed-closer@example.test", PASSWORD))).status, 200);
  }
  await settle();
  assert.equal(await lastActive(), null);
}));
