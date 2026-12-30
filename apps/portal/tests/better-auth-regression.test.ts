import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import { createAccountAuth } from "../src/server/account-auth";
import { createLibrary } from "../src/server/better-auth";
import { clearPasswordStatements, setPassword } from "../src/server/credentials";
import { defaultPassword } from "../src/server/default-password";
import { hashPassword, tokenHash, verifyPassword } from "../src/server/password";
import { adminPasswordReset } from "../src/server/admin-password-reset";
import { generatePassword } from "../src/lib/generated-password";
import { patchUser } from "../src/server/user-admin";
import { POST as inviteUser } from "../src/app/api/users/route";
import { applyMigrationFile, openPortalDb, carryOverPasswords } from "./portal-db";

/** The made-up default invite password of the tests (tests/setup-env.ts). */
const DEFAULT_PASSWORD = defaultPassword();

/*
 * Plan 0081: Better Auth owns sign-in and sessions. These run the real library on a local D1 (workerd, through wrangler's simulator): the plan 0002 defects must not come back, and the
 * items the plan marked unverified are tested here: the D1 adapter, both date formats, integer emailVerified, the atomic reset claim, password carry-over, the signed cookie.
 */
const LOCAL = "http://localhost:3000", SECURE = "https://portal.test", PASSWORD = "made-up-password-123";
const auth = (database: D1Database, deliverMail?: (message: { to: string; subject: string; html: string; text: string }) => Promise<void>) => createAccountAuth(database, { APP_URL: LOCAL }, deliverMail);
const post = (a: ReturnType<typeof auth>, path: string, body: unknown = {}, cookie = "", origin: string | null = LOCAL, ip = "10.0.0.1") => a.handler(new Request(`${LOCAL}/api/auth/${path}`, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip, ...(origin ? { origin } : {}), ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) }));
const cookieOf = (response: Response) => response.headers.getSetCookie().find(line => line.includes("session_token=") && !/Max-Age=0/.test(line))!.split(";")[0];
const count = async (database: D1Database, sql: string, ...values: unknown[]) => (await database.prepare(sql).bind(...values).first<{ n: number }>())!.n;

async function seed(database: D1Database, id: string, extra: { role?: string; status?: string; verified?: number; mustChange?: number; password?: string | null; reset?: number } = {}) {
  const password = extra.password === undefined ? PASSWORD : extra.password;
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,?,?,?,?,?)")
    .bind(id, `Made Up ${id}`, `${id}@example.test`, extra.role ?? "staff", extra.status ?? "active", extra.verified ?? 1, password === null ? null : await hashPassword(password), extra.reset ?? 0, extra.mustChange ?? 0).run();
  await carryOverPasswords(database);
}
const inPortal = async (run: (database: D1Database, files: R2Bucket) => Promise<void>) => {
  const { proxy, database, files } = await openPortalDb();
  try { await run(database, files); } finally { await proxy.dispose(); }
};
const signIn = (a: ReturnType<typeof auth>, id: string, password = PASSWORD, ip?: string) => post(a, "sign-in/email", { email: `${id}@example.test`, password }, "", LOCAL, ip);

test("0023 keeps every account, carries over each usable hash and nothing else; the schema is what the library expects", async () => {
  const { proxy, database } = await openPortalDb("0022_player_cvs.sql");
  try {
    const hash = await hashPassword(PASSWORD);
    const row = (id: string, status: string, value: string | null, reset: number, mustChange = 0) => database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,'staff',?,1,?,?,?)").bind(id, id, `${id}@example.test`, status, value, reset, mustChange).run();
    await row("usable", "active", hash, 0); await row("no-hash", "active", null, 0); await row("reset", "active", hash, 1); await row("invited-staff", "invited", hash, 0, 1);
    await database.prepare("INSERT INTO legacy_credentials(id,accountId,providerId,userId,password) VALUES ('old','usable','credential','usable','old-hash')").run();
    await applyMigrationFile(database, "0023_better_auth_credential.sql");
    assert.equal(await count(database, "SELECT count(*) n FROM account"), 4);
    assert.deepEqual((await database.prepare("SELECT id,accountId,providerId,userId FROM credential ORDER BY id").all()).results, [
      { id: "backfill:invited-staff", accountId: "invited-staff", providerId: "credential", userId: "invited-staff" },
      { id: "backfill:usable", accountId: "usable", providerId: "credential", userId: "usable" },
    ]);
    assert.equal((await database.prepare("SELECT password FROM credential WHERE id='backfill:usable'").first<{ password: string }>())!.password, hash);
    assert.equal(await count(database, "SELECT count(*) n FROM credential WHERE updatedAt=createdAt"), 2, "untouched rows are recognisable");
    assert.equal(await count(database, "SELECT count(*) n FROM account WHERE password_hash IS NOT NULL"), 3, "the frozen column is untouched");
    assert.equal((await database.prepare("PRAGMA foreign_key_check").all()).results.length, 0);
    await database.prepare("DELETE FROM account WHERE id='usable'").run();
    assert.equal(await count(database, "SELECT count(*) n FROM credential WHERE userId='usable'"), 0, "ON DELETE CASCADE");
    // The library's own schema check, which runtime leaves off (one per request would read the whole schema).
    const library = await createLibrary({ database, baseURL: LOCAL, environment: "local", validateSchema: true, throttle: async () => undefined, mayStartSession: async () => true });
    const context = await library.$context;
    const check = context.explicitSchemaCheck as (() => Promise<void> | undefined) | undefined;
    assert.equal(typeof check, "function", "the adapter can compare the schema");
    await check!();
    // And it would have noticed: without the table it fails.
    await database.prepare("ALTER TABLE credential RENAME TO credential_away").run();
    const broken = await createLibrary({ database, baseURL: LOCAL, environment: "local", validateSchema: true, throttle: async () => undefined, mayStartSession: async () => true });
    await assert.rejects(async () => { await (await broken.$context as unknown as { explicitSchemaCheck: () => Promise<void> }).explicitSchemaCheck(); });
    await database.prepare("ALTER TABLE credential_away RENAME TO credential").run();
  } finally { await proxy.dispose(); }
});

test("carry-over: an existing PBKDF2 hash signs in through its backfilled row, also with a 256-character password; 257 is refused", async () => inPortal(async database => {
  const long = "x".repeat(256);
  await seed(database, "made-before"); await seed(database, "long", { password: long });
  const a = auth(database);
  assert.equal((await signIn(a, "made-before")).status, 200);
  assert.equal((await signIn(a, "long", long)).status, 200);
  assert.equal((await signIn(a, "long", long + "y")).status, 401);
}));

test("wrong password, unknown email, short password, bad address and missing fields all get the same 401 and message", async () => inPortal(async database => {
  await seed(database, "someone");
  const a = auth(database), answers = [
    await signIn(a, "someone", "wrong-password-1"), await signIn(a, "nobody", PASSWORD), await signIn(a, "nobody", "abc"),
    await post(a, "sign-in/email", { email: "not-an-address", password: PASSWORD }), await post(a, "sign-in/email", { email: "someone@example.test" }), await post(a, "sign-in/email", {}),
  ];
  for (const answer of answers) assert.deepEqual([answer.status, await answer.json()], [401, { error: "Invalid email or password" }]);
  assert.equal(await count(database, "SELECT count(*) n FROM session"), 0);
}));

test("sign-in: an HttpOnly, Lax, signed cookie of about 7 days, Secure on https; the body holds no token; callbackURL and rememberMe do nothing", async () => inPortal(async database => {
  await seed(database, "someone");
  const response = await signIn(auth(database), "someone");
  assert.deepEqual(await response.json(), { success: true });
  const line = response.headers.getSetCookie().find(item => item.includes("session_token="))!;
  assert.match(line, /^better-auth\.session_token=/); assert.match(line, /HttpOnly/); assert.match(line, /SameSite=Lax/i); assert.match(line, /Max-Age=604800/); assert.doesNotMatch(line, /Secure/);
  const https = await createAccountAuth(database, { APP_URL: SECURE }).handler(new Request(`${SECURE}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: SECURE }, body: JSON.stringify({ email: "someone@example.test", password: PASSWORD, callbackURL: "https://evil.test/", rememberMe: false }) }));
  const secure = https.headers.getSetCookie().find(item => item.includes("session_token="))!;
  assert.match(secure, /^__Secure-better-auth\.session_token=/); assert.match(secure, /Secure/); assert.match(secure, /Max-Age=604800/, "rememberMe is ignored");
  assert.equal(https.headers.get("location"), null, "no redirect from a request body");
  assert.deepEqual(await https.json(), { success: true });
}));

test("the rows the library reads: old and ISO dates, integer emailVerified, and a session made outside it", async () => inPortal(async database => {
  await seed(database, "someone");
  const a = auth(database), cookie = cookieOf(await signIn(a, "someone"));
  // The library writes ISO. A row written before it keeps CURRENT_TIMESTAMP's format in createdAt and updatedAt.
  await database.prepare("UPDATE session SET createdAt=CURRENT_TIMESTAMP,updatedAt=CURRENT_TIMESTAMP WHERE userId='someone'").run();
  const seen = await a.api.getSession({ headers: new Headers({ cookie }) });
  assert.equal(seen?.user.id, "someone"); assert.equal(seen?.user.emailVerified, 1);
  assert.match(seen!.session.expiresAt, /^\d{4}-\d{2}-\d{2}T.*Z$/);
  const library = await createLibrary({ database, baseURL: LOCAL, environment: "local", throttle: async () => undefined, mayStartSession: async () => true });
  const direct = await library.api.getSession({ headers: new Headers({ cookie }) });
  assert.ok(direct?.session.createdAt instanceof Date && !Number.isNaN(direct.session.createdAt.getTime()), "the old format reads as a date");
  assert.equal(direct?.user.emailVerified, true, "integer 1 reads as true");
  assert.ok(Math.abs(direct!.session.expiresAt.getTime() - (Date.now() + 7 * 86400000)) < 60000);
  await database.prepare("UPDATE session SET expiresAt='2000-01-01T00:00:00.000Z' WHERE userId='someone'").run();
  assert.equal(await a.api.getSession({ headers: new Headers({ cookie }) }), null, "an expired ISO date ends it");
}));

test("get-session: exactly user and session id and expiry, no token, null for a disabled account with a still-valid cookie, and no sliding renewal", async () => inPortal(async database => {
  await seed(database, "someone");
  const a = auth(database), cookie = cookieOf(await signIn(a, "someone"));
  const expiry = (await database.prepare("SELECT expiresAt,updatedAt FROM session WHERE userId='someone'").first<{ expiresAt: string; updatedAt: string }>())!;
  const get = () => a.handler(new Request(`${LOCAL}/api/auth/get-session`, { headers: { cookie } }));
  const answer = await get(), body = await answer.json() as { user: Record<string, unknown>; session: Record<string, unknown> };
  assert.deepEqual(Object.keys(body).sort(), ["session", "user"]);
  assert.deepEqual(Object.keys(body.session).sort(), ["expiresAt", "id"]);
  const stored = (await database.prepare("SELECT token FROM session").first<{ token: string }>())!.token;
  assert.equal(JSON.stringify(body).includes(stored), false, "no token");
  assert.equal(JSON.stringify(body).includes("password"), false);
  // A day's use later: the library would renew here if renewal were on (updateAge is one day by default).
  await database.prepare("UPDATE session SET updatedAt=?,createdAt=? WHERE userId='someone'").bind(new Date(Date.now() - 2 * 86400000).toISOString(), new Date(Date.now() - 2 * 86400000).toISOString()).run();
  await get();
  assert.equal((await database.prepare("SELECT expiresAt FROM session WHERE userId='someone'").first<{ expiresAt: string }>())!.expiresAt, expiry.expiresAt, "the expiry does not move");
  await database.prepare("UPDATE account SET status='disabled' WHERE id='someone'").run();
  assert.equal(await (await get()).json(), null);
  assert.equal(await count(database, "SELECT count(*) n FROM session WHERE userId='someone'"), 1, "the row is still there: the rule refuses it");
  assert.equal(await (await a.handler(new Request(`${LOCAL}/api/auth/get-session`))).json(), null);
}));

test("a database token without a valid signature, a wrong signature and an old fxp_session do not authenticate", async () => inPortal(async database => {
  await seed(database, "someone");
  const a = auth(database);
  await signIn(a, "someone");
  const token = (await database.prepare("SELECT token FROM session").first<{ token: string }>())!.token;
  for (const cookie of [`better-auth.session_token=${token}`, `better-auth.session_token=${token}.${"A".repeat(43)}%3D`, `fxp_session=${"a".repeat(64)}`]) assert.equal(await a.api.getSession({ headers: new Headers({ cookie }) }), null);
  // An old cookie is not an error, and goes at the next sign-in or sign-out.
  const old = `fxp_session=${"a".repeat(64)}`;
  const signedIn = await post(a, "sign-in/email", { email: "someone@example.test", password: PASSWORD }, old);
  assert.equal(signedIn.status, 200);
  assert.ok(signedIn.headers.getSetCookie().some(line => /^fxp_session=;.*Max-Age=0/.test(line)));
  const out = await post(a, "sign-out", {}, old);
  assert.equal(out.status, 200);
  assert.ok(out.headers.getSetCookie().some(line => /^fxp_session=;.*Max-Age=0/.test(line)));
}));

test("0002: a disabled account: right password is 401 with no cookie and no session; signed-in users lose access on the next request; reset links and requests do nothing", async () => inPortal(async database => {
  const mails: string[] = [];
  await seed(database, "off", { status: "disabled" }); await seed(database, "going");
  const a = auth(database, async message => { mails.push(message.to); });
  const refused = await signIn(a, "off");
  assert.deepEqual([refused.status, await refused.json()], [401, { error: "Invalid email or password" }]);
  assert.equal(refused.headers.getSetCookie().filter(line => line.includes("session_token=") && !/Max-Age=0/.test(line)).length, 0);
  assert.equal(await count(database, "SELECT count(*) n FROM session"), 0);
  const cookie = cookieOf(await signIn(a, "going"));
  assert.ok(await a.api.getSession({ headers: new Headers({ cookie }) }));
  // A link issued before disabling.
  const raw = "c".repeat(64);
  await database.prepare("INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,created_at) VALUES (?,'going','reset',9999999999,1)").bind(await tokenHash(raw)).run();
  await database.prepare("UPDATE account SET status='disabled' WHERE id='going'").run();
  assert.equal(await a.api.getSession({ headers: new Headers({ cookie }) }), null, "no delay from caching");
  assert.equal((await post(a, "reset-password", { token: raw, newPassword: "another-password-1" })).status, 400);
  assert.equal((await database.prepare("SELECT status FROM account WHERE id='going'").first<{ status: string }>())!.status, "disabled");
  assert.equal((await signIn(a, "going")).status, 401);
  assert.equal((await post(a, "request-password-reset", { email: "going@example.test" })).status, 200);
  assert.deepEqual(mails, []);
}));

test("0002: activation only through an open invitation; a reset link is refused; setting an invited player active does not let them sign in", async () => inPortal(async database => {
  await seed(database, "invited", { role: "player", status: "invited", verified: 0, password: null, reset: 1 });
  const a = auth(database), raw = "d".repeat(64);
  await database.prepare("INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,created_at) VALUES (?,'invited','reset',9999999999,1)").bind(await tokenHash(raw)).run();
  assert.equal((await post(a, "reset-password", { token: raw, newPassword: "another-password-1" })).status, 400, "a reset link for an invited account");
  const expired = "e".repeat(64), revoked = "f".repeat(64);
  await database.prepare("INSERT INTO invitations(id,user_id,expires_at) VALUES ('i1','invited',datetime('now','-1 day'))").run();
  await database.prepare("INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,created_at) VALUES (?,'invited','invite',1,1)").bind(await tokenHash(expired)).run();
  assert.equal((await post(a, "reset-password", { token: expired, newPassword: "another-password-1" })).status, 400);
  await database.prepare("INSERT INTO invitations(id,user_id,expires_at,revoked_at) VALUES ('i2','invited',datetime('now','+1 day'),CURRENT_TIMESTAMP)").run();
  await database.prepare("INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,created_at) VALUES (?,'invited','invite',9999999999,1)").bind(await tokenHash(revoked)).run();
  assert.equal((await post(a, "reset-password", { token: revoked, newPassword: "another-password-1" })).status, 400);
  assert.equal(await count(database, "SELECT count(*) n FROM credential WHERE userId='invited'"), 0, "no refused link wrote a password");
  await database.prepare("UPDATE account SET status='active',emailVerified=1 WHERE id='invited'").run();
  assert.equal((await signIn(a, "invited", "another-password-1")).status, 401);
  assert.equal((await signIn(a, "invited", "")).status, 401);
}));

test("0002: player activation signs in through the library with a signed cookie; a reset for anyone else signs in with the new password only", async () => inPortal(async database => {
  await seed(database, "new-player", { role: "player", status: "invited", verified: 0, password: null, reset: 1 });
  await seed(database, "active-one");
  const a = auth(database), invite = "1".repeat(64), reset = "2".repeat(64);
  await database.prepare("INSERT INTO invitations(id,user_id,expires_at) VALUES ('i','new-player',datetime('now','+1 day'))").run();
  await database.prepare("INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,created_at) VALUES (?,'new-player','invite',9999999999,1)").bind(await tokenHash(invite)).run();
  const accepted = await post(a, "reset-password", { token: invite, newPassword: "player-set-password-1", privacyTick: "guardian" });
  assert.deepEqual(await accepted.json(), { status: true, redirectTo: "/player/home" });
  const cookie = cookieOf(accepted);
  const session = await a.api.getSession({ headers: new Headers({ cookie }) });
  assert.deepEqual([session?.user.id, session?.user.status, session?.user.emailVerified], ["new-player", "active", 1]);
  assert.equal((await database.prepare("SELECT token FROM session WHERE userId='new-player'").first<{ token: string }>()) !== null, true);
  const expiresIn = new Date(session!.session.expiresAt).getTime() - Date.now();
  assert.ok(Math.abs(expiresIn - 7 * 86400000) < 60000, "7 days");
  assert.equal((await signIn(a, "new-player", "player-set-password-1")).status, 200);

  const old = cookieOf(await signIn(a, "active-one"));
  await database.prepare("INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,created_at) VALUES (?,'active-one','reset',9999999999,1)").bind(await tokenHash(reset)).run();
  const done = await post(a, "reset-password", { token: reset, newPassword: "a-new-password-22" });
  assert.deepEqual(await done.json(), { status: true });
  assert.equal(await a.api.getSession({ headers: new Headers({ cookie: old }) }), null, "the reset ends earlier sessions");
  assert.equal((await signIn(a, "active-one")).status, 401, "the old password stops");
  assert.equal((await signIn(a, "active-one", "a-new-password-22")).status, 200);
}));

test("the reset claim holds under two concurrent resets, and a losing request writes nothing", async () => inPortal(async database => {
  await seed(database, "racer");
  const a = auth(database), raw = "3".repeat(64);
  await database.prepare("INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,created_at) VALUES (?,'racer','reset',9999999999,1)").bind(await tokenHash(raw)).run();
  const answers = await Promise.all([post(a, "reset-password", { token: raw, newPassword: "first-new-password" }), post(a, "reset-password", { token: raw, newPassword: "second-new-password" })]);
  assert.deepEqual(answers.map(answer => answer.status).sort(), [200, 400]);
  const winner = answers[0].status === 200 ? "first-new-password" : "second-new-password", loser = winner === "first-new-password" ? "second-new-password" : "first-new-password";
  const stored = (await database.prepare("SELECT password FROM credential WHERE userId='racer'").first<{ password: string }>())!.password;
  assert.equal(await verifyPassword(winner, stored), true);
  assert.equal(await verifyPassword(loser, stored), false);
}));

test("0002: if the password write fails, the user sees an error and the old password still works", async () => inPortal(async database => {
  await seed(database, "someone");
  const raw = "4".repeat(64);
  await database.prepare("INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,created_at) VALUES (?,'someone','reset',9999999999,1)").bind(await tokenHash(raw)).run();
  const failing = { prepare: database.prepare.bind(database), exec: database.exec.bind(database), batch: async () => { throw new Error("D1 is down"); } } as unknown as D1Database;
  assert.equal((await post(auth(failing), "reset-password", { token: raw, newPassword: "never-stored-password" })).status, 400);
  assert.equal((await signIn(auth(database), "someone")).status, 200);
  assert.equal((await signIn(auth(database), "someone", "never-stored-password")).status, 401);
}));

test("0002: sign-out works with JSON, with no body and no content type, returns no 415, and the old cookie then gets nothing", async () => inPortal(async database => {
  await seed(database, "someone");
  const a = auth(database), cookie = cookieOf(await signIn(a, "someone"));
  const out = await post(a, "sign-out", {}, cookie);
  assert.deepEqual([out.status, await out.json()], [200, { success: true }]);
  assert.ok(out.headers.getSetCookie().some(line => line.includes("session_token=") && /Max-Age=0/.test(line)));
  assert.equal(await a.api.getSession({ headers: new Headers({ cookie }) }), null);
  assert.equal(await count(database, "SELECT count(*) n FROM session"), 0);
  const second = cookieOf(await signIn(a, "someone"));
  const bare = await a.handler(new Request(`${LOCAL}/api/auth/sign-out`, { method: "POST", headers: { origin: LOCAL, cookie: second } }));
  assert.equal(bare.status, 200);
  assert.equal((await post(a, "sign-out", {}, "")).status, 200, "no session is not an error");
}));

test("0002: origin runs first: a foreign or missing Origin gets 403 and the library is never reached", async () => inPortal(async database => {
  await seed(database, "someone");
  const a = auth(database), history = () => count(database, "SELECT count(*) n FROM sign_in_sessions"), throttles = () => count(database, "SELECT count(*) n FROM auth_rate_limits");
  for (const origin of ["https://evil.test", null]) for (const path of ["sign-in/email", "sign-out", "change-password", "settings/change-password", "request-password-reset", "reset-password"]) {
    assert.equal((await post(a, path, { email: "someone@example.test", password: PASSWORD }, "", origin)).status, 403, `${path} ${origin}`);
  }
  assert.equal(await count(database, "SELECT count(*) n FROM session"), 0); assert.equal(await history(), 0); assert.equal(await throttles(), 0);
}));

test("what the library has but the portal does not: 404, GET and POST, signed in or not; a user cannot change their own role", async () => inPortal(async database => {
  await seed(database, "someone");
  const a = auth(database), cookie = cookieOf(await signIn(a, "someone"));
  for (const path of ["sign-up/email", "update-user", "delete-user", "change-email", "set-password", "list-sessions", "revoke-session", "revoke-sessions", "reset-password/abc", "verify-email", "send-verification-email", "forget-password", "ok", "error", "dash/list-users", "dash/config", "events/list", "callback/x", "sign-in/social"]) {
    assert.equal((await post(a, path, { role: "admin", email: "someone@example.test", password: PASSWORD, newPassword: "abcdefgh1234", name: "x" }, cookie)).status, 404, `POST ${path}`);
    assert.equal((await a.handler(new Request(`${LOCAL}/api/auth/${path}`, { headers: { cookie } }))).status, 404, `GET ${path}`);
  }
  assert.equal((await database.prepare("SELECT role FROM account WHERE id='someone'").first<{ role: string }>())!.role, "staff");
}));

test("rate limit and history: the 11th attempt for one email gets 429, and success and failure both appear", async () => inPortal(async database => {
  await seed(database, "someone");
  const a = auth(database);
  assert.equal((await signIn(a, "someone")).status, 200);
  for (let index = 0; index < 9; index++) assert.equal((await signIn(a, "someone", "wrong-password-1")).status, 401);
  const blocked = await signIn(a, "someone");
  assert.equal(blocked.status, 429); assert.equal(blocked.headers.get("retry-after"), "900");
  assert.deepEqual(await blocked.json(), { error: "Too many attempts. Try again later." });
  assert.deepEqual((await database.prepare("SELECT status,count(*) n FROM sign_in_sessions WHERE account_id='someone' GROUP BY status ORDER BY status").all()).results, [{ status: "failure", n: 10 }, { status: "success", n: 1 }]);
  assert.equal((await post(a, "sign-in/email", { email: "other@example.test", password: "x" }, "", LOCAL, "10.0.0.2")).status, 401, "another address is not blocked");
}));

test("malformed JSON at sign-in is recorded and refused, as before", async () => inPortal(async database => {
  const answer = await auth(database).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, { method: "POST", headers: { origin: LOCAL, "content-type": "application/json" }, body: "{" }));
  assert.equal(answer.status, 400);
  assert.equal(await count(database, "SELECT count(*) n FROM sign_in_sessions WHERE status='failure'"), 1);
}));

test("invited staff sign in with the password made for them and can only change it; that password is refused as the new one; Settings waits; an admin's reset forces it again", async () => inPortal(async database => {
  await seed(database, "boss", { role: "admin" });
  const a = auth(database), admin = cookieOf(await signIn(a, "boss")), invitePassword = generatePassword(), resetPassword = generatePassword();
  const created = await a.api.createUser({ headers: new Headers({ cookie: admin }), body: { email: "New.Staff@example.test", name: "New Staff", role: "staff", password: invitePassword } });
  await database.prepare("INSERT INTO invitations(id,user_id,expires_at) VALUES ('inv',?,datetime('now','+7 days'))").bind(created.user.id).run();
  assert.equal(await count(database, "SELECT count(*) n FROM account WHERE id=? AND password_hash IS NULL", created.user.id), 1, "the frozen column stays empty for new accounts");
  assert.equal((await post(a, "sign-in/email", { email: "new.staff@example.test", password: DEFAULT_PASSWORD })).status, 401, "the shared default does not open it");
  const staff = cookieOf(await post(a, "sign-in/email", { email: "new.staff@example.test", password: invitePassword }));
  assert.equal(await a.api.getSession({ headers: new Headers({ cookie: staff }) }), null, "no staff session until the password changes");
  assert.equal((await a.api.getSession({ headers: new Headers({ cookie: staff }), allowPasswordChange: true }))?.user.mustChangePassword, true);
  assert.equal((await post(a, "settings/change-password", { newPassword: "a-new-password-22", confirmPassword: "a-new-password-22" }, staff)).status, 403);
  assert.equal((await post(a, "change-password", { newPassword: invitePassword }, staff)).status, 400);
  assert.equal((await post(a, "change-password", { newPassword: "a-new-password-22" }, staff)).status, 200);
  const after = await a.api.getSession({ headers: new Headers({ cookie: staff }) });
  assert.deepEqual([after?.user.status, after?.user.mustChangePassword, after?.user.role], ["active", false, "staff"], "the role is what it was created with");
  // The admin's reset.
  const request = () => new Request(`${LOCAL}/api/users/x/reset`, { method: "POST", headers: { origin: LOCAL, cookie: admin, "content-type": "application/json" }, body: JSON.stringify({ password: resetPassword }) });
  assert.equal((await adminPasswordReset(database, a, request(), created.user.id)).status, 200);
  assert.equal(await a.api.getSession({ headers: new Headers({ cookie: staff }) }), null, "signs them out");
  await database.prepare("DELETE FROM auth_rate_limits").run();
  const again = cookieOf(await post(a, "sign-in/email", { email: "new.staff@example.test", password: resetPassword }));
  assert.equal((await a.api.getSession({ headers: new Headers({ cookie: again }), allowPasswordChange: true }))?.user.mustChangePassword, true);
  await seed(database, "player-1", { role: "player" });
  assert.equal((await adminPasswordReset(database, a, request(), "player-1")).status, 409);
  await assert.rejects(a.api.createUser({ headers: new Headers({ cookie: admin }), body: { email: "x@example.test", name: "X", role: "superuser", password: invitePassword } }), /Invalid role/);
  assert.equal(await count(database, "SELECT count(*) n FROM account WHERE email='x@example.test'"), 0, "no account left behind");
}));

test("password writes: credential changes, account.password_hash does not; a re-invite clears both", async () => inPortal(async database => {
  await seed(database, "someone");
  const frozen = (await database.prepare("SELECT password_hash p FROM account WHERE id='someone'").first<{ p: string }>())!.p;
  const a = auth(database), cookie = cookieOf(await signIn(a, "someone"));
  assert.equal((await post(a, "change-password", { currentPassword: PASSWORD, newPassword: "a-new-password-22" }, cookie)).status, 200);
  const row = (await database.prepare("SELECT id,password,createdAt,updatedAt FROM credential WHERE userId='someone'").first<{ id: string; password: string; createdAt: string; updatedAt: string }>())!;
  assert.equal(await verifyPassword("a-new-password-22", row.password), true);
  assert.notEqual(row.updatedAt, row.createdAt, "the cutover script can tell it was touched");
  assert.equal((await database.prepare("SELECT password_hash p FROM account WHERE id='someone'").first<{ p: string }>())!.p, frozen);
  assert.equal((await post(a, "change-password", { currentPassword: PASSWORD, newPassword: "another-password-3" }, cookie)).status, 401, "the current password is read from credential");
  await setPassword(database, "someone", "set-by-helper-1");
  assert.equal((await signIn(a, "someone", "set-by-helper-1")).status, 200);
  await database.batch(clearPasswordStatements(database, "someone"));
  assert.equal(await count(database, "SELECT count(*) n FROM credential WHERE userId='someone'"), 0);
  assert.equal((await database.prepare("SELECT password_hash p FROM account WHERE id='someone'").first<{ p: string | null }>())!.p, null);
}));

test("only credentials.ts writes account.password_hash, and only ever NULL; no other file touches credential's password directly", () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap(name => { const full = join(dir, name); return statSync(full).isDirectory() ? files(full) : /\.tsx?$/.test(name) ? [full] : []; });
  const writers: string[] = [], allowed = ["src/server/credentials.ts"];
  for (const file of [...files(resolve("src")), ...files(resolve("scripts"))]) {
    const text = readFileSync(file, "utf8"), relative = file.slice(resolve(".").length + 1);
    const writes = /(?:UPDATE account SET[^"`]*\bpassword_hash\b|INTO account\s*\([^)]*\bpassword_hash\b)/.test(text);
    if (writes && !allowed.includes(relative)) writers.push(relative);
    if (/UPDATE credential\b|INTO credential\b/.test(text) && !allowed.includes(relative) && relative !== "scripts/auth-cutover.ts") writers.push(`${relative} (credential)`);
  }
  assert.deepEqual(writers, []);
  assert.match(readFileSync(resolve("src/server/credentials.ts"), "utf8"), /SET password_hash=NULL/);
  assert.equal(/password_hash=[^N]/.test(readFileSync(resolve("src/server/credentials.ts"), "utf8")), false);
});

test("a secret is required outside a local run; a local run never uses a fixed one", async () => inPortal(async database => {
  await assert.rejects(createAccountAuth(database, { APP_URL: SECURE, environment: "production" }).api.getSession({ headers: new Headers({ cookie: "__Secure-better-auth.session_token=x.y" }) }), /BETTER_AUTH_SECRET is not set/);
  await assert.rejects(createAccountAuth(database, { APP_URL: SECURE, environment: "staging" }).api.getSession({ headers: new Headers({ cookie: "__Secure-better-auth.session_token=x.y" }) }), /BETTER_AUTH_SECRET is not set/);
}));

test("the last active admin can't be demoted or disabled, on the new sessions; a role or hub change signs that user out", async () => inPortal(async database => {
  await seed(database, "only-admin", { role: "admin" }); await seed(database, "worker");
  const a = auth(database), admin = cookieOf(await signIn(a, "only-admin")), worker = cookieOf(await signIn(a, "worker"));
  const patch = (id: string, body: unknown) => patchUser({ database, auth: a, environment: "local" }, new Request(`${LOCAL}/api/users/${id}`, { method: "PATCH", headers: { origin: LOCAL, cookie: admin, "content-type": "application/json" }, body: JSON.stringify(body) }), id);
  assert.equal((await patch("only-admin", { role: "staff" })).status, 409);
  assert.equal((await patch("only-admin", { status: "disabled" })).status, 409);
  assert.ok(await a.api.getSession({ headers: new Headers({ cookie: admin }) }), "still admin");
  assert.equal((await patch("worker", { role: "closer" })).status, 200);
  assert.equal(await a.api.getSession({ headers: new Headers({ cookie: worker }) }), null, "signed out by the change");
  const again = cookieOf(await signIn(a, "worker"));
  assert.equal((await a.api.getSession({ headers: new Headers({ cookie: again }) }))?.user.role, "closer");
}));

test("0002: a failed invite leaves no account behind; an invalid role leaves none either", async () => inPortal(async database => {
  await seed(database, "boss", { role: "admin" });
  const context = Symbol.for("__cloudflare-context__"), global = globalThis as unknown as Record<symbol, unknown>, previous = global[context];
  const cookie = cookieOf(await signIn(auth(database), "boss"));
  // createUser's own batch succeeds; the route's next one fails, as if D1 went away between the two.
  let batches = 0;
  const failing = { prepare: database.prepare.bind(database), exec: database.exec.bind(database), batch: (statements: D1PreparedStatement[]) => { if (++batches === 2) throw new Error("D1 is down"); return database.batch(statements); } } as unknown as D1Database;
  const invite = (body: unknown) => inviteUser(new Request(`${LOCAL}/api/users`, { method: "POST", headers: { origin: LOCAL, cookie, "content-type": "application/json" }, body: JSON.stringify(body) }));
  global[context] = { env: { DB: failing, APP_URL: LOCAL }, cf: {}, ctx: { waitUntil: () => undefined } };
  try {
    assert.equal((await invite({ email: "new@example.test", name: "New", role: "staff", password: generatePassword() })).status, 400);
    assert.equal(batches, 2, "the invite got as far as the failing batch");
    assert.equal(await count(database, "SELECT count(*) n FROM account WHERE email='new@example.test'"), 0, "no orphan");
    assert.equal(await count(database, "SELECT count(*) n FROM credential c LEFT JOIN account a ON a.id=c.userId WHERE a.id IS NULL"), 0, "no orphan credential");
    assert.equal((await invite({ email: "bad@example.test", name: "Bad", role: "superuser", password: generatePassword() })).status, 400);
    assert.equal(await count(database, "SELECT count(*) n FROM account WHERE email='bad@example.test'"), 0);
  } finally { global[context] = previous; }
}));
