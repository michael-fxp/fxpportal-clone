import assert from "node:assert/strict";
import test from "node:test";
import { GENERATED_PASSWORD_REFUSED, generatePassword } from "../src/lib/generated-password";
import { DEFAULT_STAFF_HUB_KEYS } from "../src/lib/hubs";
import { createAccountAuth } from "../src/server/account-auth";
import { defaultPassword } from "../src/server/default-password";
import { hashPassword, verifyPassword } from "../src/server/password";
import { GET as listUsers, POST as inviteUser } from "../src/app/api/users/route";
import { GET as readUser } from "../src/app/api/users/[id]/route";
import { POST as resetPassword } from "../src/app/api/users/[id]/reset-password/route";
import { carryOverPasswords, openPortalDb } from "./portal-db";

/*
 * Issue #900, the server side. Each test calls the Next route handler itself (POST /api/users, POST /api/users/{id}/reset-password) on a local D1 with a real session cookie,
 * then signs in through the auth handler. The password a route is sent is the one the admin's browser generated; the route checks it and stores a hash only.
 * Every name and address is made up.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", PASSWORD = "Own-chosen-password-1";
/** The made-up shared default of the tests (tests/setup-env.ts): what every invite and reset set before this issue. */
const SHARED_DEFAULT = defaultPassword();
const CONTEXT = Symbol.for("__cloudflare-context__");
// An invite and a reset send no email and call nothing outside: any request that leaves the process fails the test.
const realFetch = globalThis.fetch, outbound: string[] = [];
test.before(() => { globalThis.fetch = (async (input: unknown) => { outbound.push(String(input)); throw new Error("Network is off in tests."); }) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; assert.deepEqual(outbound, [], "nothing left the process"); });
const ROLES = ["admin", "staff", "closer"] as const;
/** Bodies both routes refuse: no password, and each way of breaking the rule. `value` is what must never come back. */
const REFUSED: [string, unknown, string][] = [
  ["no password", undefined, ""],
  ["too short", "Ab2!", "Ab2!"],
  ["17 characters", "Abcdefg2!hijkmnpq", "Abcdefg2!hijkmnpq"],
  ["one group only", "aaaaaaaaaaaaaaaa", "aaaaaaaaaaaaaaaa"],
  ["no special", "Abcdefgh2345678x", "Abcdefgh2345678x"],
  ["no number", "Abcdefgh!@#$%^&*", "Abcdefgh!@#$%^&*"],
  ["a character outside the set", "Abcdefg2!hijkm n", "Abcdefg2!hijkm n"],
  ["an ambiguous character", "Abcdefg2!hijkmO0", "Abcdefg2!hijkmO0"],
  ["not text", 1234567890123456, "1234567890123456"],
];

async function inPortal(run: (database: D1Database) => Promise<void>) {
  const { proxy, database, files } = await openPortalDb();
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env: { DB: database, PORTAL_FILES: files }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  try { await run(database); } finally { global[CONTEXT] = previous; await proxy.dispose(); }
}

const auth = (database: D1Database) => createAccountAuth(database, { APP_URL: LOCAL });
const authPost = (database: D1Database, path: string, body: unknown, cookie = "") => auth(database).handler(new Request(`${LOCAL}/api/auth/${path}`, { method: "POST", headers: { "content-type": "application/json", origin: LOCAL, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) }));
const cookieOf = (response: Response) => response.headers.get("set-cookie")!.split(";")[0]!;
async function signIn(database: D1Database, email: string, password: string) {
  await database.prepare("DELETE FROM auth_rate_limits").run();
  return authPost(database, "sign-in/email", { email, password });
}

/** An active account of the given role that chose `PASSWORD` itself; returns its session cookie. */
async function signedIn(database: D1Database, id: string, role: string) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,'active',1,?,0,0)")
    .bind(id, id, `${id}@example.test`, role, await hashPassword(PASSWORD)).run();
  await carryOverPasswords(database);
  const login = await signIn(database, `${id}@example.test`, PASSWORD);
  assert.equal(login.status, 200, `${id} signs in`);
  return cookieOf(login);
}

/** A request as the browser sends it. `raw` is a body that is not JSON. */
function request(path: string, { body, raw, cookie = "" }: { body?: unknown; raw?: string; cookie?: string } = {}) {
  return new Request(`${ORIGIN}${path}`, { method: "POST", headers: { host: "portal.test", origin: ORIGIN, "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
}
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const count = async (database: D1Database, sql: string, ...values: unknown[]) => (await database.prepare(sql).bind(...values).first<{ n: number }>())!.n;
const storedHash = async (database: D1Database, id: string) => (await database.prepare("SELECT password FROM credential WHERE userId=? AND providerId='credential'").bind(id).first<{ password: string }>())?.password ?? null;
/** Every row a password could have leaked into, as text. The credential table is left out: it holds the hash. */
async function rowsText(database: D1Database) {
  const tables = ["account", "invitations", "audit_events", "user_hub_access", "auth_tokens", "session", "sign_in_sessions"];
  return JSON.stringify(await Promise.all(tables.map(async table => (await database.prepare(`SELECT * FROM ${table}`).all()).results)));
}
/** Runs `work` and returns everything it wrote to the console. */
async function logged(work: () => Promise<void>) {
  const lines: string[] = [], methods = ["log", "info", "warn", "error", "debug"] as const, saved = methods.map(method => console[method]);
  for (const method of methods) console[method] = (...args: unknown[]) => { lines.push(args.map(arg => arg instanceof Error ? `${arg.message} ${arg.stack}` : typeof arg === "string" ? arg : JSON.stringify(arg)).join(" ")); };
  try { await work(); } finally { methods.forEach((method, index) => { console[method] = saved[index]!; }); }
  return lines.join("\n");
}

test("POST /api/users: an Admin, a Staff and a Closer each start on the password sent for them, stored as a hash only, and must change it", async () => inPortal(async database => {
  const admin = await signedIn(database, "boss", "admin");
  const sent: string[] = [];
  for (const role of ROLES) {
    const password = generatePassword(), email = `new-${role}@example.test`;
    sent.push(password);
    let answer!: Response, text = "";
    const log = await logged(async () => { answer = await inviteUser(request("/api/users", { cookie: admin, body: { email, name: `New ${role}`, role, password } })); text = await answer.text(); });
    assert.equal(answer.status, 201, `${role}: ${text}`);
    const { id } = JSON.parse(text) as { id: string };
    assert.deepEqual(JSON.parse(text), { id, status: "invited" }, "the answer is the id and the status");
    assert.ok(!text.includes(password) && !log.includes(password), "the password is in no answer and no log");

    const hash = await storedHash(database, id);
    assert.match(hash!, /^pbkdf2-sha256\$/, "a hash, not the value");
    assert.equal(await verifyPassword(password, hash), true, "the hash is of the password sent");
    assert.equal(await verifyPassword(SHARED_DEFAULT, hash), false, "not the shared default");
    assert.deepEqual(await database.prepare("SELECT status,must_change_password,role,password_hash FROM account WHERE id=?").bind(id).first(), { status: "invited", must_change_password: 1, role, password_hash: null });
    assert.ok(!(await rowsText(database)).includes(password), "no account, invitation or audit row holds the password");
    assert.deepEqual(JSON.parse((await database.prepare("SELECT metadata_json FROM audit_events WHERE action='user.invited' AND affected_user_id=?").bind(id).first<{ metadata_json: string }>())!.metadata_json),
      role === "staff" ? { role, hubs: DEFAULT_STAFF_HUB_KEYS.join(",") } : { role }, "the audit row keeps the role and workspaces only");
    assert.equal(await count(database, "SELECT count(*) n FROM user_hub_access WHERE user_id=?", id), role === "staff" ? DEFAULT_STAFF_HUB_KEYS.length : 0, "staff workspaces save as before");

    assert.equal((await signIn(database, email, SHARED_DEFAULT)).status, 401, "the shared default does not sign a new account in");
    const login = await signIn(database, email, password);
    assert.equal(login.status, 200, "the password sent signs it in");
    const cookie = cookieOf(login);
    assert.equal(await auth(database).api.getSession({ headers: new Headers({ cookie }) }), null, "no session for anything but the password change");
    assert.equal((await auth(database).api.getSession({ headers: new Headers({ cookie }), allowPasswordChange: true }))?.user.mustChangePassword, true);
    const kept = await authPost(database, "change-password", { newPassword: password }, cookie);
    assert.deepEqual([kept.status, await kept.json()], [400, { error: "Choose a password different from the current one." }], "the starting password is refused as the new one");
    assert.equal((await authPost(database, "change-password", { newPassword: "eight-ch" }, cookie)).status, 200, "a different password of 8 characters is accepted");
    assert.deepEqual(await database.prepare("SELECT status,must_change_password FROM account WHERE id=?").bind(id).first(), { status: "active", must_change_password: 0 });
    assert.equal((await signIn(database, email, password)).status, 401, "the starting password stops working");
    for (const shown of [await listUsers(new Request(`${ORIGIN}/api/users?q=new-`, { headers: { host: "portal.test", cookie: admin } })), await readUser(new Request(`${ORIGIN}/api/users/${id}`, { headers: { host: "portal.test", cookie: admin } }), params(id))]) {
      const body = await shown.text();
      assert.equal(shown.status, 200);
      assert.ok(body.includes(email) && !body.includes(password), "the Users table and the account page read the account without any password");
    }
  }
  assert.equal(new Set([...sent, SHARED_DEFAULT]).size, ROLES.length + 1, "each account got its own password");
}));

test("POST /api/users: no password or one that breaks the rule is a 400 with the one fixed answer; no account is made and the value is in no answer, log or row", async () => inPortal(async database => {
  const admin = await signedIn(database, "boss", "admin");
  const before = await rowsText(database);
  for (const role of ROLES) for (const [name, password, value] of REFUSED) {
    let answer!: Response, text = "";
    const log = await logged(async () => { answer = await inviteUser(request("/api/users", { cookie: admin, body: { email: "refused@example.test", name: "Refused", role, password } })); text = await answer.text(); });
    assert.deepEqual([answer.status, JSON.parse(text)], [400, { error: GENERATED_PASSWORD_REFUSED }], `${role}, ${name}`);
    if (value) assert.ok(!text.includes(value) && !log.includes(value), `${role}, ${name}: the value is not repeated`);
  }
  // A body that is not JSON would put its first characters in a parser's message: it gets a fixed answer too.
  const broken = `{"email":"refused@example.test","name":"Refused","role":"staff","password":"Abcdefgh2345678x`;
  const answer = await inviteUser(request("/api/users", { cookie: admin, raw: broken })), text = await answer.text();
  assert.equal(answer.status, 400);
  assert.ok(!text.includes("Abcdefgh") && !text.includes("refused@example.test"), text);
  assert.equal(await count(database, "SELECT count(*) n FROM account WHERE email='refused@example.test'"), 0, "no account");
  assert.equal(await count(database, "SELECT count(*) n FROM credential"), 1, "no credential but the admin's");
  assert.equal(await rowsText(database), before, "nothing was written");
}));

test("POST /api/users: only an active admin may invite, with a valid password or not", async () => inPortal(async database => {
  await signedIn(database, "boss", "admin");
  const callers = { "signed out": "", staff: await signedIn(database, "staff-a", "staff"), closer: await signedIn(database, "closer-a", "closer") };
  for (const [name, cookie] of Object.entries(callers)) for (const password of [generatePassword(), "abc"]) {
    assert.equal((await inviteUser(request("/api/users", { cookie, body: { email: "nobody@example.test", name: "Nobody", role: "staff", password } }))).status, 403, name);
  }
  assert.equal(await count(database, "SELECT count(*) n FROM account WHERE email='nobody@example.test'"), 0);
}));

test("POST /api/users/{id}/reset-password: the password sent is the only one that signs the user in; they are signed out and must change it", async () => inPortal(async database => {
  const admin = await signedIn(database, "boss", "admin");
  for (const role of ROLES) {
    const id = `target-${role}`, email = `${id}@example.test`, session = await signedIn(database, id, role), password = generatePassword();
    await database.prepare("INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,created_at) VALUES (?,?,'reset',9999999999,1)").bind(`link-${role}`, id).run();
    const before = await database.prepare("SELECT role,status,emailVerified FROM account WHERE id=?").bind(id).first();
    let answer!: Response, text = "";
    const log = await logged(async () => { answer = await resetPassword(request(`/api/users/${id}/reset-password`, { cookie: admin, body: { password } }), params(id)); text = await answer.text(); });
    assert.deepEqual([answer.status, JSON.parse(text)], [200, { success: true }], role);
    assert.ok(!text.includes(password) && !log.includes(password), "the password is in no answer and no log");

    const hash = await storedHash(database, id);
    assert.equal(await verifyPassword(password, hash), true, "the hash is of the password sent");
    for (const other of [PASSWORD, SHARED_DEFAULT]) assert.equal(await verifyPassword(other, hash), false, "the old password and the shared default no longer match");
    assert.deepEqual(await database.prepare("SELECT role,status,emailVerified FROM account WHERE id=?").bind(id).first(), before, "role and status do not change");
    assert.equal(await count(database, "SELECT count(*) n FROM account WHERE id=? AND must_change_password=1 AND password_reset_required=0", id), 1);
    assert.equal(await count(database, "SELECT count(*) n FROM session WHERE userId=?", id), 0, "every session is ended");
    assert.equal(await auth(database).api.getSession({ headers: new Headers({ cookie: session }), allowPasswordChange: true }), null);
    assert.equal(await count(database, "SELECT count(*) n FROM auth_tokens WHERE account_id=?", id), 0, "an open reset link stops working");
    assert.deepEqual(await database.prepare("SELECT actor_user_id,metadata_json FROM audit_events WHERE action='user.password_reset' AND affected_user_id=?").bind(id).first(), { actor_user_id: "boss", metadata_json: "{}" }, "the audit row names the account only");
    assert.ok(!(await rowsText(database)).includes(password), "no row holds the password");

    for (const other of [PASSWORD, SHARED_DEFAULT]) assert.equal((await signIn(database, email, other)).status, 401);
    const login = await signIn(database, email, password);
    assert.equal(login.status, 200, "the password sent signs them in");
    const cookie = cookieOf(login);
    assert.equal(await auth(database).api.getSession({ headers: new Headers({ cookie }) }), null, "only the password change is open");
    assert.equal((await authPost(database, "change-password", { newPassword: password }, cookie)).status, 400, "the reset password is refused as the new one");
    assert.equal((await authPost(database, "change-password", { newPassword: "After-reset-pass-2" }, cookie)).status, 200);
  }
}));

test("POST /api/users/{id}/reset-password: no password or one that breaks the rule is a 400 with the one fixed answer; the password and the sessions stay", async () => inPortal(async database => {
  const admin = await signedIn(database, "boss", "admin"), session = await signedIn(database, "staff-a", "staff");
  const hash = await storedHash(database, "staff-a"), before = await rowsText(database);
  for (const [name, password, value] of REFUSED) {
    let answer!: Response, text = "";
    const log = await logged(async () => { answer = await resetPassword(request("/api/users/staff-a/reset-password", { cookie: admin, body: password === undefined ? {} : { password } }), params("staff-a")); text = await answer.text(); });
    assert.deepEqual([answer.status, JSON.parse(text)], [400, { error: GENERATED_PASSWORD_REFUSED }], name);
    if (value) assert.ok(!text.includes(value) && !log.includes(value), `${name}: the value is not repeated`);
  }
  for (const raw of [undefined, `{"password":"Abcdefgh2345678x`]) {
    const answer = await resetPassword(request("/api/users/staff-a/reset-password", { cookie: admin, raw }), params("staff-a")), text = await answer.text();
    assert.deepEqual([answer.status, JSON.parse(text)], [400, { error: GENERATED_PASSWORD_REFUSED }], raw ?? "no body");
  }
  assert.equal(await storedHash(database, "staff-a"), hash, "the password is unchanged");
  assert.equal(await rowsText(database), before, "no flag, session or audit row changed");
  assert.equal((await auth(database).api.getSession({ headers: new Headers({ cookie: session }) }))?.user.id, "staff-a", "the user is still signed in");
}));

test("POST /api/users/{id}/reset-password: refused for a player, a parent and a partner, and for a caller who is not an active admin", async () => inPortal(async database => {
  const admin = await signedIn(database, "boss", "admin"), staff = await signedIn(database, "staff-a", "staff"), password = generatePassword();
  for (const role of ["player", "parent", "partner"]) {
    await signedIn(database, `own-${role}`, role);
    const hash = await storedHash(database, `own-${role}`);
    assert.equal((await resetPassword(request(`/api/users/own-${role}/reset-password`, { cookie: admin, body: { password } }), params(`own-${role}`))).status, 409, role);
    assert.equal(await storedHash(database, `own-${role}`), hash, `${role}: the password is unchanged`);
    assert.equal(await count(database, "SELECT count(*) n FROM account WHERE id=? AND must_change_password=0", `own-${role}`), 1);
  }
  const hash = await storedHash(database, "boss");
  for (const [name, cookie, status] of [["signed out", "", 401], ["staff", staff, 403]] as const) {
    assert.equal((await resetPassword(request("/api/users/boss/reset-password", { cookie, body: { password } }), params("boss"))).status, status, name);
  }
  assert.equal(await storedHash(database, "boss"), hash);
  assert.equal(await count(database, "SELECT count(*) n FROM audit_events WHERE action='user.password_reset'"), 0);
}));

test("an account invited before this change, still on the shared default, signs in and changes its password as before; the shared default is then refused as its current one", async () => inPortal(async database => {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES ('old-invite','Old Invite','old-invite@example.test','staff','invited',0,?,0,1)").bind(await hashPassword(SHARED_DEFAULT)).run();
  await carryOverPasswords(database);
  await database.prepare("INSERT INTO invitations(id,user_id,expires_at) VALUES ('old-invitation','old-invite',datetime('now','+7 days'))").run();
  const login = await signIn(database, "old-invite@example.test", SHARED_DEFAULT);
  assert.equal(login.status, 200, "the shared default still signs it in");
  const cookie = cookieOf(login);
  assert.equal((await auth(database).api.getSession({ headers: new Headers({ cookie }), allowPasswordChange: true }))?.user.mustChangePassword, true);
  assert.equal((await authPost(database, "change-password", { newPassword: SHARED_DEFAULT }, cookie)).status, 400, "it cannot keep the shared default: that is its current password");
  assert.equal((await authPost(database, "change-password", { newPassword: PASSWORD }, cookie)).status, 200);
  assert.deepEqual(await database.prepare("SELECT status,must_change_password FROM account WHERE id='old-invite'").first(), { status: "active", must_change_password: 0 });
  assert.equal((await signIn(database, "old-invite@example.test", SHARED_DEFAULT)).status, 401);
  assert.equal((await signIn(database, "old-invite@example.test", PASSWORD)).status, 200);
}));
