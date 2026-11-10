import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import { getPlatformProxy } from "wrangler";
import { cutover } from "../scripts/auth-cutover";
import { portalAnswers, snapshot } from "../scripts/staging-check";
import { localBucket } from "../scripts/lib/staging-target";
import type { Target } from "../scripts/lib/staging-target";
import { fillSearch, seed } from "../scripts/staging-seed";
import { wipe } from "../scripts/staging-wipe";
import pkg from "../package.json";
import { assertStagingEnv, assertStagingTarget, evaluateStaging } from "../src/lib/staging-data";
import { MailRefusedError, stagingEmailAllowed, STAGING_EMAIL_MESSAGE } from "../src/lib/mail-guard";
import { SEED_ACCOUNT_IDS, SEED_OBJECT_KEYS } from "../scripts/lib/staging-seed-data";
import { createAccountAuth } from "../src/server/account-auth";
import { resendMailer } from "../src/server/approval-notice";
import { setPassword } from "../src/server/credentials";
import { createContact, deleteContact, ghlConfig, updateContact, updateTags } from "../src/server/ghl";
import { hashPassword } from "../src/server/password";
import { handleOnboarding } from "../src/server/onboarding";
import { inviteApprovedPlayer } from "../src/server/player-invite";
import { patchUser } from "../src/server/user-admin";
import { applyMigrationFile, openPortalDb, TEST_SECRET } from "./portal-db";
import { validAnswers } from "./onboarding-fixtures";

/*
 * Plan 0081: staging holds made-up accounts and rows; GHL data enters only through the search seed. The wipe, seed, check and cutover scripts run here for real against wrangler's local D1 and R2, through the same
 * functions the scripts call. Nothing here reaches Cloudflare, GHL or a mail provider: the scripts' own wrangler runner is not used, and fetch is always a fake.
 */
const SEED_PASSWORD = "made-up-seed-password-0123456789-abcdef", LOCAL = "http://localhost:3000";
const silent = () => undefined;
const walk = (dir: string): string[] => readdirSync(dir).flatMap(name => { const full = join(dir, name); return statSync(full).isDirectory() ? walk(full) : /\.tsx?$/.test(name) ? [full] : []; });

async function world(run: (context: { database: D1Database; engine: D1Database; target: Target; bucket: ReturnType<typeof localBucket>; files: R2Bucket }) => Promise<void>) {
  const { proxy, database, files } = await openPortalDb();
  const engineProxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: resolve("../portal-search-engine/wrangler.jsonc"), persist: false });
  const engine = engineProxy.env.DB;
  try {
    for (const name of readdirSync(resolve("../portal-search-engine/migrations")).filter(file => file.endsWith(".sql")).sort()) {
      await engine.batch(readFileSync(resolve("../portal-search-engine/migrations", name), "utf8").replace(/--[^\n]*/g, "").split(";").map(statement => statement.trim()).filter(Boolean).map(statement => engine.prepare(statement)));
    }
    const of = (name: "portal" | "engine") => name === "portal" ? database : engine;
    const target: Target = {
      query: async (name, sql) => (await of(name).prepare(sql).all<Record<string, unknown>>()).results,
      execute: async (name, sql) => { await of(name).batch(sql.split(/;\s*\n/).map(statement => statement.trim().replace(/;$/, "")).filter(Boolean).map(statement => of(name).prepare(statement))); },
    };
    await run({ database, engine, target, bucket: localBucket(files), files });
  } finally { await proxy.dispose(); await engineProxy.dispose(); }
}
const goodHttp = () => Promise.resolve({ searchStatus: 200, searchDone: true, searchContacts: 5 });
const seedRun = async (engine: D1Database) => {
  await engine.prepare(`INSERT INTO search_index_runs(id,"trigger",started_at,status) VALUES ('run-1','seed',1,'done')`).run();
  await engine.prepare("INSERT INTO search_contact(id,first_name,run_id) VALUES ('contact-1','Name','run-1')").run();
};

test("staging-wipe: a dry run changes nothing; it refuses any target but staging; it empties every table but d1_migrations, keeps the schema, and empties the bucket", async () => world(async ({ database, engine, target, bucket, files }) => {
  assert.throws(() => assertStagingEnv("production"), /Refusing to run/);
  assert.throws(() => assertStagingTarget("staging", { database_name: "portal-db-production", database_id: "x", bucket: "portal-files-production" }, { database_name: "portal-db-production", database_id: "3a794ee2-e4a4-4160-a63c-6e572430151a", bucket: "portal-files-production" }), /not a -staging resource/);
  await seed(target, bucket, { yes: true, password: SEED_PASSWORD, log: silent });
  await database.prepare("CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY, name TEXT)").run();
  await database.prepare("INSERT INTO d1_migrations(name) VALUES ('0023_better_auth_credential.sql')").run();
  await seedRun(engine); await files.put("cv/real/extra.pdf", "x");
  const lines: string[] = [];
  const dry = await wipe(target, bucket, { yes: false, log: line => lines.push(line) });
  assert.equal(dry.wiped, false); assert.ok(dry.tables.account >= SEED_ACCOUNT_IDS.length);
  assert.equal((await database.prepare("SELECT count(*) n FROM account").first<{ n: number }>())!.n, SEED_ACCOUNT_IDS.length, "the dry run changed nothing");
  assert.equal((await bucket.keys()).length, SEED_OBJECT_KEYS.length + 1);
  assert.equal(lines.join("\n").includes("example.test"), false, "counts only");
  await wipe(target, bucket, { yes: true, log: silent });
  const names = (await database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all<{ name: string }>()).results.map(row => row.name);
  assert.ok(names.includes("account") && names.includes("credential"), "the schema stays");
  for (const name of names) assert.equal((await database.prepare(`SELECT count(*) n FROM "${name}"`).first<{ n: number }>())!.n, name === "d1_migrations" ? 1 : 0, name);
  assert.equal((await engine.prepare("SELECT count(*) n FROM search_contact").first<{ n: number }>())!.n, 0);
  assert.deepEqual(await bucket.keys(), []);
  assert.deepEqual(evaluateStaging(await snapshot(target, bucket), "expect-empty"), []);
  // Real staging runs --expect-empty before the deploy applies 0023, so `credential` is not there yet.
  await database.prepare("DROP TABLE credential").run();
  assert.deepEqual(evaluateStaging(await snapshot(target, bucket), "expect-empty"), [], "a missing credential table counts as empty");
}));

test("staging:refresh is gone, and no script exports production", () => {
  const scripts = pkg.scripts as Record<string, string>;
  assert.equal(scripts["staging:refresh"], undefined);
  assert.equal(existsSync(resolve("scripts/staging-refresh.ts")), false);
  for (const file of walk(resolve("scripts"))) assert.equal(/d1["',\s]+export/.test(readFileSync(file, "utf8")), false, file);
  for (const name of Object.values(scripts)) assert.equal(/d1 export/.test(name), false);
});

test("staging-seed: refuses a short password, a dry run writes nothing, repeats safely, gives every account a credential through setPassword, and works without the video tables", async () => world(async ({ database, target, bucket }) => {
  await assert.rejects(seed(target, bucket, { yes: true, password: "short", log: silent }), /at least 32/);
  await seed(target, bucket, { yes: false, password: SEED_PASSWORD, log: silent });
  assert.equal((await database.prepare("SELECT count(*) n FROM account").first<{ n: number }>())!.n, 0);
  const lines: string[] = [];
  await seed(target, bucket, { yes: true, password: SEED_PASSWORD, log: line => lines.push(line) });
  await seed(target, bucket, { yes: true, password: SEED_PASSWORD, log: line => lines.push(line) });
  assert.equal(lines.join("\n").includes(SEED_PASSWORD), false);
  assert.equal((await database.prepare("SELECT count(*) n FROM account WHERE lower(email) LIKE '%@example.test'").first<{ n: number }>())!.n, SEED_ACCOUNT_IDS.length);
  assert.equal((await database.prepare("SELECT count(*) n FROM credential").first<{ n: number }>())!.n, SEED_ACCOUNT_IDS.length);
  assert.equal((await database.prepare("SELECT count(*) n FROM account WHERE password_hash IS NOT NULL").first<{ n: number }>())!.n, 0);
  assert.deepEqual((await bucket.keys()).sort(), [...SEED_OBJECT_KEYS].sort());
  assert.equal((await database.prepare("PRAGMA foreign_key_check").all()).results.length, 0);
  const auth = createAccountAuth(database, { APP_URL: LOCAL });
  const login = (email: string, password: string) => auth.handler(new Request(`${LOCAL}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email, password }) }));
  assert.equal((await login("seed-admin@example.test", SEED_PASSWORD)).status, 200);
  assert.equal((await login("seed-disabled@example.test", SEED_PASSWORD)).status, 401);
  assert.equal((await database.prepare("SELECT count(*) n FROM sign_in_sessions").first<{ n: number }>())!.n, 2);
}));

test("staging-seed fills a video row per status in plan 0076's tables (migration 0020)", async () => world(async ({ database, target, bucket }) => {
  await seed(target, bucket, { yes: true, password: SEED_PASSWORD, log: silent });
  assert.equal((await database.prepare("SELECT count(DISTINCT status) n FROM player_videos").first<{ n: number }>())!.n, 9);
  assert.equal((await database.prepare("SELECT count(*) n FROM player_video_files WHERE url NOT LIKE 'https://example.test/%'").first<{ n: number }>())!.n, 0);
}));

test("staging-check passes on seed data, and fails on each thing that should not be there", async () => world(async ({ database, engine, target, bucket, files }) => {
  await seed(target, bucket, { yes: true, password: SEED_PASSWORD, log: silent });
  const check = async (mode: "full" | "before-fill" = "full", http = goodHttp) => evaluateStaging(await snapshot(target, bucket, mode === "full" ? http : undefined), mode);
  assert.deepEqual(await check("before-fill"), []);
  await seedRun(engine);
  assert.deepEqual(await check(), [], "a real contact in the search copy is expected");
  const fails = async (change: string | (() => Promise<unknown>), undo: string | (() => Promise<unknown>), pattern: RegExp, on: D1Database = database) => {
    await (typeof change === "string" ? on.prepare(change).run() : change());
    const problems = await check();
    assert.ok(problems.some(problem => pattern.test(problem)), `${String(pattern)}: ${problems.join("; ")}`);
    await (typeof undo === "string" ? on.prepare(undo).run() : undo());
    assert.deepEqual(await check(), []);
  };
  await fails("UPDATE account SET email='real.person@gmail.com' WHERE id='seed-staff'", "UPDATE account SET email='seed-staff@example.test' WHERE id='seed-staff'", /account: 1 addresses/);
  await fails("UPDATE onboarding_submissions SET player_email='real@gmail.com' WHERE id='seed-sub-pending'", "UPDATE onboarding_submissions SET player_email='seed-pending@example.test' WHERE id='seed-sub-pending'", /onboarding_submissions: 1 addresses/);
  await fails("UPDATE onboarding_submissions SET guardian_email='parent@gmail.com' WHERE id='seed-sub-pending'", "UPDATE onboarding_submissions SET guardian_email=NULL WHERE id='seed-sub-pending'", /onboarding_submissions: 1 addresses/);
  await fails("UPDATE guardian_contacts SET email='parent@gmail.com'", "UPDATE guardian_contacts SET email='seed-parent-15@example.test'", /guardian_contacts: 1 addresses/);
  await fails("UPDATE account SET password_hash='pbkdf2-sha256$copied' WHERE id='seed-staff'", "UPDATE account SET password_hash=NULL WHERE id='seed-staff'", /account\.password_hash: 1/);
  await fails("UPDATE credential SET id='backfill:seed-staff' WHERE userId='seed-staff'", "UPDATE credential SET id='seed-credential-seed-staff' WHERE userId='seed-staff'", /backfill rows/);
  await fails("INSERT INTO legacy_credentials(id,accountId,providerId,userId,password) VALUES ('old','seed-staff','credential','seed-staff','h')", "DELETE FROM legacy_credentials", /legacy_credentials: 1/);
  await fails(() => files.put("submissions/copied/receipt.pdf", "x"), () => files.delete("submissions/copied/receipt.pdf"), /bucket: 1 objects/);
  await fails("UPDATE onboarding_submissions SET ghl_contact_id='realContactId123' WHERE id='seed-sub-pending'", "UPDATE onboarding_submissions SET ghl_contact_id=NULL WHERE id='seed-sub-pending'", /onboarding_submissions: 1 contact IDs/);
  await fails("INSERT INTO player_contacts(contact_id,status,added_by,created_at,updated_at) VALUES ('realContactId123','active','apply-1','t','t')", "DELETE FROM player_contacts", /player_contacts: 1 contact IDs/);
  await fails("INSERT INTO search_contact(id,first_name,run_id) VALUES ('copied','Name','run-by-hand')", "DELETE FROM search_contact WHERE id='copied'", /1 contacts from no seed run/, engine);
  const noGhl = await check("full", () => Promise.resolve({ searchStatus: 503, searchDone: true, searchContacts: 5 }));
  assert.ok(noGhl.some(problem => /search\/status answered 503, so the search status route is not answering/.test(problem)), "plan 0083 PR B: the GHL probe is the search engine's status");
  // Allowed: a real contact ID in player_pause and audit_events, a skipped- ID on a submission.
  await database.prepare("INSERT INTO player_pause(id,contact_id,reason,actor_user_id) VALUES ('pause-1','realContactId123','QA','seed-admin')").run();
  await database.prepare("UPDATE onboarding_submissions SET ghl_contact_id='skipped-1234' WHERE id='seed-sub-pending'").run();
  assert.deepEqual(await check(), []);
  await engine.prepare("INSERT INTO search_contact(id,first_name,run_id) VALUES ('one','Name','run-1')").run();
  await engine.prepare("DELETE FROM search_contact WHERE id='contact-1'").run();
  assert.ok((await check("before-fill")).some(problem => /before the fill/.test(problem)), "--before-fill fails on one search contact");
  const text = JSON.stringify(await check("before-fill"));
  for (const value of ["example.test", "gmail", "Name", "realContactId"]) assert.equal(text.includes(value), false, "counts and names only");
}));

test("staging-check and --fill-search sign in as seed-admin, ask only the portal's own routes, and stop on any failure", async () => {
  const calls: string[] = [];
  const fake = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input), path = new URL(url).pathname; calls.push(`${init?.method ?? "GET"} ${path}`);
    if (path === "/api/auth/sign-in/email") return new Response("{}", { headers: { "set-cookie": "better-auth.session_token=x.y; Path=/" } });
    if (path === "/api/search/seed") return Response.json({ started: true }, { status: 202 });
    if (path === "/api/search/status") return Response.json({ run: { status: "done" }, contacts: 7 });
    return Response.json({ rows: [] });
  }) as typeof fetch;
  assert.deepEqual(await portalAnswers(LOCAL, SEED_PASSWORD, fake)(), { searchStatus: 200, searchDone: true, searchContacts: 7 });
  assert.deepEqual(calls, ["POST /api/auth/sign-in/email", "GET /api/search/status"], "plan 0083 PR B: no GET /api/players, which reads D1 and proves nothing about GHL");
  calls.length = 0;
  const lines: string[] = [];
  assert.equal(await fillSearch(LOCAL, SEED_PASSWORD, { fetchImpl: fake, pollMs: 1, log: line => lines.push(line) }), 7);
  assert.deepEqual(calls, ["POST /api/auth/sign-in/email", "POST /api/search/seed", "GET /api/search/status"]);
  assert.deepEqual(lines, ["Search copy done: 7 contacts."]);
  const refused = (async () => new Response("no", { status: 401 })) as unknown as typeof fetch;
  await assert.rejects(fillSearch(LOCAL, SEED_PASSWORD, { fetchImpl: refused, pollMs: 1 }), /do not copy by hand/);
});

test("auth-cutover: a dry run changes nothing and prints counts only; run twice the result is the same; a password changed between the runs survives; sessions go", async () => {
  const { proxy, database } = await openPortalDb("0022_player_cvs.sql");
  try {
    const old = await hashPassword("old-password-1234"), gap = await hashPassword("changed-in-the-gap-1");
    const row = (id: string, value: string | null, reset = 0) => database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required) VALUES (?,?,?,'staff','active',1,?,?)").bind(id, id, `${id}@example.test`, value, reset).run();
    await row("same", old); await row("gap", old); await row("later", old); await row("kept", old); await row("cleared", old);
    await applyMigrationFile(database, "0023_better_auth_credential.sql");
    // Between the migration and the deploy, the old code still writes the old column.
    await database.prepare("UPDATE account SET password_hash=? WHERE id='gap'").bind(gap).run();
    await row("created-in-gap", old);
    await database.prepare("UPDATE account SET password_hash=NULL,password_reset_required=1 WHERE id='cleared'").run();
    await database.prepare("INSERT INTO session(id,expiresAt,token,userId) VALUES ('s','2099-01-01T00:00:00.000Z','t','same')").run();
    const query = async (sql: string) => (await database.prepare(sql).all<Record<string, unknown>>()).results;
    const execute = async (sql: string) => { await database.batch(sql.split(/;\n/).map(item => item.replace(/;$/, "")).filter(Boolean).map(item => database.prepare(item))); };
    const lines: string[] = [], log = (line: string) => lines.push(line);
    const dry = await cutover(query, execute, { yes: false, log });
    assert.deepEqual([dry.missing, dry.stale, dry.cleared, dry.sessions], [1, 1, 1, 1]);
    assert.equal((await database.prepare("SELECT count(*) n FROM session").first<{ n: number }>())!.n, 1, "a dry run changes nothing");
    assert.equal(lines.join("\n").includes("example.test") || lines.join("\n").includes("pbkdf2"), false);
    await cutover(query, execute, { yes: true, log });
    const password = async (id: string) => (await database.prepare("SELECT password FROM credential WHERE userId=?").bind(id).first<{ password: string }>())?.password;
    assert.equal(await password("gap"), gap); assert.equal(await password("created-in-gap"), old); assert.equal(await password("cleared"), undefined, "a password cleared in the gap does not come back");
    assert.equal((await database.prepare("SELECT count(*) n FROM session").first<{ n: number }>())!.n, 0);
    // After cutover, the new code changes one; a second run keeps it.
    await setPassword(database, "kept", "changed-after-cutover-1");
    const after = await password("kept");
    const snapshotOf = async () => JSON.stringify((await database.prepare("SELECT id,password FROM credential ORDER BY id").all()).results);
    const before = await snapshotOf();
    await cutover(query, execute, { yes: true, log });
    assert.equal(await password("kept"), after, "survives the second run");
    assert.equal(await snapshotOf(), before, "the same result");
    assert.notEqual(after, old);
  } finally { await proxy.dispose(); }
});

test("stagingEmailAllowed: only staging limits, only @example.test there", () => {
  assert.equal(stagingEmailAllowed("staging", "Seed-Admin@Example.test"), true);
  for (const email of ["real@gmail.com", "x@example.test.evil.com", "x@notexample.test", "delivered@resend.dev", "a b@example.test", "@example.test", ""]) assert.equal(stagingEmailAllowed("staging", email), false, email);
  assert.equal(stagingEmailAllowed("production", "real@gmail.com"), true);
  assert.equal(stagingEmailAllowed("local", "real@gmail.com"), true);
});

test("staging: a real address gets no account from createUser or the user PATCH, and sign-in answers as for a wrong password with the library never called", async () => {
  const { proxy, database } = await openPortalDb();
  const realFetch = globalThis.fetch, outbound: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => { outbound.push(String(input)); return Response.json({}); }) as typeof fetch;
  try {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('boss','Boss','boss@example.test','admin','active',1,0)").run();
    await setPassword(database, "boss", SEED_PASSWORD);
    const auth = createAccountAuth(database, { APP_URL: LOCAL, environment: "staging", BETTER_AUTH_SECRET: TEST_SECRET, BETTER_AUTH_API_KEY: "made-up-dash-key" });
    const signIn = (email: string, password: string) => auth.handler(new Request(`${LOCAL}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email, password }) }));
    const wrong = await signIn("boss@example.test", "wrong-password-1");
    await new Promise(done => setTimeout(done, 50)); outbound.length = 0;
    const real = await signIn("real.person@gmail.com", "anything-at-all-1");
    assert.deepEqual([real.status, await real.json()], [wrong.status, await wrong.json()]);
    await new Promise(done => setTimeout(done, 50));
    assert.deepEqual(outbound.filter(url => /better-auth\.com/.test(url)), [], "a typed real address reaches no Better Auth host");
    assert.equal((await database.prepare("SELECT count(*) n FROM sign_in_sessions WHERE account_id IS NULL AND status='failure'").first<{ n: number }>())!.n, 1);
    const login = await signIn("boss@example.test", SEED_PASSWORD), cookie = login.headers.getSetCookie().find(line => line.includes("session_token="))!.split(";")[0];
    await assert.rejects(auth.api.createUser({ headers: new Headers({ cookie }), body: { email: "real@gmail.com", name: "Real", role: "staff" } }), new RegExp(STAGING_EMAIL_MESSAGE));
    assert.equal(await database.prepare("SELECT 1 FROM account WHERE email='real@gmail.com'").first(), null);
    assert.equal((await auth.api.createUser({ headers: new Headers({ cookie }), body: { email: "made-up@example.test", name: "Made Up", role: "staff" } })).user.id.length > 0, true);
    const patched = await patchUser({ database, auth, environment: "staging" }, new Request(`${LOCAL}/api/users/x`, { method: "PATCH", headers: { origin: LOCAL, cookie, "content-type": "application/json" }, body: JSON.stringify({ email: "real@gmail.com" }) }), "boss");
    assert.equal(patched.status, 400);
    assert.equal((await database.prepare("SELECT email FROM account WHERE id='boss'").first<{ email: string }>())!.email, "boss@example.test");
    // Production and a local run are as before: a real address is accepted at sign-in's door.
    const local = createAccountAuth(database, { APP_URL: LOCAL });
    assert.equal((await local.api.createUser({ headers: new Headers({ cookie: (await local.handler(new Request(`${LOCAL}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: "boss@example.test", password: SEED_PASSWORD }) }))).headers.getSetCookie().find(line => line.includes("session_token="))!.split(";")[0] }), body: { email: "real@gmail.com", name: "Real", role: "staff" } })).user.id.length > 0, true);
  } finally { globalThis.fetch = realFetch; await proxy.dispose(); }
});

test("staging: a submission with a real player or guardian address leaves no row; a made-up one goes through; a local run is as before", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('closer','C','c@example.test','closer','active',1,0)").run();
    const actor = { id: "closer", email: "c@example.test", role: "closer", status: "active", mustChangePassword: false };
    const post = async (answers: unknown) => {
      const form = new FormData(); form.append("answers", JSON.stringify(answers));
      const probe = new Response(form), body = await probe.arrayBuffer();
      return new Request(`${LOCAL}/api/onboarding`, { method: "POST", headers: { origin: LOCAL, "content-type": probe.headers.get("content-type")!, "content-length": String(body.byteLength) }, body });
    };
    const count = async () => (await database.prepare("SELECT count(*) n FROM onboarding_submissions").first<{ n: number }>())!.n;
    const deps = (environment: "staging" | "local") => ({ database, environment, session: async () => actor });
    const base = { program: "Single Window", amountPaid: "100", totalPrice: "100", currency: "USD", paymentDate: "2026-11-01" };
    const real = await handleOnboarding(await post(validAnswers({ ...base, playerEmail: "real@gmail.com" })), deps("staging"));
    assert.equal(real.status, 400); assert.equal(await count(), 0);
    const parent = await handleOnboarding(await post(validAnswers({ ...base, playerEmail: "made-up@example.test", respondentRole: "guardian", parentName: "Pat", guardianEmail: "parent@gmail.com" })), deps("staging"));
    assert.equal(parent.status, 400); assert.equal(await count(), 0);
    const good = await handleOnboarding(await post(validAnswers({ ...base, playerEmail: "made-up@example.test" })), deps("staging"));
    assert.equal(await count(), good.status < 300 ? 1 : 0);
    const localRun = await handleOnboarding(await post(validAnswers({ ...base, playerEmail: "real2@gmail.com" })), deps("local"));
    assert.notEqual((await localRun.clone().json() as { error?: string }).error, STAGING_EMAIL_MESSAGE);
  } finally { await proxy.dispose(); }
});

test("approving on staging with a real address: no account, no invitation, no mail, nothing to the mailer", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    let mails = 0;
    await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,answers_json,files_json,status,version) VALUES ('s','2026-01-01','2026-01-01','2026-01-01','real@gmail.com',?,'[]','pending_review',1)").bind(JSON.stringify(validAnswers({ playerEmail: "real@gmail.com" }))).run();
    const quiet = console.error; console.error = silent;
    try { await inviteApprovedPlayer({ database, environment: "staging", testRecipients: ["real@gmail.com"], baseUrl: LOCAL, mailer: async () => { mails++; } }, { id: "s", email: "real@gmail.com", answers: validAnswers({ playerEmail: "real@gmail.com" }) }); } finally { console.error = quiet; }
    assert.equal(mails, 0);
    assert.equal((await database.prepare("SELECT count(*) n FROM account").first<{ n: number }>())!.n, 0);
    assert.equal((await database.prepare("SELECT count(*) n FROM invitations").first<{ n: number }>())!.n, 0);
  } finally { await proxy.dispose(); }
});

test("GHL on staging: read-only whatever the setting says, and the four writes send nothing; local and production: the setting decides", async () => {
  const context = Symbol.for("__cloudflare-context__"), global = globalThis as unknown as Record<symbol, unknown>, previous = global[context];
  const base = { GHL_PRIVATE_TOKEN: "made-up", GHL_LOCATION_ID: "made-up" }, use = (env: Record<string, string>) => { global[context] = { env: { ...base, ...env }, cf: {}, ctx: { waitUntil: silent } }; };
  const saved = process.env.GHL_READ_ONLY; delete process.env.GHL_READ_ONLY;
  try {
    for (const setting of [{}, { GHL_READ_ONLY: "false" }, { GHL_READ_ONLY: "true" }, { GHL_READ_ONLY: "0" }]) {
      use({ APP_ENV: "staging", ...setting });
      const config = await ghlConfig();
      assert.equal(config.readOnly, true, JSON.stringify(setting));
      const sent: string[] = [], fetchImpl = (async (input: string) => { sent.push(String(input)); return Response.json({}); }) as unknown as typeof fetch, faked = { ...config, fetchImpl };
      const logged = console.log; console.log = silent;
      try {
        await createContact(faked, { email: "x@example.test" } as never); await updateContact(faked, "c1", {} as never); await updateTags(faked, "c1", "add", ["x"]); await deleteContact(faked, "c1");
      } finally { console.log = logged; }
      assert.deepEqual(sent, [], "nothing goes to GHL");
    }
    for (const env of ["production", "local"]) {
      use({ APP_ENV: env }); assert.equal((await ghlConfig()).readOnly, false, `${env}, absent`);
      use({ APP_ENV: env, GHL_READ_ONLY: "true" }); assert.equal((await ghlConfig()).readOnly, true, `${env}, on`);
      use({ APP_ENV: env, GHL_READ_ONLY: "false" }); assert.equal((await ghlConfig()).readOnly, false, `${env}, off`);
    }
  } finally { global[context] = previous; if (saved !== undefined) process.env.GHL_READ_ONLY = saved; }
  assert.equal(readFileSync(resolve(".env.staging"), "utf8").includes("GHL_READ_ONLY="), true, "the setting stays in the file");
});

test("nothing on staging emails a real contact: the one mailer refuses it and calls no one; delivered@resend.dev and its labels pass", async () => {
  const calls: string[] = [], fetchImpl = (async (input: string) => { calls.push(String(input)); return Response.json({ id: "x" }); }) as unknown as typeof fetch;
  const mailer = resendMailer({ apiKey: "made-up", from: "portal@example.test", environment: "staging", testRecipients: ["delivered@resend.dev"], fetchImpl });
  await assert.rejects(mailer({ to: "real@gmail.com", subject: "s", html: "h", text: "t" }), MailRefusedError);
  assert.deepEqual(calls, []);
  await mailer({ to: "delivered@resend.dev", subject: "s", html: "h", text: "t" });
  await mailer({ to: "delivered+seed@resend.dev", subject: "s", html: "h", text: "t" });
  assert.equal(calls.length, 2);
});

test("one path out: GHL's host only in ghl.ts, Resend's only in approval-notice.ts, only approvalMailer builds the mailer, and no Better Auth mail callback is set", () => {
  const relative = (file: string) => file.slice(resolve(".").length + 1);
  const hits = (pattern: RegExp) => walk(resolve("src")).filter(file => pattern.test(readFileSync(file, "utf8"))).map(relative);
  assert.deepEqual(hits(/services\.leadconnectorhq\.com/), ["src/server/ghl.ts"]);
  assert.deepEqual(hits(/api\.resend\.com/), ["src/server/approval-notice.ts"]);
  assert.deepEqual(hits(/resendMailer\(/).sort(), ["src/server/approval-notice-runtime.ts", "src/server/approval-notice.ts"]);
  const library = readFileSync(resolve("src/server/better-auth.ts"), "utf8");
  for (const callback of ["sendResetPassword", "sendVerificationEmail", "sendOnSignUp"]) assert.equal(library.includes(callback), false, callback);
});
