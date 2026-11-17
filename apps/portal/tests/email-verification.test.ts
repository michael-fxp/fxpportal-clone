import assert from "node:assert/strict";
import test from "node:test";
import { CODE_MINUTES, MAX_ATTEMPTS, MESSAGES, SENDS_PER_EMAIL, codeKey, generateCode, handleSendCode, handleVerifyCode, hashCode, maskEmail, sameHash } from "../src/server/email-verification";
import type { CodeDeps } from "../src/server/email-verification";
import { handleOnboarding } from "../src/server/onboarding";
import type { OnboardingActor } from "../src/server/onboarding";
import type { Mail } from "../src/lib/approval-notice";
import { EMAIL_CODE_SUBJECT, emailCodeMail } from "../src/lib/email-code-mail";
import { openPortalDb } from "./portal-db";
import { seedVerification, validAnswers } from "./onboarding-fixtures";

/* Plan 0106: player email verification at sign-up. */
const ORIGIN = "https://portal.test", T0 = Date.parse("2026-11-17T10:00:00Z");
const ANN: OnboardingActor = { id: "ann", email: "ann@example.test", role: "closer", status: "active", mustChangePassword: false };
const BOB: OnboardingActor = { ...ANN, id: "bob", email: "bob@example.test" };
const headers = { origin: ORIGIN, host: "portal.test", "content-type": "application/json" };
const sendReq = (email: string, extra: Record<string, string> = {}) => new Request(`${ORIGIN}/api/onboarding/email-code`, { method: "POST", headers: { ...headers, ...extra }, body: JSON.stringify({ email }) });
const verifyReq = (id: string, code: string) => new Request(`${ORIGIN}/api/onboarding/email-code/verify`, { method: "POST", headers, body: JSON.stringify({ id, code }) });
const quiet = async <T>(run: () => Promise<T>) => { const logs: string[] = [], original = console.error; console.error = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); }; try { return { result: await run(), logs }; } finally { console.error = original; } };

function codeDeps(database: D1Database, extra: Partial<CodeDeps> = {}): CodeDeps & { sent: Mail[]; clock: { now: number } } {
  const sent: Mail[] = [], clock = { now: T0 };
  return { database, environment: "local", session: async () => ANN, secret: "test-secret", testRecipients: ["delivered@resend.dev"], baseUrl: ORIGIN, now: () => clock.now, code: () => "123456", sent, clock, ...extra };
}
async function save(database: D1Database, actor: OnboardingActor, email: string, token?: string, from?: string, id = crypto.randomUUID(), now = T0) {
  const form = new FormData();
  form.set("answers", JSON.stringify(validAnswers({ playerEmail: email })));
  if (token !== undefined) form.set("emailVerification", token);
  if (from) form.set("from", from);
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  const request = new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { origin: ORIGIN, host: "portal.test", "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength) } });
  return handleOnboarding(request, { database, session: async () => actor, newId: () => id, now: () => now });
}

test("codes: six digits, no modulo bias (values past the last full million are drawn again), HMAC per id, constant-time compare, masked email", async () => {
  for (let index = 0; index < 200; index++) assert.match(generateCode(), /^\d{6}$/);
  const draws = [0xffff_ffff, 4_294_000_000, 42];
  assert.equal(generateCode(array => { array[0] = draws.shift()!; return array; }), "000042", "the two values above the limit are drawn again");
  const key = await codeKey("secret");
  const a = await hashCode(key, "id-1", "123456");
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(a, await hashCode(key, "id-2", "123456"), "the id is in the hash");
  assert.notEqual(a, await hashCode(await codeKey("other"), "id-1", "123456"), "the key is derived from the secret");
  assert.equal(sameHash(a, a), true); assert.equal(sameHash(a, a.replace(/.$/, c => (c === "0" ? "1" : "0"))), false); assert.equal(sameHash(a, "ab"), false);
  assert.equal(maskEmail("player@example.com"), "p***@example.com");
  const mail = emailCodeMail({ to: "p@example.com", code: "654321", baseUrl: ORIGIN });
  assert.equal(mail.subject, EMAIL_CODE_SUBJECT);
  assert.match(mail.text, /Your FutXPerform code is 654321\. It expires in 10 minutes\./);
  assert.match(mail.text, /Give it only to your FutXPerform contact/);
});

test("send: local run answers the code, stores only its hash, never logs code or email; gate is 403 cross-site, 401 signed out, 403 for a player", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const deps = codeDeps(database);
    const { result: response, logs } = await quiet(() => handleSendCode(sendReq("Player@Example.com"), deps));
    assert.equal(response.status, 200);
    const body = await response.json() as { id: string; code: string; email: string; resendAfter: number; expiresAt: string };
    assert.equal(body.code, "123456"); assert.equal(body.email, "p***@example.com"); assert.equal(body.resendAfter, 60);
    assert.equal(body.expiresAt, new Date(T0 + CODE_MINUTES * 60_000).toISOString());
    const row = await database.prepare("SELECT * FROM email_verifications WHERE id = ?").bind(body.id).first<Record<string, string>>();
    assert.equal(row?.email, "player@example.com"); assert.equal(row?.actor_user_id, "ann");
    assert.notEqual(row?.code_hash, "123456"); assert.equal(row?.code_hash, await hashCode(await codeKey("test-secret"), body.id, "123456"));
    assert.ok(logs.every(line => !line.includes("123456") && !line.toLowerCase().includes("player@example.com")), "no code or email in the log");

    assert.equal((await handleSendCode(sendReq("a@example.com", { origin: "https://evil.test" }), deps)).status, 403);
    assert.equal((await handleSendCode(sendReq("a@example.com"), { ...deps, session: async () => null })).status, 401);
    assert.equal((await handleSendCode(sendReq("a@example.com"), { ...deps, session: async () => ({ ...ANN, role: "player" }) })).status, 403);
    assert.equal((await handleSendCode(sendReq("not-an-email"), deps)).status, 400);
  } finally { await proxy.dispose(); }
});

test("send on staging: the guard refuses other addresses with 422 and no row; an allowed address is emailed, with no code in the answer; a failed send leaves no row", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const deps = codeDeps(database, { environment: "staging" });
    const mailer = async (mail: Mail) => { deps.sent.push(mail); };
    const refused = await handleSendCode(sendReq("real@gmail.com"), { ...deps, mailer });
    assert.equal(refused.status, 422);
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM email_verifications").first<{ n: number }>())!.n, 0);
    const ok = await handleSendCode(sendReq("chpecson+qa@gmail.com"), { ...deps, mailer });
    assert.equal(ok.status, 200);
    assert.equal("code" in (await ok.json() as object), false, "the code goes only by email off a local run");
    assert.equal(deps.sent.length, 1); assert.match(deps.sent[0].text, /123456/);
    assert.equal((await handleSendCode(sendReq("delivered@resend.dev"), deps)).status, 503, "no mailer");
    const failed = await quiet(() => handleSendCode(sendReq("delivered+x@resend.dev"), { ...deps, mailer: async () => { throw new Error("down"); } }));
    assert.equal(failed.result.status, 502);
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM email_verifications WHERE email = 'delivered+x@resend.dev'").first<{ n: number }>())!.n, 0);
  } finally { await proxy.dispose(); }
});

test("send limits: 60-second cooldown per email, 5 sends per email an hour, and a new send ends the older open code", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const deps = codeDeps(database);
    const first = await (await handleSendCode(sendReq("p@example.com"), deps)).json() as { id: string };
    const early = await handleSendCode(sendReq("p@example.com"), deps);
    assert.equal(early.status, 429); assert.equal(early.headers.get("retry-after"), "60");
    for (let send = 2; send <= SENDS_PER_EMAIL; send++) { deps.clock.now += 61_000; assert.equal((await handleSendCode(sendReq("p@example.com"), deps)).status, 200, `send ${send}`); }
    const old = await handleVerifyCode(verifyReq(first.id, "123456"), deps);
    assert.equal(old.status, 422, "the first code was ended by the newer one");
    deps.clock.now += 61_000;
    const sixth = await handleSendCode(sendReq("p@example.com"), deps);
    assert.equal(sixth.status, 429); assert.equal((await sixth.json() as { error: string }).error, MESSAGES.rateLimited);
  } finally { await proxy.dispose(); }
});

test("verify: wrong code counts down, 5 wrong kill it, expired is refused, another actor cannot use it, the right code gives a token once", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const deps = codeDeps(database);
    const { id } = await (await handleSendCode(sendReq("p@example.com"), deps)).json() as { id: string };
    const wrong = await handleVerifyCode(verifyReq(id, "000000"), deps);
    assert.equal(wrong.status, 422); assert.equal((await wrong.json() as { error: string }).error, MESSAGES.wrong(4));
    assert.equal((await handleVerifyCode(verifyReq(id, "123456"), { ...deps, session: async () => BOB })).status, 422, "another actor");
    const right = await handleVerifyCode(verifyReq(id, "123456"), deps);
    assert.equal(right.status, 200);
    const { token } = await right.json() as { token: string };
    assert.ok(token.length >= 40);
    assert.equal((await handleVerifyCode(verifyReq(id, "123456"), deps)).status, 422, "a code is used once");

    deps.clock.now += 61_000;
    const second = await (await handleSendCode(sendReq("q@example.com"), deps)).json() as { id: string };
    for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt++) await handleVerifyCode(verifyReq(second.id, "000000"), deps);
    const last = await handleVerifyCode(verifyReq(second.id, "000000"), deps);
    assert.equal((await last.json() as { error: string }).error, MESSAGES.tooMany);
    assert.equal((await (await handleVerifyCode(verifyReq(second.id, "123456"), deps)).json() as { error: string }).error, MESSAGES.tooMany, "dead after 5 wrong codes");

    const third = await (await handleSendCode(sendReq("r@example.com"), deps)).json() as { id: string };
    deps.clock.now += CODE_MINUTES * 60_000 + 1;
    assert.equal((await (await handleVerifyCode(verifyReq(third.id, "123456"), deps)).json() as { error: string }).error, MESSAGES.expired);
    assert.equal((await handleVerifyCode(verifyReq(third.id, "12ab"), deps)).status, 400);
  } finally { await proxy.dispose(); }
});

test("save: refused with 422 without a token, a token for another email or actor, or an hour-old token; a good token saves once and marks the row verified", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const count = async () => (await database.prepare("SELECT COUNT(*) n FROM onboarding_submissions").first<{ n: number }>())!.n;
    assert.equal((await save(database, ANN, "p@example.com")).status, 422);
    assert.equal((await save(database, ANN, "p@example.com", "nonsense")).status, 422);
    const other = await seedVerification(database, ANN.id, "other@example.com", new Date(T0).toISOString());
    assert.equal((await save(database, ANN, "p@example.com", other)).status, 422, "another email");
    const bobs = await seedVerification(database, BOB.id, "p@example.com", new Date(T0).toISOString());
    assert.equal((await save(database, ANN, "p@example.com", bobs)).status, 422, "another actor");
    const stale = await seedVerification(database, ANN.id, "p@example.com", new Date(T0 - 61 * 60_000).toISOString());
    assert.equal((await save(database, ANN, "p@example.com", stale)).status, 422, "more than an hour after verify");
    assert.equal(await count(), 0, "nothing saved");

    const token = await seedVerification(database, ANN.id, "p@example.com", new Date(T0).toISOString());
    const ok = await save(database, ANN, "P@Example.com", token, undefined, "sub-1");
    assert.equal(ok.status, 200);
    const row = await database.prepare("SELECT player_email_verified_at FROM onboarding_submissions WHERE id = 'sub-1'").first<{ player_email_verified_at: string }>();
    assert.equal(row?.player_email_verified_at, new Date(T0).toISOString());
    const used = await database.prepare("SELECT used_at, used_by_submission_id FROM email_verifications WHERE used_at IS NOT NULL").first<{ used_by_submission_id: string }>();
    assert.equal(used?.used_by_submission_id, "sub-1");
    // Rejected so the same email could be saved again: the spent token still cannot be reused.
    await database.prepare("UPDATE onboarding_submissions SET status = 'rejected' WHERE id = 'sub-1'").run();
    assert.equal((await save(database, ANN, "p@example.com", token)).status, 422, "a token saves one registration");
    assert.equal(await count(), 1);
  } finally { await proxy.dispose(); }
});

test("a correction needs its own verification, with the same or a changed email", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const first = await seedVerification(database, ANN.id, "p@example.com", new Date(T0).toISOString());
    assert.equal((await save(database, ANN, "p@example.com", first, undefined, "orig")).status, 200);
    await database.prepare("UPDATE onboarding_submissions SET status = 'changes_requested' WHERE id = 'orig'").run();
    assert.equal((await save(database, ANN, "new@example.com", undefined, "orig")).status, 422, "changed email, no token");
    assert.equal((await save(database, ANN, "new@example.com", first, "orig")).status, 422, "changed email, old token");
    assert.equal((await save(database, ANN, "p@example.com", undefined, "orig")).status, 422, "same email still needs a token");
    const fresh = await seedVerification(database, ANN.id, "new@example.com", new Date(T0).toISOString());
    assert.equal((await save(database, ANN, "new@example.com", fresh, "orig", "fixed")).status, 200);
  } finally { await proxy.dispose(); }
});

test("migration 0033 adds email_verifications and player_email_verified_at; old rows stay unverified", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const columns = (await database.prepare("PRAGMA table_info(email_verifications)").all<{ name: string }>()).results.map(column => column.name);
    assert.deepEqual(columns, ["id", "email", "purpose", "actor_user_id", "code_hash", "attempts", "created_at", "expires_at", "verified_at", "token_hash", "used_at", "used_by_submission_id"]);
    const submission = (await database.prepare("PRAGMA table_info(onboarding_submissions)").all<{ name: string; dflt_value: unknown }>()).results.find(column => column.name === "player_email_verified_at");
    assert.ok(submission); assert.equal(submission.dflt_value, null, "no backfill (Q4 A)");
  } finally { await proxy.dispose(); }
});
