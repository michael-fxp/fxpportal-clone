import { hashPassword, randomToken, tokenHash, verifyPassword } from "./password";
import { requireSameOrigin } from "./security";
import { recordSignIn } from "./sign-in-sessions";
import type { SignInCfMetadata } from "./sign-in-sessions";
import { DEFAULT_PASSWORD } from "./default-password";
import { effectiveHubs, MANAGED_ROLES } from "../lib/hubs";
import { STAFF_INVITE_SECONDS, STAFF_RESET_SECONDS, staffAuthMail } from "../lib/staff-auth-mail";
import type { HubKey } from "../lib/hubs";

export type Account = { id: string; email: string; name: string; role: string; status: string; emailVerified: number };
export type SessionUser = Account & { hubs: HubKey[]; mustChangePassword: boolean; isPlayerApprover: boolean };
type Credentials = Account & { password_hash: string | null; password_reset_required: number; must_change_password: number };
const COOKIE = "fxp_session";
const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);
const publicColumns = "a.id,a.email,a.name,a.role,a.status,a.emailVerified,a.must_change_password,a.is_player_approver";
/** A pending invitation: not accepted, not revoked, not expired. */
const invitationOpen = (alias: string) => `EXISTS (SELECT 1 FROM invitations i WHERE i.user_id=${alias}.id AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>CURRENT_TIMESTAMP)`;
/** Accounts that may hold a session: active ones, or invited ones still on their default password (they can only change it). */
const sessionAllowed = `((a.status='active' AND a.emailVerified=1) OR (a.status='invited' AND a.must_change_password=1 AND ${invitationOpen("a")}))`;
type MailMessage = { to: string; subject: string; html: string; text: string };
export function createAccountAuth(database: D1Database, config: { APP_URL: string; cf?: SignInCfMetadata }, deliverMail?: (message: MailMessage) => Promise<void>) {
  const cookie = (token: string, maxAge: number) => `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${new URL(config.APP_URL).protocol === "https:" ? "; Secure" : ""}`;
  async function getSession({ headers }: { headers: Headers }) {
    const token = headers.get("cookie")?.split(";").map(s => s.trim()).find(s => s.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
    const record = await database.prepare(`SELECT ${publicColumns},s.id session_id,s.expiresAt FROM session s JOIN account a ON a.id=s.userId WHERE s.token=? AND s.expiresAt>? AND ${sessionAllowed}`).bind(await tokenHash(token), new Date().toISOString()).first<Account & { must_change_password: number; is_player_approver: number; session_id: string; expiresAt: string }>();
    if (!record) return null;
    const { session_id, expiresAt, must_change_password, is_player_approver, ...account } = record;
    const stored = (await database.prepare("SELECT hub FROM user_hub_access WHERE user_id=?").bind(account.id).all<{ hub: string }>()).results.map(row => row.hub);
    const user: SessionUser = { ...account, hubs: effectiveHubs(account.role, stored), mustChangePassword: must_change_password === 1, isPlayerApprover: is_player_approver === 1 };
    return { user, session: { id: session_id, expiresAt } };
  }
  async function throttle(key: string, limit: number) {
    const bucket = await tokenHash(`${key}:${Math.floor(now() / 900)}`);
    const row = await database.prepare("INSERT INTO auth_rate_limits(bucket,attempts,expires_at) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 RETURNING attempts").bind(bucket, now() + 900).first<{ attempts: number }>();
    if ((row?.attempts ?? limit + 1) > limit) throw new Response(JSON.stringify({ error: "Too many attempts. Try again later." }), { status: 429, headers: { "content-type": "application/json", "retry-after": "900" } });
    await database.prepare("DELETE FROM auth_rate_limits WHERE expires_at<?").bind(now()).run();
  }
  async function requestPasswordReset({ body }: { body: { email: string; redirectTo?: string } }) {
    if (!deliverMail) throw new Response(JSON.stringify({ error: "Email delivery is unavailable." }), { status: 503, headers: { "content-type": "application/json" } });
    const account = await database.prepare("SELECT id,email,status FROM account WHERE email=? COLLATE NOCASE").bind(body.email.trim().toLowerCase()).first<{ id: string; email: string; status: string }>();
    if (!account || account.status === "disabled") return { status: true };
    const kind = account.status === "invited" ? "invite" : "reset";
    if (kind === "invite") {
      const invitation = await database.prepare("SELECT id FROM invitations WHERE user_id=? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>CURRENT_TIMESTAMP").bind(account.id).first();
      if (!invitation) return { status: true };
    }
    // No redirects supplied by a caller are used in email links.
    const token = randomToken();
    const target = new URL(kind === "invite" ? "/accept-invite" : "/reset-password", config.APP_URL);
    target.searchParams.set("token", token);
    await database.batch([
      database.prepare("DELETE FROM auth_tokens WHERE account_id=? AND kind=?").bind(account.id, kind),
      database.prepare("INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,created_at) VALUES (?,?,?,?,?)").bind(await tokenHash(token), account.id, kind, now() + (kind === "invite" ? STAFF_INVITE_SECONDS : STAFF_RESET_SECONDS), now()),
    ]);
    await deliverMail({ to: account.email, ...staffAuthMail({ kind, link: target.href }) });
    return { status: true };
  }
  /** Admin-only. The account starts with the default password and must change it at first sign-in; no email is needed. */
  async function createUser({ headers, body }: { headers: Headers; body: { email: string; name: string; role: string; data?: { status?: string } } }) {
    const current = await getSession({ headers });
    if (current?.user.role !== "admin") throw new Response("Forbidden", { status: 403 });
    if (!(MANAGED_ROLES as readonly string[]).includes(body.role)) throw new Error("Invalid role.");
    const id = crypto.randomUUID();
    await database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,0,?,'invited',?,0,1)").bind(id, body.name, body.email.trim().toLowerCase(), body.role, await hashPassword(DEFAULT_PASSWORD)).run();
    return { user: { id } };
  }
  async function handler(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname.replace(/\/$/, "");
    try {
      if (request.method === "GET" && path === "/api/auth/get-session") return Response.json(await getSession({ headers: request.headers }));
      if (request.method !== "POST") return new Response("Not found", { status: 404 });
      requireSameOrigin(request);
      if (path === "/api/auth/sign-out") {
        const current = await getSession({ headers: request.headers });
        if (current) await database.prepare("DELETE FROM session WHERE id=?").bind(current.session.id).run();
        return Response.json({ success: true }, { headers: { "set-cookie": cookie("", 0) } });
      }
      let body: Record<string, unknown>;
      try {
        const parsed = await request.json();
        body = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
      } catch (error) {
        if (path === "/api/auth/sign-in/email") await recordSignIn(database, request, null, "failure", config.cf);
        throw error;
      }
      const ip = request.headers.get("cf-connecting-ip") || "local";
      if (path === "/api/auth/sign-in/email") {
        let account: Credentials | null = null, success = false;
        try {
          const email = typeof body.email === "string" && body.email.length <= 254 ? body.email.trim().toLowerCase() : "";
          if (email) account = await database.prepare("SELECT id,email,name,role,status,emailVerified,password_hash,password_reset_required,must_change_password FROM account WHERE email=? COLLATE NOCASE").bind(email).first<Credentials>();
          await throttle(`login-ip:${ip}`, 100);
          if (email) await throttle(`login-email:${email}`, 10);
          if (!email || typeof body.password !== "string" || body.password.length > 256) return Response.json({ error: "Invalid email or password" }, { status: 401 });
          const valid = await verifyPassword(body.password, account?.password_hash ?? null);
          const activeOk = account?.status === "active" && !!account.emailVerified && !account.password_reset_required;
          const invitedOk = account?.status === "invited" && account.must_change_password === 1 && !!(await database.prepare(`SELECT 1 FROM account a WHERE a.id=? AND ${invitationOpen("a")}`).bind(account.id).first());
          if (!valid || !account || !(activeOk || invitedOk)) return Response.json({ error: "Invalid email or password" }, { status: 401 });
          const token = randomToken();
          await database.prepare("INSERT INTO session(id,expiresAt,token,userId) VALUES (?,?,?,?)").bind(crypto.randomUUID(), new Date((now() + 7 * DAY) * 1000).toISOString(), await tokenHash(token), account.id).run();
          success = true;
          return Response.json({ success: true }, { headers: { "set-cookie": cookie(token, 7 * DAY) } });
        } finally { await recordSignIn(database, request, account?.id ?? null, success ? "success" : "failure", config.cf); }
      }
      if (path === "/api/auth/change-password" || path === "/api/auth/settings/change-password") {
        const settingsChange = path === "/api/auth/settings/change-password";
        const current = await getSession({ headers: request.headers });
        if (!current) return Response.json({ error: "Sign in required." }, { status: 401 });
        if (settingsChange && (current.user.status !== "active" || current.user.mustChangePassword)) return Response.json({ error: "Complete your first password change before using Settings." }, { status: 403 });
        await throttle(`change-password:${current.user.id}`, 10);
        if (typeof body.newPassword !== "string" || body.newPassword.length < 8 || body.newPassword.length > 256) return Response.json({ error: "Use a new password of at least 8 characters." }, { status: 400 });
        if (settingsChange && (typeof body.confirmPassword !== "string" || body.confirmPassword !== body.newPassword)) return Response.json({ error: "The new passwords do not match." }, { status: 400 });
        // Settings accepts the authenticated session; the existing change flow still verifies the current password.
        if (!settingsChange && !current.user.mustChangePassword) {
          const stored = await database.prepare("SELECT password_hash FROM account WHERE id=?").bind(current.user.id).first<{ password_hash: string | null }>();
          if (typeof body.currentPassword !== "string" || body.currentPassword.length > 256 || !(await verifyPassword(body.currentPassword, stored?.password_hash ?? null))) return Response.json({ error: "Current password is incorrect." }, { status: 401 });
          if (body.newPassword === body.currentPassword) return Response.json({ error: "Choose a password different from the current one." }, { status: 400 });
        }
        if (body.newPassword === DEFAULT_PASSWORD) return Response.json({ error: "Choose a password different from the default." }, { status: 400 });
        const hash = await hashPassword(body.newPassword);
        await database.batch([
          database.prepare("UPDATE account SET password_hash=?,must_change_password=0,password_reset_required=0,status='active',emailVerified=1,updatedAt=CURRENT_TIMESTAMP WHERE id=?").bind(hash, current.user.id),
          database.prepare("UPDATE invitations SET accepted_at=CURRENT_TIMESTAMP WHERE user_id=? AND accepted_at IS NULL AND revoked_at IS NULL").bind(current.user.id),
          database.prepare("DELETE FROM session WHERE userId=? AND id<>?").bind(current.user.id, current.session.id),
        ]);
        return Response.json({ success: true });
      }
      if (path === "/api/auth/request-password-reset") {
        if (typeof body.email !== "string" || body.email.length > 254) return Response.json({ status: true });
        await throttle(`reset-ip:${ip}`, 20); await throttle(`reset-email:${body.email.toLowerCase()}`, 5);
        try { await requestPasswordReset({ body: { email: body.email } }); } catch (error) {
          if (error instanceof Response) throw error;
          // The public response must not reveal account existence or mail availability.
          console.error("Authentication email delivery failed.");
        }
        return Response.json({ status: true });
      }
      if (path === "/api/auth/reset-password") {
        await throttle(`reset-confirm:${ip}`, 20);
        if (typeof body.token !== "string" || !/^[a-f0-9]{64}$/.test(body.token) || typeof body.newPassword !== "string" || body.newPassword.length < 8 || body.newPassword.length > 256) return Response.json({ error: "Invalid password or reset link" }, { status: 400 });
        const digest = await tokenHash(body.token);
        const token = await database.prepare("SELECT t.account_id,t.kind,a.status,a.role FROM auth_tokens t JOIN account a ON a.id=t.account_id WHERE t.token_hash=? AND t.claim IS NULL AND t.expires_at>? AND a.status<>'disabled'").bind(digest, now()).first<{ account_id: string; kind: string; status: string; role: string }>();
        if (!token) return Response.json({ error: "Invalid or expired link" }, { status: 400 });
        if (token.status === "invited" && token.kind !== "invite") return Response.json({ error: "Invitation required" }, { status: 400 });
        const password = await hashPassword(body.newPassword), claim = randomToken();
        const results = await database.batch([
          database.prepare("UPDATE auth_tokens SET claim=? WHERE token_hash=? AND claim IS NULL AND expires_at>? AND EXISTS (SELECT 1 FROM account WHERE id=account_id AND status<>'disabled') AND (kind='reset' OR EXISTS (SELECT 1 FROM invitations WHERE user_id=account_id AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>CURRENT_TIMESTAMP))").bind(claim, digest, now()),
          database.prepare("UPDATE account SET password_hash=?,password_reset_required=0,status='active',emailVerified=1,updatedAt=CURRENT_TIMESTAMP WHERE id=? AND EXISTS (SELECT 1 FROM auth_tokens WHERE token_hash=? AND claim=?)").bind(password, token.account_id, digest, claim),
          database.prepare("DELETE FROM session WHERE userId=? AND EXISTS (SELECT 1 FROM auth_tokens WHERE token_hash=? AND claim=?)").bind(token.account_id, digest, claim),
          database.prepare("UPDATE invitations SET accepted_at=CURRENT_TIMESTAMP WHERE user_id=? AND accepted_at IS NULL AND revoked_at IS NULL AND EXISTS (SELECT 1 FROM auth_tokens WHERE token_hash=? AND claim=?)").bind(token.account_id, digest, claim),
        ]);
        if (results[0].meta.changes !== 1) return Response.json({ error: "Invalid or expired link" }, { status: 400 });
        // A player who accepts the activation link is signed in and sent to the player page (plan 0059). Everyone else signs in with the new password, as before.
        if (token.kind === "invite" && token.role === "player") {
          const session = randomToken();
          await database.prepare("INSERT INTO session(id,expiresAt,token,userId) VALUES (?,?,?,?)").bind(crypto.randomUUID(), new Date((now() + 7 * DAY) * 1000).toISOString(), await tokenHash(session), token.account_id).run();
          return Response.json({ status: true, redirectTo: "/player" }, { headers: { "set-cookie": cookie(session, 7 * DAY) } });
        }
        return Response.json({ status: true }, { headers: { "set-cookie": cookie("", 0) } });
      }
      return new Response("Not found", { status: 404 });
    } catch (error) {
      if (error instanceof Response) return error;
      return Response.json({ error: "Unable to complete authentication" }, { status: 400 });
    }
  }
  return { handler, api: { emailDeliveryAvailable: !!deliverMail, getSession, requestPasswordReset, createUser } };
}
