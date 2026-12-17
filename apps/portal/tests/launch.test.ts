import assert from "node:assert/strict";
import test from "node:test";
import { createAccountAuth } from "../src/server/account-auth";
import { launchAccount, launchCounts, launchDigest, launchForgot, launchMode, launchPilotList, launchPilotPicked, sendCodeRoute, setLaunchMode, setLaunchPilot, setPasswordRoute, verifyCodeRoute } from "../src/server/launch";
import type { LaunchDeps } from "../src/server/launch";
import { mintInvitation } from "../src/server/player-invite";
import { verifyPassword } from "../src/server/password";
import { storedPassword } from "../src/server/credentials";
import { describeRow } from "../src/lib/activity-log";
import { activityPage } from "../src/server/activity-log";
import { EXPIRED_ANSWER, HANDOFF_ANSWER, LOCKED_ANSWER, OPENS_SOON_ANSWER, SENT_ANSWER, TOO_MANY_CODES_ANSWER, codeOf, handoffCookie, handoffFrom, newCode, sameDigest, wrongAnswer } from "../src/lib/launch";
import { ACTIVE_SUBJECT, CODE_SUBJECT, USE_LAUNCH_SUBJECT, launchActiveMail, launchCodeMail, useLaunchMail } from "../src/lib/launch-mail";
import { openPortalDb } from "./portal-db";

/*
 * Issue #478: /launch. The pure rules, then the three APIs against a local D1 (every migration) with a capturing mailer and a controllable clock. Every address is made up
 * (@example.test); nothing leaves the process.
 */
const APP = "http://localhost:3000", SECRET = "test-launch-secret";
type Sent = { to: string; subject: string; html: string; text: string };

/** A world: the database, the mails sent, the clock (ms), the deps and the account-auth for sign-in checks. Players: eligible in every status, one active, staff, closer-flow, parent. */
async function world() {
  const { proxy, database } = await openPortalDb();
  const mails: Sent[] = [];
  const clock = { now: Date.UTC(2026, 11, 10, 9, 0, 0) };
  const auth = createAccountAuth(database, { APP_URL: APP });
  const deps: LaunchDeps = { database, secret: SECRET, mailer: async mail => { mails.push(mail); }, environment: "local", baseUrl: APP, now: () => clock.now, startSession: id => auth.api.startSession(id) };
  const run = (sql: string, ...values: unknown[]) => database.prepare(sql).bind(...values).run();
  await run("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('admin-1','Admin','admin-1@example.test','admin','active',1,0,0)");
  const player = async (id: string, status: string, accountStatus = "invited") => {
    await run("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at) VALUES (?,?,?,?,?,'admin-1',?,?)", `c-${id}`, id, "Test", `${id}@example.test`, status, "2026-12-01", "2026-12-01");
    await run("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES (?,?,?,'player',?,0,1,0)", id, id, `${id}@example.test`, accountStatus);
    await run("INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES (?,?,'admin-1')", id, `c-${id}`);
  };
  for (const [id, status] of [["ana", "active"], ["bo", "onboarding"], ["cy", "completed"], ["di", "paused"], ["ed", "active"], ["fi", "active"], ["gu", "active"]]) await player(id, status);
  // An imported player who already set a password.
  await player("set", "active", "active");
  await run("UPDATE account SET emailVerified=1,password_reset_required=0 WHERE id='set'");
  await run("INSERT INTO credential(id,accountId,providerId,userId,password) VALUES ('cred-set','set','credential','set','pbkdf2-sha256$100000$00$00')");
  // A closer-flow (new flow) player, a staff account and a parent.
  await player("nf", "onboarding");
  await run(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,submitted_by_user_id,submitted_by_email,player_account_id,flow_version)
    VALUES ('sub-nf','2026-12-01','2026-12-01','2026-12-01','nf@example.test','c-nf','{}','{}','awaiting_payment','admin-1','admin-1@example.test','nf',2)`);
  await run("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('st','Staff','st@example.test','staff','invited',0,1,0)");
  await run("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('pa','Parent','pa@example.test','parent','invited',0,1,0)");
  await setLaunchMode(database, "everyone", "admin-1");
  return { proxy, database, mails, clock, deps, auth, run };
}

const request = (path: string, body: unknown, options: { origin?: string; cookie?: string; ip?: string } = {}) => new Request(`${APP}/api/launch/${path}`, {
  method: "POST", headers: { "content-type": "application/json", host: "localhost:3000", origin: options.origin ?? APP, "cf-connecting-ip": options.ip ?? "203.0.113.7", ...(options.cookie ? { cookie: options.cookie } : {}) }, body: JSON.stringify(body),
});
const send = (deps: LaunchDeps, email: string, ip?: string) => sendCodeRoute(request("send-code", { email }, { ip }), deps);
const verify = (deps: LaunchDeps, email: string, code: string, ip?: string) => verifyCodeRoute(request("verify-code", { email, code }, { ip }), deps);
const setPassword = (deps: LaunchDeps, cookie: string | undefined, password = "a-new-Password-1", confirm = password) => setPasswordRoute(request("set-password", { newPassword: password, confirmPassword: confirm }, { cookie }), deps);
const codeIn = (mail: Sent) => /^(\d{6})$/m.exec(mail.text)?.[1] ?? assert.fail("no code in the mail");
const handoff = (response: Response) => response.headers.getSetCookie().find(line => line.startsWith("fxp_launch_handoff="))?.split(";")[0];
const audits = async (database: D1Database, account: string) => (await database.prepare("SELECT action, metadata_json FROM audit_events WHERE affected_user_id = ? AND action LIKE 'launch%' ORDER BY rowid").bind(account).all<{ action: string; metadata_json: string }>()).results;
const otherThan = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, "0");

test("pure rules: uniform 6-digit codes, constant-time compare, the cookie and its parser, the answers", () => {
  for (let i = 0; i < 200; i++) assert.match(newCode(), /^\d{6}$/);
  // Rejection sampling: a value past the last whole million is drawn again.
  const draws = [0xffff_ffff, 42];
  assert.equal(newCode(bytes => { bytes[0] = draws.shift()!; return bytes; }), "000042");
  assert.equal(sameDigest("ab12", "ab12"), true);
  assert.equal(sameDigest("ab12", "ab13"), false);
  assert.equal(sameDigest("ab12", "ab1"), false);
  assert.equal(codeOf(" 012345 "), "012345");
  assert.equal(codeOf("12345"), null); assert.equal(codeOf("12a456"), null); assert.equal(codeOf(123456), null);
  const cookie = handoffCookie("a".repeat(64));
  assert.match(cookie, /^fxp_launch_handoff=a{64}; Path=\/api\/launch; Max-Age=900; HttpOnly; Secure; SameSite=Lax$/);
  assert.equal(handoffFrom(`x=1; fxp_launch_handoff=${"b".repeat(64)}; y=2`), "b".repeat(64));
  assert.equal(handoffFrom("fxp_launch_handoff=nothex"), null);
  assert.equal(handoffFrom(null), null);
  assert.equal(wrongAnswer(1), "That code is not right. 1 try left.");
  assert.equal(wrongAnswer(3), "That code is not right. 3 tries left.");
});

test("the emails: the code in the headline and the text part, a link to /launch; the active and the use-/launch emails carry no code", () => {
  const code = launchCodeMail({ code: "048213", baseUrl: APP });
  assert.equal(code.subject, CODE_SUBJECT);
  assert.ok(code.html.includes(">048213</h1>") && code.text.startsWith("048213\n"));
  assert.ok(code.text.includes(`${APP}/launch`));
  // Issue #503: the code works for 15 minutes, in the preheader and the note; no "24 hours" is left.
  assert.ok(code.html.includes("It works for 15 minutes.") && code.text.includes("The code works for 15 minutes and for 5 tries."));
  assert.doesNotMatch(code.html + code.text, /24 hours/);
  const active = launchActiveMail({ baseUrl: APP });
  assert.equal(active.subject, ACTIVE_SUBJECT);
  assert.ok(active.text.includes(`${APP}/login`) && active.text.includes(`${APP}/reset-password`));
  assert.doesNotMatch(active.text.split("The FUTXPERFORM Team")[0]!, /\b\d{6}\b/, "no code above the footer (the company number is 6 digits)");
  const use = useLaunchMail({ baseUrl: APP });
  assert.equal(use.subject, USE_LAUNCH_SUBJECT);
  assert.ok(use.text.includes(`${APP}/launch`));
});

test("the HMAC digests are keyed: another secret or label gives another digest, and no digest holds the value", async () => {
  const a = await launchDigest(SECRET, "code:1", "123456");
  assert.match(a, /^[a-f0-9]{64}$/);
  assert.equal(a, await launchDigest(SECRET, "code:1", "123456"));
  assert.notEqual(a, await launchDigest("other", "code:1", "123456"));
  assert.notEqual(a, await launchDigest(SECRET, "code:2", "123456"));
});

test("mode OFF: every API answers 503 and writes nothing; cross-origin answers 403", async () => {
  const w = await world();
  try {
    await setLaunchMode(w.database, "off", "admin-1");
    assert.equal(await launchMode(w.database), "off");
    for (const response of [await send(w.deps, "ana@example.test"), await verify(w.deps, "ana@example.test", "123456"), await setPassword(w.deps, `fxp_launch_handoff=${"a".repeat(64)}`)]) {
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { error: OPENS_SOON_ANSWER, closed: true });
    }
    assert.equal(w.mails.length, 0);
    assert.equal((await w.database.prepare("SELECT count(*) n FROM launch_verification_codes").first<{ n: number }>())?.n, 0);
    assert.equal((await w.database.prepare("SELECT count(*) n FROM auth_rate_limits WHERE bucket LIKE 'launch:%'").first<{ n: number }>())?.n, 0);
    await setLaunchMode(w.database, "everyone", "admin-1");
    for (const path of ["send-code", "verify-code", "set-password"]) {
      const response = await (path === "send-code" ? sendCodeRoute : path === "verify-code" ? verifyCodeRoute : setPasswordRoute)(request(path, { email: "ana@example.test", code: "123456" }, { origin: "https://evil.test" }), w.deps);
      assert.equal(response.status, 403, path);
    }
    const noOrigin = new Request(`${APP}/api/launch/send-code`, { method: "POST", headers: { "content-type": "application/json", host: "localhost:3000" }, body: JSON.stringify({ email: "ana@example.test" }) });
    assert.equal((await sendCodeRoute(noOrigin, w.deps)).status, 403);
    assert.equal(w.mails.length, 0);
  } finally { await w.proxy.dispose(); }
});

test("Step 2 answers the same for eligible (all 4 statuses), active, unknown, staff, parent and closer-flow emails; only eligible ones get a code, the active one the reminder", async () => {
  const w = await world();
  try {
    const answers: string[] = [];
    const emails = ["ana", "bo", "cy", "di", "set", "nobody", "st", "pa", "nf"].map(id => `${id}@example.test`);
    for (const [index, email] of emails.entries()) {
      const response = await send(w.deps, email, `198.51.100.${index}`);
      assert.equal(response.status, 200, email);
      answers.push(JSON.stringify(await response.json()));
    }
    assert.equal(new Set(answers).size, 1, "one public answer");
    assert.deepEqual(JSON.parse(answers[0]), { status: true, message: SENT_ANSWER, cooldownSeconds: 60 });
    assert.deepEqual(w.mails.map(mail => [mail.to, mail.subject]), [
      ["ana@example.test", CODE_SUBJECT], ["bo@example.test", CODE_SUBJECT], ["cy@example.test", CODE_SUBJECT], ["di@example.test", CODE_SUBJECT], ["set@example.test", ACTIVE_SUBJECT],
    ]);
    assert.equal((await w.database.prepare("SELECT count(*) n FROM launch_verification_codes WHERE account_id = 'set'").first<{ n: number }>())?.n, 0, "an active account never gets a code");
    assert.deepEqual((await launchAccount(w.database, "DI@example.test")).kind, "eligible", "Paused is eligible; the email is case-insensitive");
    // Only digests are stored: no row or bucket holds a code or an email.
    const rows = (await w.database.prepare("SELECT * FROM launch_verification_codes").all()).results;
    for (const mail of w.mails.filter(item => item.subject === CODE_SUBJECT)) assert.ok(!JSON.stringify(rows).includes(codeIn(mail)));
    const buckets = (await w.database.prepare("SELECT bucket FROM auth_rate_limits WHERE bucket LIKE 'launch:%'").all<{ bucket: string }>()).results.map(row => row.bucket);
    assert.ok(buckets.length > 0 && buckets.every(bucket => /^launch:(ip|cooldown|email|email-day):[a-f0-9]{64}$/.test(bucket)), "hashed buckets only");
    assert.equal((await audits(w.database, "ana")).map(row => row.action).join(), "launch_code_sent");
  } finally { await w.proxy.dispose(); }
});

test("happy path: code → verify (HttpOnly Secure Lax cookie on /api/launch) → set password: active, signed in, invite link refused, launch_completed, the count goes up", async () => {
  const w = await world();
  try {
    // A #486 Send invites link is open for the player.
    const invite = await mintInvitation({ database: w.database, baseUrl: APP }, "di", Date.now() + 24 * 3_600_000);
    assert.deepEqual(await launchCounts(w.database), { finished: 0, total: 8, pilots: 0 }, "imported logins; the new-flow login (nf) is not one (#516 QA)");
    assert.equal((await send(w.deps, "di@example.test")).status, 200);
    const code = codeIn(w.mails[0]);
    const verified = await verify(w.deps, "di@example.test", code);
    assert.equal(verified.status, 200);
    const setCookie = verified.headers.getSetCookie().find(line => line.startsWith("fxp_launch_handoff="))!;
    assert.match(setCookie, /; Path=\/api\/launch; Max-Age=900; HttpOnly; Secure; SameSite=Lax$/);
    const cookie = handoff(verified)!;
    assert.equal((await setPassword(w.deps, cookie, "a-new-Password-1", "different-Password-1")).status, 400, "a mismatch costs nothing");
    const done = await setPassword(w.deps, cookie);
    assert.equal(done.status, 200);
    assert.deepEqual(await done.json(), { status: true, redirectTo: "/player/home" });
    const cookies = done.headers.getSetCookie();
    const session = cookies.find(line => line.includes("better-auth.session_token="))!.split(";")[0];
    assert.ok(cookies.some(line => line.startsWith("fxp_launch_handoff=;") && line.includes("Max-Age=0")), "the handoff cookie is cleared");
    const signedIn = await w.auth.api.getSession({ headers: new Headers({ cookie: session }) });
    assert.equal(signedIn?.user.id, "di");
    assert.equal(signedIn?.user.status, "active");
    const account = await w.database.prepare("SELECT status, emailVerified, password_reset_required FROM account WHERE id = 'di'").first();
    assert.deepEqual({ ...account }, { status: "active", emailVerified: 1, password_reset_required: 0 });
    assert.equal(await verifyPassword("a-new-Password-1", await storedPassword(w.database, "di")), true);
    // The sign-in works with the new password.
    const signIn = await w.auth.handler(new Request(`${APP}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: APP }, body: JSON.stringify({ email: "di@example.test", password: "a-new-Password-1" }) }));
    assert.equal(signIn.status, 200);
    // Decision 4: the Send invites link is refused at /accept-invite.
    const token = new URL(invite.href).searchParams.get("token")!;
    const accept = await w.auth.handler(new Request(`${APP}/api/auth/reset-password`, { method: "POST", headers: { "content-type": "application/json", origin: APP }, body: JSON.stringify({ token, newPassword: "an-attacker-Password-1" }) }));
    assert.equal(accept.status, 400);
    assert.equal(await verifyPassword("a-new-Password-1", await storedPassword(w.database, "di")), true, "the password did not change");
    assert.ok((await w.database.prepare("SELECT revoked_at FROM invitations WHERE id = ?").bind(invite.id).first<{ revoked_at: string | null }>())?.revoked_at);
    assert.deepEqual((await audits(w.database, "di")).map(row => row.action), ["launch_code_sent", "launch_completed"]);
    assert.deepEqual(await launchCounts(w.database), { finished: 1, total: 8, pilots: 0 });
    // The same handoff token again: refused. And an active account gets no new code.
    assert.equal((await setPassword(w.deps, cookie, "another-Password-2")).status, 400);
    w.clock.now += 61_000;
    await send(w.deps, "di@example.test");
    assert.equal(w.mails.at(-1)!.subject, ACTIVE_SUBJECT);
    // The activity log names it.
    const page = await activityPage(w.database, { page: 1, size: 25 });
    assert.ok(page.entries.some(entry => entry.title === "Account activated at /launch" && entry.contactId === "c-di"));
  } finally { await w.proxy.dispose(); }
});

test("wrong codes: attempts 1–4 answer 400 with the tries left; the 5th locks the code (launch_code_locked) and the right code no longer works", async () => {
  const w = await world();
  try {
    await send(w.deps, "ana@example.test");
    const code = codeIn(w.mails[0]), wrong = otherThan(code);
    for (let attempt = 1; attempt <= 4; attempt++) {
      const response = await verify(w.deps, "ana@example.test", wrong);
      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), { error: wrongAnswer(5 - attempt), attemptsLeft: 5 - attempt });
    }
    const fifth = await verify(w.deps, "ana@example.test", wrong);
    assert.equal(fifth.status, 400);
    assert.deepEqual(await fifth.json(), { error: LOCKED_ANSWER, locked: true, attemptsLeft: 0, resend: true });
    const right = await verify(w.deps, "ana@example.test", code);
    assert.equal(right.status, 400);
    assert.deepEqual(await right.json(), { error: EXPIRED_ANSWER, resend: true });
    const events = await audits(w.database, "ana");
    assert.deepEqual(events.map(row => row.action), ["launch_code_sent", "launch_code_failed", "launch_code_failed", "launch_code_failed", "launch_code_failed", "launch_code_locked"]);
    assert.deepEqual(events.slice(1).map(row => JSON.parse(row.metadata_json).attempt), [1, 2, 3, 4, 5]);
    assert.ok(events.every(row => !row.metadata_json.includes(wrong) && !row.metadata_json.includes(code)), "never the entered code");
    // Send me a new code starts again.
    w.clock.now += 61_000;
    await send(w.deps, "ana@example.test");
    assert.equal((await verify(w.deps, "ana@example.test", codeIn(w.mails.at(-1)!))).status, 200);
    // The activity log words.
    assert.equal(describeRow({ id: "x", at: "2026-12-10T09:00:00Z", source: "launch", kind: "launch_code_failed", type: "account", contactId: "c-ana", submissionId: null, refId: null, actorId: "ana", actorName: null, actorRole: "player", playerName: null, detail: { attempt: 2 } }).title, "Wrong activation code (try 2 of 5)");
  } finally { await w.proxy.dispose(); }
});

test("parallel guesses: 12 wrong guesses at once spend exactly 5 attempts, and the right code is then refused", async () => {
  const w = await world();
  try {
    await send(w.deps, "bo@example.test");
    const code = codeIn(w.mails[0]);
    const guesses = Array.from({ length: 12 }, (_, index) => String((Number(code) + 1 + index) % 1_000_000).padStart(6, "0"));
    const answers = await Promise.all(guesses.map(guess => verify(w.deps, "bo@example.test", guess).then(response => response.json() as Promise<{ attemptsLeft?: number; locked?: boolean }>)));
    const row = await w.database.prepare("SELECT attempts, locked_at FROM launch_verification_codes WHERE account_id = 'bo'").first<{ attempts: number; locked_at: number | null }>();
    assert.equal(row?.attempts, 5);
    assert.ok(row?.locked_at);
    assert.equal(answers.filter(answer => typeof answer.attemptsLeft === "number").length, 5, "only 5 guesses were compared");
    assert.equal(answers.filter(answer => answer.locked).length, 1);
    assert.equal((await verify(w.deps, "bo@example.test", code)).status, 400);
  } finally { await w.proxy.dispose(); }
});

test("expiry (#503): with a fake clock a code is accepted at 14:59 and refused at 15:01 after sending; a new code revokes the older one", async () => {
  const w = await world();
  try {
    await send(w.deps, "ana@example.test");
    const start = w.clock.now;
    w.clock.now = start + (14 * 60 + 59) * 1000;
    assert.equal((await verify(w.deps, "ana@example.test", codeIn(w.mails[0]))).status, 200, "accepted at 14:59");
    await send(w.deps, "cy@example.test");
    const first = codeIn(w.mails[1]), sent = w.clock.now;
    w.clock.now = sent + (15 * 60 + 1) * 1000;
    assert.deepEqual(await (await verify(w.deps, "cy@example.test", first)).json(), { error: EXPIRED_ANSWER, resend: true }, "refused at 15:01");
    await send(w.deps, "cy@example.test");
    const second = codeIn(w.mails[2]);
    w.clock.now += 61_000;
    await send(w.deps, "cy@example.test");
    const third = codeIn(w.mails[3]);
    if (second !== third) assert.equal((await verify(w.deps, "cy@example.test", second)).status, 400, "the older code is revoked");
    assert.equal((await verify(w.deps, "cy@example.test", third)).status, 200);
    assert.equal((await w.database.prepare("SELECT count(*) n FROM launch_verification_codes WHERE account_id = 'cy' AND revoked_at IS NULL").first<{ n: number }>())?.n, 1);
  } finally { await w.proxy.dispose(); }
});

test("rate limits (#503): a 60-second cooldown, 3 sends per email per hour, 5 per email per day (decision 3 message), 20 per IP per hour; the same for unknown emails", async () => {
  const w = await world();
  try {
    assert.equal((await send(w.deps, "ed@example.test")).status, 200);
    const cooled = await send(w.deps, "ed@example.test");
    assert.equal(cooled.status, 429);
    assert.equal(cooled.headers.get("retry-after"), "60");
    for (const email of ["ed@example.test", "nobody-1@example.test"]) {
      if (email !== "ed@example.test") assert.equal((await send(w.deps, email)).status, 200);
      for (let sent = 2; sent <= 3; sent++) { w.clock.now += 61_000; assert.equal((await send(w.deps, email)).status, 200, `${email} send ${sent}`); }
      w.clock.now += 61_000;
      const fourth = await send(w.deps, email);
      assert.equal(fourth.status, 429, `${email}: the 4th in the hour`);
      assert.deepEqual(await fourth.json(), { error: TOO_MANY_CODES_ANSWER, retryAfter: 3600 - 3 * 61 });
    }
    assert.equal(w.mails.filter(mail => mail.to === "ed@example.test").length, 3);
    // A new hour: 2 more (5 in the day), then the 6th in 24 hours is refused even in another hour.
    w.clock.now += 3600_000;
    for (let sent = 4; sent <= 5; sent++) { w.clock.now += 61_000; assert.equal((await send(w.deps, "ed@example.test")).status, 200, `send ${sent} of the day`); }
    w.clock.now += 3600_000;
    const sixth = await send(w.deps, "ed@example.test");
    assert.equal(sixth.status, 429, "the 6th in 24 hours");
    assert.equal((await sixth.json() as { error: string }).error, "Too many codes. Try again tomorrow or email onboarding@futxperform.com.");
    assert.equal(w.mails.filter(mail => mail.to === "ed@example.test").length, 5);
    // The cooldown is kept within the daily cap too, and a new day opens again.
    w.clock.now += 86_400_000;
    assert.equal((await send(w.deps, "ed@example.test")).status, 200, "a new day");
    assert.equal((await send(w.deps, "ed@example.test")).status, 429, "the cooldown");
    // 20 per IP per hour, across emails.
    for (let index = 0; index < 20; index++) assert.equal((await send(w.deps, `ip-${index}@example.test`, "192.0.2.50")).status, 200);
    assert.equal((await send(w.deps, "ip-20@example.test", "192.0.2.50")).status, 429);
    assert.equal((await send(w.deps, "ip-20@example.test", "192.0.2.51")).status, 200, "another IP");
  } finally { await w.proxy.dispose(); }
});

test("Pilot mode (#503): a ticked player gets a code; an unticked listed email and an unknown email get the same body and status and nothing is sent; an untick keeps a code already sent", async () => {
  const w = await world();
  try {
    await setLaunchMode(w.database, "pilot", "admin-1");
    await setLaunchPilot(w.database, "c-ana", true, "admin-1");
    const ticked = await send(w.deps, "ana@example.test", "198.51.100.1");
    assert.equal(ticked.status, 200);
    assert.deepEqual(await ticked.json(), { status: true, message: SENT_ANSWER, cooldownSeconds: 60 });
    assert.deepEqual(w.mails.map(mail => [mail.to, mail.subject]), [["ana@example.test", CODE_SUBJECT]]);
    const answers = [];
    for (const [index, email] of ["bo@example.test", "nobody@example.test", "st@example.test"].entries()) {
      const response = await send(w.deps, email, `198.51.100.${10 + index}`);
      answers.push({ status: response.status, body: await response.text() });
    }
    assert.equal(new Set(answers.map(answer => JSON.stringify(answer))).size, 1, "the same body and status");
    assert.deepEqual({ status: answers[0].status, body: JSON.parse(answers[0].body) }, { status: 200, body: { status: false, opensSoon: true, message: OPENS_SOON_ANSWER } });
    assert.equal(w.mails.length, 1, "no code for an unticked or unknown email");
    // A ticked player matched by the contact's email, before Create accounts linked a login: answered as sent (nothing to send yet).
    await w.run("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at) VALUES ('c-new','New','Test','new@example.test','active','admin-1','2026-12-01','2026-12-01')");
    await setLaunchPilot(w.database, "c-new", true, "admin-1");
    assert.equal((await (await send(w.deps, "NEW@example.test", "198.51.100.20")).json() as { status: boolean }).status, true);
    // Decision 3: unticking does not revoke the code already sent; the next Send code is refused.
    await setLaunchPilot(w.database, "c-ana", false, "admin-1");
    w.clock.now += 61_000;
    assert.deepEqual(await (await send(w.deps, "ana@example.test", "198.51.100.1")).json(), { status: false, opensSoon: true, message: OPENS_SOON_ANSWER });
    const verified = await verify(w.deps, "ana@example.test", codeIn(w.mails[0]));
    assert.equal(verified.status, 200);
    assert.equal((await setPassword(w.deps, handoff(verified))).status, 200);
    // Everyone: every eligible player can activate.
    await setLaunchMode(w.database, "everyone", "admin-1");
    assert.equal((await send(w.deps, "bo@example.test", "198.51.100.30")).status, 200);
    assert.equal(w.mails.at(-1)!.to, "bo@example.test");
    assert.equal(w.mails.at(-1)!.subject, CODE_SUBJECT);
  } finally { await w.proxy.dispose(); }
});

test("the audit rows (#503): a mode change and a tick name the admin and the from/to values; no change writes nothing; the activity log words them", async () => {
  const w = await world();
  try {
    assert.deepEqual(await setLaunchMode(w.database, "pilot", "admin-1"), { changed: true });
    assert.deepEqual(await setLaunchMode(w.database, "pilot", "admin-1"), { changed: false });
    assert.deepEqual(await setLaunchPilot(w.database, "c-bo", true, "admin-1"), { picked: true, changed: true });
    assert.deepEqual(await setLaunchPilot(w.database, "c-bo", true, "admin-1"), { picked: true, changed: false });
    assert.equal(await launchPilotPicked(w.database, "c-bo"), true);
    await setLaunchPilot(w.database, "c-bo", false, "admin-1");
    await assert.rejects(setLaunchPilot(w.database, "c-missing", true, "admin-1"), /No such player/);
    const rows = (await w.database.prepare("SELECT action, actor_user_id, metadata_json FROM audit_events WHERE action IN ('launch.mode', 'launch.pilot_on', 'launch.pilot_off') ORDER BY rowid").all<{ action: string; actor_user_id: string; metadata_json: string }>()).results;
    assert.deepEqual(rows.map(row => ({ action: row.action, actor: row.actor_user_id, ...JSON.parse(row.metadata_json) })), [
      { action: "launch.mode", actor: "admin-1", from: "off", to: "everyone" },
      { action: "launch.mode", actor: "admin-1", from: "everyone", to: "pilot" },
      { action: "launch.pilot_on", actor: "admin-1", contactId: "c-bo", from: "unticked", to: "ticked" },
      { action: "launch.pilot_off", actor: "admin-1", contactId: "c-bo", from: "ticked", to: "unticked" },
    ]);
    const page = await activityPage(w.database, { page: 1, size: 50 });
    const titles = page.entries.map(entry => entry.title);
    assert.ok(titles.includes("Activation mode changed from Everyone to Pilot"));
    assert.ok(page.entries.some(entry => entry.title === "Ticked for the activation pilot" && entry.contactId === "c-bo" && entry.href === "/players/c-bo"));
    assert.ok(titles.includes("Unticked from the activation pilot"));
    const list = await launchPilotList(w.database);
    assert.equal(list.length, 8, "every imported player; the new-flow player (c-nf) is left out (#516 QA F3)");
    assert.equal(list.some(row => row.contactId === "c-nf"), false);
    assert.deepEqual(list.find(row => row.contactId === "c-bo"), { contactId: "c-bo", name: "bo Test", email: "bo@example.test", status: "onboarding", picked: false, activated: false, hasAccount: true });
  } finally { await w.proxy.dispose(); }
});

test("the handoff token: missing, invalid, expired (15 min) or used is refused with no password change; closing the tab leaves a clean restart", async () => {
  const w = await world();
  try {
    assert.deepEqual(await (await setPassword(w.deps, undefined)).json(), { error: HANDOFF_ANSWER, restart: true });
    assert.equal((await setPassword(w.deps, `fxp_launch_handoff=${"c".repeat(64)}`)).status, 400);
    await send(w.deps, "fi@example.test");
    const cookie = handoff(await verify(w.deps, "fi@example.test", codeIn(w.mails[0])))!;
    w.clock.now += 15 * 60_000 + 1000;
    assert.equal((await setPassword(w.deps, cookie)).status, 400, "expired");
    assert.equal(await storedPassword(w.database, "fi"), null);
    assert.equal((await w.database.prepare("SELECT status FROM account WHERE id = 'fi'").first<{ status: string }>())?.status, "invited");
    // The player starts again with a new code.
    await send(w.deps, "fi@example.test");
    const fresh = handoff(await verify(w.deps, "fi@example.test", codeIn(w.mails[1])))!;
    // A password set some other way in between: the token can no longer set one.
    await w.run("INSERT INTO credential(id,accountId,providerId,userId,password) VALUES ('cred-fi','fi','credential','fi','pbkdf2-sha256$100000$00$00')");
    assert.equal((await setPassword(w.deps, fresh)).status, 400);
    assert.equal(await storedPassword(w.database, "fi"), "pbkdf2-sha256$100000$00$00");
    // Two Set password calls at once with one token: one wins.
    await send(w.deps, "gu@example.test");
    const once = handoff(await verify(w.deps, "gu@example.test", codeIn(w.mails.at(-1)!)))!;
    const both = await Promise.all([setPassword(w.deps, once, "first-Password-1"), setPassword(w.deps, once, "second-Password-2")]);
    assert.deepEqual(both.map(response => response.status).sort(), [200, 400]);
  } finally { await w.proxy.dispose(); }
});

test("the local test hook: LAUNCH_TEST_CODE is used in a local run only", async () => {
  const w = await world();
  try {
    await send({ ...w.deps, testCode: "135790" }, "ana@example.test");
    assert.equal(codeIn(w.mails[0]), "135790");
    await send({ ...w.deps, testCode: "135790", environment: "staging" }, "bo@example.test");
    assert.notEqual(codeIn(w.mails[1]), "135790");
  } finally { await w.proxy.dispose(); }
});

test("Forgot password for an imported invited player: mode Off sends nothing (even with an open invite); Pilot only for a ticked player; Everyone sends the /launch email; others keep today's behaviour", async () => {
  const w = await world();
  try {
    const staffMail: Sent[] = [];
    const deps = { database: w.database, mailer: w.deps.mailer, baseUrl: APP };
    const auth = createAccountAuth(w.database, { APP_URL: APP, launchForgot: (id, reason) => launchForgot(deps, id, reason) }, async mail => { staffMail.push(mail); });
    const forgot = (email: string) => auth.handler(new Request(`${APP}/api/auth/request-password-reset`, { method: "POST", headers: { "content-type": "application/json", origin: APP }, body: JSON.stringify({ email }) }));
    await mintInvitation({ database: w.database, baseUrl: APP }, "ana", Date.now() + 24 * 3_600_000);
    await setLaunchMode(w.database, "off", "admin-1");
    for (const email of ["ana@example.test", "bo@example.test"]) assert.deepEqual(await (await forgot(email)).json(), { status: true });
    assert.equal(staffMail.length + w.mails.length, 0, "no set-password or reset link while the switch is off");
    assert.equal((await w.database.prepare("SELECT count(*) n FROM auth_tokens WHERE account_id IN ('ana','bo') AND kind <> 'invite'").first<{ n: number }>())?.n, 0);
    // Pilot: only a ticked player gets the /launch email.
    await setLaunchMode(w.database, "pilot", "admin-1");
    assert.deepEqual(await (await forgot("bo@example.test")).json(), { status: true });
    assert.equal(w.mails.length, 0, "not ticked: nothing");
    await setLaunchPilot(w.database, "c-bo", true, "admin-1");
    await setLaunchMode(w.database, "everyone", "admin-1");
    assert.deepEqual(await (await forgot("bo@example.test")).json(), { status: true });
    assert.deepEqual(w.mails.map(mail => [mail.to, mail.subject]), [["bo@example.test", USE_LAUNCH_SUBJECT]]);
    assert.equal(staffMail.length, 0);
    // Staff keep the normal invite email (not an imported player).
    await mintInvitation({ database: w.database, baseUrl: APP }, "st", Date.now() + 24 * 3_600_000);
    await forgot("st@example.test");
    assert.equal(staffMail.length, 1);
    // Send me a new link with the mode Off keeps today's behaviour for imported players (the #486 fallback).
    await setLaunchMode(w.database, "off", "admin-1");
    assert.equal(await launchForgot(deps, "ana", "new_link"), false);
  } finally { await w.proxy.dispose(); }
});

test("logs never carry a code, an email, a token or an IP", async () => {
  const w = await world();
  const lines: string[] = [], original = console.error;
  console.error = (...parts: unknown[]) => { lines.push(parts.map(String).join(" ")); };
  try {
    await send(w.deps, "ana@example.test");
    const code = codeIn(w.mails[0]);
    await verify(w.deps, "ana@example.test", otherThan(code));
    const response = await verify(w.deps, "ana@example.test", code);
    const token = handoff(response)!.split("=")[1];
    await setPassword(w.deps, handoff(response));
    await send(w.deps, "set@example.test");
    console.error = original;
    const all = lines.join("\n");
    assert.ok(lines.length > 0);
    for (const secret of [code, otherThan(code), token, "ana@example.test", "set@example.test", "203.0.113.7"]) assert.ok(!all.includes(secret), "a log holds a secret");
  } finally { console.error = original; await w.proxy.dispose(); }
});

test("the admin mode route (#503): admins read and set { mode } (audited from/to, counted); staff 403, signed out 401, cross-origin 403, a bad mode 400; the pilot routes too", async () => {
  const { importWorld, withBindings, routeRequest, cookieFor } = await import("./player-import-fixtures");
  const { GET, POST } = await import("../src/app/api/players/import/launch/route");
  const pilots = await import("../src/app/api/players/import/launch/pilots/route");
  const pilot = await import("../src/app/api/players/[id]/pilot/route");
  const { proxy, database, files } = await importWorld();
  try {
    const admin = await cookieFor(database, "admin-1"), staff = await cookieFor(database, "staff-1");
    await database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at) VALUES ('c-pi','Pia','Pilot','pia@example.test','active','admin-1','2026-12-01','2026-12-01')").run();
    const tick = (picked: unknown, cookie: string, id = "c-pi", origin?: string) => pilot.PUT(routeRequest(`/api/players/${id}/pilot`, { picked }, cookie, "PUT", origin), { params: Promise.resolve({ id }) });
    await withBindings(database, files, async () => {
      assert.deepEqual(await (await GET(routeRequest("/api/players/import/launch", null, admin, "GET"))).json(), { mode: "off", finished: 0, total: 0, pilots: 0 });
      assert.equal((await GET(routeRequest("/api/players/import/launch", null, "", "GET"))).status, 401);
      assert.equal((await POST(routeRequest("/api/players/import/launch", { mode: "everyone" }, staff))).status, 403);
      assert.equal((await POST(routeRequest("/api/players/import/launch", { mode: "everyone" }, admin, "POST", "https://evil.test"))).status, 403);
      assert.equal((await POST(routeRequest("/api/players/import/launch", { mode: "on" }, admin))).status, 400);
      assert.equal((await POST(routeRequest("/api/players/import/launch", { enabled: true }, admin))).status, 400, "the old body is refused");
      assert.equal(await launchMode(database), "off");
      assert.deepEqual(await (await POST(routeRequest("/api/players/import/launch", { mode: "pilot" }, admin))).json(), { mode: "pilot", finished: 0, total: 0, pilots: 0 });
      assert.equal(await launchMode(database), "pilot");
      // The pilot tick: admins only, same origin, a boolean, an existing player.
      assert.equal((await tick(true, staff)).status, 403);
      assert.equal((await tick(true, "")).status, 401);
      assert.equal((await tick(true, admin, "c-pi", "https://evil.test")).status, 403);
      assert.equal((await tick("yes", admin)).status, 400);
      assert.equal((await tick(true, admin, "c-none")).status, 404);
      assert.deepEqual(await (await tick(true, admin)).json(), { picked: true });
      assert.equal((await pilots.GET(routeRequest("/api/players/import/launch/pilots", null, staff, "GET"))).status, 403);
      const list = await (await pilots.GET(routeRequest("/api/players/import/launch/pilots", null, admin, "GET"))).json() as { players: { contactId: string; picked: boolean }[] };
      assert.deepEqual(list.players.filter(row => row.picked).map(row => row.contactId), ["c-pi"]);
      assert.deepEqual(await (await POST(routeRequest("/api/players/import/launch", { mode: "everyone" }, admin))).json(), { mode: "everyone", finished: 0, total: 0, pilots: 1 });
      assert.deepEqual(await (await tick(false, admin)).json(), { picked: false });
      assert.deepEqual(await (await POST(routeRequest("/api/players/import/launch", { mode: "off" }, admin))).json(), { mode: "off", finished: 0, total: 0, pilots: 0 });
    });
    const actions = (await database.prepare("SELECT action, actor_user_id, metadata_json FROM audit_events WHERE action LIKE 'launch.%' ORDER BY rowid").all<{ action: string; actor_user_id: string; metadata_json: string }>()).results;
    assert.deepEqual(actions.map(row => `${row.action}:${row.actor_user_id}:${row.metadata_json}`), [
      'launch.mode:admin-1:{"from":"off","to":"pilot"}',
      'launch.pilot_on:admin-1:{"contactId":"c-pi","from":"unticked","to":"ticked"}',
      'launch.mode:admin-1:{"from":"pilot","to":"everyone"}',
      'launch.pilot_off:admin-1:{"contactId":"c-pi","from":"ticked","to":"unticked"}',
      'launch.mode:admin-1:{"from":"everyone","to":"off"}',
    ]);
  } finally { await proxy.dispose(); }
});

test("migration 0104: launch_enabled 'on' becomes launch_mode 'everyone' and the old key is gone", async () => {
  const { readFileSync } = await import("node:fs");
  const { proxy, database } = await openPortalDb();
  try {
    const sql = readFileSync(new URL("../migrations/0104_launch_pilots.sql", import.meta.url), "utf8").replace(/CREATE TABLE launch_pilots \([^;]*\);/, "");
    await database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES ('launch_enabled', 'on', '2026-12-09', 'admin-1')").run();
    for (const statement of sql.split(";").map(part => part.replace(/--.*$/gm, "").trim()).filter(Boolean)) await database.prepare(statement).run();
    assert.equal(await launchMode(database), "everyone");
    assert.equal(await database.prepare("SELECT 1 FROM portal_settings WHERE key = 'launch_enabled'").first(), null);
  } finally { await proxy.dispose(); }
});

test("the launch API routes refuse while the mode is Off (through the Worker bindings)", async () => {
  const { importWorld, withBindings } = await import("./player-import-fixtures");
  const routes = await Promise.all([import("../src/app/api/launch/send-code/route"), import("../src/app/api/launch/verify-code/route"), import("../src/app/api/launch/set-password/route")]);
  const { proxy, database, files } = await importWorld();
  try {
    await withBindings(database, files, async () => {
      for (const [index, route] of routes.entries()) {
        const path = ["send-code", "verify-code", "set-password"][index];
        const response = await route.POST(new Request(`${APP}/api/launch/${path}`, { method: "POST", headers: { "content-type": "application/json", host: "localhost:3000", origin: APP }, body: JSON.stringify({ email: "x@example.test", code: "123456" }) }));
        assert.equal(response.status, 503, path);
      }
    }, { BETTER_AUTH_SECRET: SECRET });
  } finally { await proxy.dispose(); }
});
