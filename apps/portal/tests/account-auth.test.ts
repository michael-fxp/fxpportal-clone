import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getPlatformProxy } from "wrangler";
import { createAccountAuth } from "../src/server/account-auth";
import { hashPassword, ITERATIONS, verifyPassword } from "../src/server/password";
import { defaultPassword } from "../src/server/default-password";
import { adminPasswordReset } from "../src/server/admin-password-reset";
import { generatePassword } from "../src/lib/generated-password";
import { HUB_KEYS } from "../src/lib/hubs";
import { carryOverPasswords } from "./portal-db";

/** The made-up shared default of the tests (tests/setup-env.ts). Since issue #900 no new or reset account holds it. */
const DEFAULT_PASSWORD = defaultPassword();
/** The passwords the admin's browser would send: one for the invite, one for each reset. */
const HIRE_PASSWORD = generatePassword(), RESET_PASSWORD = generatePassword();

test("account migration and opaque-session/invitation/reset lifecycle", async () => {
  const proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: resolve("wrangler.jsonc"), persist: false });
  const database = proxy.env.DB;
  const emails: { to: string; subject: string; html: string; text: string }[] = [];
  try {
    for (const filename of ["0001_identity.sql", "0002_account_auth.sql", "0003_roles_hub_access.sql", "0004_must_change_password.sql", "0005_sign_in_sessions.sql", "0010_player_approver.sql", "0023_better_auth_credential.sql"]) {
      const sql = await readFile(resolve("migrations", filename), "utf8");
      if (filename.startsWith("0002")) {
        await database.prepare("INSERT INTO user(id,name,email,role,status,emailVerified) VALUES ('legacy','Legacy','legacy@example.test','admin','active',1)").run();
        await database.prepare("INSERT INTO account(id,accountId,providerId,userId,password) VALUES ('credential','legacy','credential','legacy','incompatible:hash')").run();
      }
      if (filename.startsWith("0003")) {
        // Rows that a naive table rebuild would cascade-delete must survive the role rebuild.
        await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required) VALUES ('old-coach','Old Coach','old-coach@example.test','coach','active',1,'pbkdf2-sha256$x',0)").run();
        await database.prepare("INSERT INTO session(id,expiresAt,token,userId) VALUES ('old-session','2099-01-01T00:00:00.000Z','old-token','old-coach')").run();
        await database.prepare("INSERT INTO invitations(id,user_id,expires_at) VALUES ('old-invite','old-coach',datetime('now','+7 days'))").run();
        await database.prepare("INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,created_at) VALUES ('old-hash','old-coach','invite',9999999999,1)").run();
        await database.prepare("INSERT INTO audit_events(id,actor_user_id,action,affected_user_id) VALUES ('old-audit','old-coach','user.updated','old-coach')").run();
      }
      const statements = sql.replace(/--[^\n]*/g, "").split(";").map(s => s.trim()).filter(Boolean);
      await database.batch(statements.map(s => database.prepare(s)));
    }
    const count = async (table: string) => (await database.prepare(`SELECT count(*) n FROM ${table} WHERE ${table === "auth_tokens" ? "account_id" : table === "audit_events" ? "affected_user_id" : table === "session" ? "userId" : "user_id"}='old-coach'`).first<{ n: number }>())?.n;
    assert.equal((await database.prepare("SELECT role FROM account WHERE id='old-coach'").first<{ role: string }>())?.role, "staff");
    assert.equal((await database.prepare("SELECT role FROM account WHERE id='legacy'").first<{ role: string }>())?.role, "admin");
    for (const table of ["session", "invitations", "auth_tokens", "audit_events"]) assert.equal(await count(table), 1, `${table} row survives the rebuild`);
    assert.deepEqual((await database.prepare("SELECT hub FROM user_hub_access WHERE user_id='old-coach' ORDER BY hub").all<{ hub: string }>()).results.map(r => r.hub), ["administration", "affiliates", "closers", "creatives", "highlight_editors", "player_management", "recruitment"], "migration 0003 granted every hub that existed then");
    assert.equal((await database.prepare("SELECT count(*) n FROM user_hub_access WHERE user_id='legacy'").first<{ n: number }>())?.n, 0);
    await assert.rejects(database.prepare("INSERT INTO account(id,name,email,role) VALUES ('bad','Bad','bad@example.test','coach')").run());
    const legacy = await database.prepare("SELECT id,password_reset_required,password_hash FROM account WHERE id='legacy'").first();
    assert.equal(legacy?.password_reset_required, 1); assert.equal(legacy?.password_hash, null);
    assert.equal((await database.prepare("SELECT name FROM sqlite_master WHERE name IN ('user','users')").all()).results.length, 0);
    assert.equal((await database.prepare("PRAGMA foreign_key_check").all()).results.length, 0);
    const password = "local-test-password-123";
    const hash = await hashPassword(password);
    assert.notEqual(hash, await hashPassword(password));
    assert.equal(await verifyPassword(password, hash), true);
    assert.equal(await verifyPassword("wrong", hash), false);
    assert.equal(await verifyPassword(password, "bad"), false);
    assert.ok(ITERATIONS <= 100_000, "Cloudflare Workers reject PBKDF2 above 100,000 iterations"); assert.match(hash, /^pbkdf2-sha256\$100000\$/);
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required) VALUES ('admin','Admin','admin@example.test','admin','active',1,?,0)").bind(hash).run();
    await carryOverPasswords(database);
    const auth = createAccountAuth(database, { APP_URL: "http://localhost:3000" }, async message => { emails.push(message); });
    const noEmail = createAccountAuth(database, { APP_URL: "http://localhost:3000" });
    const unavailable = await noEmail.handler(new Request("http://localhost:3000/api/auth/request-password-reset", { method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ email: "admin@example.test" }) }));
    assert.equal(unavailable.status, 503);
    assert.equal((await database.prepare("SELECT count(*) n FROM auth_tokens WHERE token_hash<>'old-hash'").first<{n:number}>())?.n, 0);
    const post = (path: string, body = {}, cookie = "", origin = "http://localhost:3000") => auth.handler(new Request(`http://localhost:3000/api/auth/${path}`, { method: "POST", headers: { "content-type": "application/json", origin, cookie }, body: JSON.stringify(body) }));
    assert.equal((await post("sign-in/email", { email: "admin@example.test", password }, "", "http://evil.test")).status, 403);
    assert.equal((await post("sign-in/email", { email: "admin@example.test", password: "wrong" })).status, 401);
    const login = await post("sign-in/email", { email: "ADMIN@example.test", password }); assert.equal(login.status, 200);
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    assert.match(login.headers.get("set-cookie")!, /HttpOnly; SameSite=Lax/);
    // Plan 0081, Decision 6: the token is plain at rest, and the cookie carries it with a signature, so the database value alone does not authenticate.
    const rawToken = decodeURIComponent(cookie.split("=")[1]);
    const stored = await database.prepare("SELECT token FROM session WHERE userId='admin'").first<{ token: string }>();
    assert.ok(rawToken.startsWith(`${stored?.token}.`), "signed cookie");
    assert.equal(await auth.api.getSession({ headers: new Headers({ cookie: `better-auth.session_token=${stored?.token}` }) }), null, "the stored token without a signature does not authenticate");
    const current = await auth.api.getSession({ headers: new Headers({ cookie }) });
    assert.equal(current?.user.id, "admin"); assert.deepEqual(current?.user.hubs, [...HUB_KEYS]); assert.equal("password_hash" in current!.user, false);
    await database.prepare("UPDATE account SET status='disabled' WHERE id='admin'").run();
    assert.equal(await auth.api.getSession({ headers: new Headers({ cookie }) }), null);
    await database.prepare("UPDATE account SET status='active' WHERE id='admin'").run();
    await database.prepare("UPDATE session SET expiresAt='2000-01-01T00:00:00.000Z' WHERE userId='admin'").run();
    assert.equal(await auth.api.getSession({ headers: new Headers({ cookie }) }), null);
    const loginAgain = await post("sign-in/email", { email: "admin@example.test", password });
    const freshCookie = loginAgain.headers.get("set-cookie")!.split(";")[0];
    assert.equal((await post("sign-out", {}, freshCookie)).status, 200);
    assert.equal(await auth.api.getSession({ headers: new Headers({ cookie: freshCookie }) }), null);
    assert.equal((await post("request-password-reset", { email: "admin@example.test", redirectTo: "http://evil.test" })).status, 200);
    const linkOf = (text: string) => new URL(text.match(/http:\/\/localhost:3000\/\S+/)![0]);
    const resetMail = emails.at(-1)!;
    assert.equal(resetMail.subject, "Reset your FUTXPERFORM password");
    assert.ok(resetMail.html.includes("<!doctype html>") && resetMail.text.includes("expires in 1 hour") && resetMail.html.includes("expires in 1 hour"));
    assert.doesNotMatch(resetMail.text + resetMail.html, /password\s*:|your password is|temporary/i, "no password in the email");
    const resetLifetime = await database.prepare("SELECT expires_at - created_at seconds FROM auth_tokens WHERE kind='reset' AND account_id='admin'").first<{ seconds: number }>();
    assert.equal(resetLifetime?.seconds, 3600, "the reset link lasts 1 hour");
    const link = linkOf(resetMail.text);
    assert.ok(resetMail.html.includes(`href="${link.href}"`), "the button opens the same link");
    assert.equal(link.origin, "http://localhost:3000");
    const token = link.searchParams.get("token")!;
    const reset = { token, newPassword: "new-password-12345" };
    assert.equal((await post("reset-password", reset)).status, 200);
    assert.equal((await post("reset-password", reset)).status, 400);
    assert.equal((await post("sign-in/email", { email: "admin@example.test", password })).status, 401);
    assert.equal((await post("sign-in/email", { email: "admin@example.test", password: reset.newPassword })).status, 200);
    await database.prepare("INSERT INTO account(id,name,email,role,status) VALUES ('invite','Staff','staff@example.test','staff','invited')").run();
    await database.prepare("INSERT INTO invitations(id,user_id,expires_at) VALUES ('invite-token','invite',datetime('now','+7 days'))").run();
    await auth.api.requestPasswordReset({ body: { email: "staff@example.test" } });
    const inviteMail = emails.at(-1)!;
    assert.equal(inviteMail.subject, "You've been invited to the FUTXPERFORM portal");
    assert.ok(inviteMail.html.includes("<!doctype html>") && inviteMail.text.includes("expires in 7 days") && inviteMail.html.includes("expires in 7 days"));
    assert.doesNotMatch(inviteMail.text + inviteMail.html, /password\s*:|your password is|temporary/i, "no password in the email");
    const inviteToken = linkOf(inviteMail.text).searchParams.get("token")!;
    const inviteLifetime = await database.prepare("SELECT expires_at - created_at seconds FROM auth_tokens WHERE kind='invite' AND account_id='invite'").first<{ seconds: number }>();
    assert.equal(inviteLifetime?.seconds, 7 * 86400, "the invite link lasts 7 days");
    await database.prepare("UPDATE invitations SET revoked_at=CURRENT_TIMESTAMP WHERE user_id='invite'").run();
    assert.equal((await post("reset-password", { token: inviteToken, newPassword: password })).status, 400);
    await database.prepare("UPDATE invitations SET revoked_at=NULL WHERE user_id='invite'").run();
    assert.equal((await post("reset-password", { token: inviteToken, newPassword: password })).status, 200);
    const staffLogin = await post("sign-in/email", { email: "staff@example.test", password });
    assert.equal(staffLogin.status, 200);
    await database.batch(["closers", "recruitment"].map(hub => database.prepare("INSERT INTO user_hub_access(user_id,hub) VALUES ('invite',?)").bind(hub)));
    assert.deepEqual((await auth.api.getSession({ headers: new Headers({ cookie: staffLogin.headers.get("set-cookie")!.split(";")[0] }) }))?.user.hubs, ["recruitment"], "the Closers hub is not held by staff (plan 0031), even if a row is left over");
    // Invited accounts start on the password generated for them and must change it. No mail adapter is needed.
    const adminCookie = (await post("sign-in/email", { email: "admin@example.test", password: reset.newPassword })).headers.get("set-cookie")!.split(";")[0];
    const created = await noEmail.api.createUser({ headers: new Headers({ cookie: adminCookie }), body: { email: "NewHire@Example.test", name: "New Hire", role: "staff", password: HIRE_PASSWORD } });
    await database.prepare("INSERT INTO invitations(id,user_id,expires_at) VALUES ('hire-invite',?,datetime('now','+7 days'))").bind(created.user.id).run();
    const hire = await database.prepare("SELECT status,emailVerified,must_change_password,password_reset_required,role FROM account WHERE id=?").bind(created.user.id).first<{ status: string; emailVerified: number; must_change_password: number; password_reset_required: number; role: string }>();
    assert.deepEqual(hire, { status: "invited", emailVerified: 0, must_change_password: 1, password_reset_required: 0, role: "staff" });
    assert.equal((await post("sign-in/email", { email: "newhire@example.test", password: "wrong-password-1" })).status, 401);
    assert.equal((await post("sign-in/email", { email: "newhire@example.test", password: DEFAULT_PASSWORD })).status, 401, "the shared default does not open a new account");
    const hireLogin = await post("sign-in/email", { email: "newhire@example.test", password: HIRE_PASSWORD }); assert.equal(hireLogin.status, 200);
    const hireCookie = hireLogin.headers.get("set-cookie")!.split(";")[0];
    // The session reaches /change-password only: every other caller (staff pages and APIs) sees none until the password changes.
    assert.equal(await auth.api.getSession({ headers: new Headers({ cookie: hireCookie }) }), null, "no session for staff pages and APIs while the password must change");
    const hireSession = await auth.api.getSession({ headers: new Headers({ cookie: hireCookie }), allowPasswordChange: true });
    assert.equal(hireSession?.user.mustChangePassword, true); assert.equal(hireSession?.user.status, "invited");
    assert.equal((await post("change-password", { newPassword: "short" }, hireCookie)).status, 400, "too short");
    assert.equal((await post("change-password", { newPassword: HIRE_PASSWORD }, hireCookie)).status, 400, "cannot keep the password it was given");
    assert.equal((await post("change-password", { newPassword: DEFAULT_PASSWORD }, hireCookie)).status, 400, "cannot pick the shared default every admin knows");
    assert.equal((await post("change-password", { newPassword: "A-brand-new-pass1" })).status, 401, "needs a session");
    assert.equal((await post("change-password", { newPassword: "A-brand-new-pass1" }, hireCookie)).status, 200, "first change needs no current password");
    const after = await auth.api.getSession({ headers: new Headers({ cookie: hireCookie }) });
    assert.equal(after?.user.status, "active"); assert.equal(after?.user.mustChangePassword, false);
    assert.equal((await database.prepare("SELECT accepted_at FROM invitations WHERE id='hire-invite'").first<{ accepted_at: string | null }>())?.accepted_at !== null, true);
    assert.equal((await post("sign-in/email", { email: "newhire@example.test", password: HIRE_PASSWORD })).status, 401, "the starting password stops working");
    const hireCookie2 = (await post("sign-in/email", { email: "newhire@example.test", password: "A-brand-new-pass1" })).headers.get("set-cookie")!.split(";")[0];
    assert.equal((await post("change-password", { newPassword: "Another-new-pass2" }, hireCookie2)).status, 401, "later changes need the current password");
    assert.equal((await post("change-password", { currentPassword: "wrong-wrong-1", newPassword: "Another-new-pass2" }, hireCookie2)).status, 401);
    assert.equal((await post("change-password", { currentPassword: "A-brand-new-pass1", newPassword: "A-brand-new-pass1" }, hireCookie2)).status, 400);
    assert.equal((await post("change-password", { currentPassword: "A-brand-new-pass1", newPassword: "Another-new-pass2" }, hireCookie2)).status, 200);
    // Settings needs only the session and matching passwords, and preserves only that session.
    const settingsPath = "settings/change-password", settingsPassword = "Settings-password-456";
    const settingsBody = { newPassword: settingsPassword, confirmPassword: settingsPassword };
    const otherAdminCookie = (await post("sign-in/email", { email: "admin@example.test", password: reset.newPassword })).headers.get("set-cookie")!.split(";")[0];
    assert.equal((await post(settingsPath, settingsBody)).status, 401);
    assert.equal((await post(settingsPath, settingsBody, adminCookie, "http://evil.test")).status, 403);
    for (const invalid of [
      { newPassword: "short", confirmPassword: "short" },
      { newPassword: "x".repeat(257), confirmPassword: "x".repeat(257) },
      { newPassword: settingsPassword },
      { newPassword: settingsPassword, confirmPassword: "different-password" },
      { newPassword: reset.newPassword, confirmPassword: reset.newPassword },
    ]) assert.equal((await post(settingsPath, invalid, adminCookie)).status, 400);
    assert.equal(await verifyPassword(reset.newPassword, (await database.prepare("SELECT password FROM credential WHERE userId='admin'").first<{ password: string }>())!.password), true, "invalid requests do not change the password");
    assert.equal((await post(settingsPath, settingsBody, adminCookie)).status, 200);
    assert.equal((await auth.api.getSession({ headers: new Headers({ cookie: adminCookie }) }))?.user.id, "admin", "current session survives");
    assert.equal(await auth.api.getSession({ headers: new Headers({ cookie: otherAdminCookie }) }), null, "other session revoked");
    assert.equal((await post("sign-in/email", { email: "admin@example.test", password: reset.newPassword })).status, 401);
    assert.equal((await post("sign-in/email", { email: "admin@example.test", password: settingsPassword })).status, 200);
    // Admin resets preserve permissions/status, invalidate credentials and require a new password.
    const resetDefault = (id: string, cookie = "", origin = "http://localhost:3000") => adminPasswordReset(database, auth, new Request(`http://localhost:3000/api/users/${id}/reset-password`, { method: "POST", headers: { cookie, origin, "content-type": "application/json" }, body: JSON.stringify({ password: RESET_PASSWORD }) }), id);
    const beforeReset = await database.prepare("SELECT role,status,emailVerified FROM account WHERE id=?").bind(created.user.id).first();
    const beforeHubs = (await database.prepare("SELECT hub FROM user_hub_access WHERE user_id=?").bind(created.user.id).all()).results;
    assert.equal((await resetDefault(created.user.id)).status, 401);
    assert.equal((await resetDefault(created.user.id, hireCookie2)).status, 403, "staff cannot reset passwords");
    assert.equal((await resetDefault(created.user.id, adminCookie, "http://evil.test")).status, 403);
    assert.equal((await resetDefault("not-a-user", adminCookie)).status, 404);
    assert.equal(await verifyPassword("Another-new-pass2", (await database.prepare("SELECT password FROM credential WHERE userId=?").bind(created.user.id).first<{ password: string }>())!.password), true, "denied requests leave credentials unchanged");
    await database.prepare("UPDATE account SET must_change_password=1 WHERE id='admin'").run();
    assert.equal((await resetDefault(created.user.id, adminCookie)).status, 401, "admin must complete password change first (no session for the route until then)");
    await database.prepare("UPDATE account SET must_change_password=0 WHERE id='admin'").run();
    await database.prepare("INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,created_at) VALUES ('reset-before-admin',?,'reset',9999999999,1)").bind(created.user.id).run();
    assert.equal((await resetDefault(created.user.id, adminCookie)).status, 200);
    const resetAccount = await database.prepare("SELECT c.password password_hash,a.must_change_password,a.password_reset_required FROM account a JOIN credential c ON c.userId=a.id WHERE a.id=?").bind(created.user.id).first<{ password_hash: string; must_change_password: number; password_reset_required: number }>();
    assert.notEqual(resetAccount!.password_hash, RESET_PASSWORD);
    assert.equal(await verifyPassword(RESET_PASSWORD, resetAccount!.password_hash), true);
    assert.equal(await verifyPassword(DEFAULT_PASSWORD, resetAccount!.password_hash), false, "a reset no longer sets the shared default");
    assert.equal(resetAccount!.must_change_password, 1); assert.equal(resetAccount!.password_reset_required, 0);
    assert.deepEqual(await database.prepare("SELECT role,status,emailVerified FROM account WHERE id=?").bind(created.user.id).first(), beforeReset);
    assert.deepEqual((await database.prepare("SELECT hub FROM user_hub_access WHERE user_id=?").bind(created.user.id).all()).results, beforeHubs);
    assert.equal(await auth.api.getSession({ headers: new Headers({ cookie: hireCookie2 }) }), null);
    assert.equal((await database.prepare("SELECT count(*) n FROM auth_tokens WHERE account_id=?").bind(created.user.id).first<{ n: number }>())!.n, 0);
    assert.equal((await database.prepare("SELECT count(*) n FROM audit_events WHERE affected_user_id=? AND action='user.password_reset'").bind(created.user.id).first<{ n: number }>())!.n, 1);
    assert.equal((await post("sign-in/email", { email: "newhire@example.test", password: "Another-new-pass2" })).status, 401);
    const resetLogin = await post("sign-in/email", { email: "newhire@example.test", password: RESET_PASSWORD });
    assert.equal(resetLogin.status, 200);
    const resetCookie = resetLogin.headers.get("set-cookie")!.split(";")[0];
    // An active account an admin reset is held the same way: no session for staff pages and APIs until it changes the password.
    assert.equal(await auth.api.getSession({ headers: new Headers({ cookie: resetCookie }) }), null, "an active account on a reset password gets no staff session");
    const resetSession = await auth.api.getSession({ headers: new Headers({ cookie: resetCookie }), allowPasswordChange: true });
    assert.equal(resetSession!.user.mustChangePassword, true); assert.equal(resetSession!.user.status, "active");
    assert.equal((await post(settingsPath, settingsBody, resetCookie)).status, 403, "Settings cannot bypass required change");
    assert.equal((await post("change-password", { newPassword: "After-admin-reset-123" }, resetCookie)).status, 200);
    // Resetting a disabled account never re-enables it.
    await database.prepare("UPDATE account SET status='disabled' WHERE id='old-coach'").run();
    assert.equal((await resetDefault("old-coach", adminCookie)).status, 200);
    assert.equal((await database.prepare("SELECT status FROM account WHERE id='old-coach'").first<{ status: string }>())!.status, "disabled");
    assert.equal((await post("sign-in/email", { email: "old-coach@example.test", password: RESET_PASSWORD })).status, 401);
    // A revoked or expired invitation cannot be used, even with the right password.
    for (const [email, setup] of [["revoked@example.test", "revoked_at=CURRENT_TIMESTAMP"], ["expired@example.test", "expires_at='2000-01-01 00:00:00'"]] as const) {
      const other = await noEmail.api.createUser({ headers: new Headers({ cookie: adminCookie }), body: { email, name: "Other", role: "staff", password: HIRE_PASSWORD } });
      await database.prepare(`INSERT INTO invitations(id,user_id,expires_at) VALUES (?,?,datetime('now','+7 days'))`).bind(`inv-${email}`, other.user.id).run();
      await database.prepare(`UPDATE invitations SET ${setup} WHERE id=?`).bind(`inv-${email}`).run();
      assert.equal((await post("sign-in/email", { email, password: HIRE_PASSWORD })).status, 401, email);
    }
    assert.equal((await post("sign-in/email", { email: "admin@example.test", password: settingsPassword })).status, 200);
    for (let attempt = 0; attempt < 10; attempt++) await post("sign-in/email", { email: "absent@example.test", password: "wrong" });
    assert.equal((await post("sign-in/email", { email: "absent@example.test", password: "wrong" })).status, 429);
  } finally { await proxy.dispose(); }
});
