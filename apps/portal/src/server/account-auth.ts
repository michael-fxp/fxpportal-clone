import { serializeSignedCookie } from "better-call";
import { hashPassword, randomToken, tokenHash, verifyPassword } from "./password";
import { DASH_BLOCKED_PATHS, dashEnabled } from "./better-auth-dash";
import { accountIdFor, createLibrary, INVALID_SIGN_IN, isMissingSecret, librarySecret, SECRET_NAME } from "./better-auth";
import type { Library } from "./better-auth";
import { setPasswordStatement, storedPassword } from "./credentials";
import { hasSessionCookie } from "./session-cookie";
import { requireSameOrigin } from "./security";
import { recordSignIn } from "./sign-in-sessions";
import type { SignInCfMetadata } from "./sign-in-sessions";
import { defaultPassword, defaultPasswordIfSet } from "./default-password";
import { effectiveHubs, MANAGED_ROLES } from "../lib/hubs";
import { STAFF_INVITE_SECONDS, STAFF_RESET_SECONDS, staffAuthMail } from "../lib/staff-auth-mail";
import type { HubKey } from "../lib/hubs";
import { stagingEmailAllowed, STAGING_EMAIL_MESSAGE } from "../lib/mail-guard";
import type { AppEnvironment } from "../lib/version";
import { NEW_LINK_ANSWER } from "../lib/login-link";
import { can } from "../lib/permissions";
import { PARENT_NOT_CONNECTED, PRIVACY_TICK_REFUSED } from "../lib/privacy";
import { setPasswordConsentStatement } from "./privacy-consent";

export type Account = { id: string; email: string; name: string; role: string; status: string; emailVerified: number };
export type SessionUser = Account & { hubs: HubKey[]; mustChangePassword: boolean; isPlayerApprover: boolean };
/** The cookie of the custom sessions this replaced (plan 0081): ignored, and expired on the next sign-in or sign-out. */
const OLD_COOKIE = "fxp_session";
const now = () => Math.floor(Date.now() / 1000);
const publicColumns = "a.id,a.email,a.name,a.role,a.status,a.emailVerified,a.must_change_password,a.is_player_approver";
/** A pending invitation: not accepted, not revoked, not expired. */
const invitationOpen = (alias: string) => `EXISTS (SELECT 1 FROM invitations i WHERE i.user_id=${alias}.id AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>CURRENT_TIMESTAMP)`;
/** Accounts that may hold a session: active ones, or invited ones still on their default password (they can only change it). */
const sessionAllowed = `((a.status='active' AND a.emailVerified=1) OR (a.status='invited' AND a.must_change_password=1 AND ${invitationOpen("a")}))`;
/** Who may start a session at sign-in: the rule above, and no reset pending. */
const signInAllowed = `(${sessionAllowed} AND (a.status<>'active' OR a.password_reset_required=0))`;
type MailMessage = { to: string; subject: string; html: string; text: string };
/**
 * `loginLink` (plan 0109, one invitation policy): sends a new-flow player's or parent's set-password link (`sendLoginLink`). It answers "legacy" for any other account, which then keeps
 * today's behaviour. Without it every account keeps today's behaviour.
 */
export type LoginLinkSender = (accountId: string, reason: "new_link" | "forgot_password") => Promise<string>;
/**
 * `launchForgot` (issue #478): Forgot password or Send me a new link for an imported player login that has not launched yet. True when it handled the request (the /launch email,
 * or nothing while the launch switch is off); false keeps today's behaviour.
 */
export type LaunchForgot = (accountId: string, reason: "new_link" | "forgot_password") => Promise<boolean>;
/**
 * `resetMailer`: the mailer of the password reset email to an active account. Loaded on use only. Never used for a staff invitation: only `deliverMail` sends that, and the portal passes
 * none (issue #337 keeps those off).
 */
export type ResetMailer = () => Promise<((message: MailMessage) => Promise<void>) | undefined>;
export type AccountAuthConfig = { APP_URL: string; BUSINESS_TIME_ZONE?: string; cf?: SignInCfMetadata; BETTER_AUTH_SECRET?: string; BETTER_AUTH_API_KEY?: string; BETTER_AUTH_SENTINEL?: string; environment?: AppEnvironment; background?: (work: Promise<unknown>) => void; loginLink?: LoginLinkSender; launchForgot?: LaunchForgot; resetMailer?: ResetMailer };
export { NEW_LINK_ANSWER };
/** A path under the plugin's prefix, with nothing unusual in it. Anything else under /api/auth is not known here, so it is a 404. */
/** Sentinel's identification and proof-of-work headers, both spellings (@better-auth/infra 0.4.27). */
const SENTINEL_CLIENT_HEADERS = ["x-request-id", "x-visitor-id", "x-pow-solution", "x-sentinel-request-id", "x-sentinel-visitor-id", "x-sentinel-pow-solution"];
const DASH_PATH = /^\/api\/auth(\/dash\/[a-z0-9-]+(?:\/[a-z0-9-]+)*)$/;
export function createAccountAuth(database: D1Database, config: AccountAuthConfig, deliverMail?: (message: MailMessage) => Promise<void>) {
  const environment = config.environment ?? "local";
  let built: Promise<Library> | undefined, privateBuilt: Promise<Library> | undefined;
  /** Built on first use: most callers of getAuth() on a page load with no session never need it. */
  const buildLibrary = (privateIdentity: boolean) => createLibrary({
    database, baseURL: config.APP_URL, secret: config.BETTER_AUTH_SECRET, environment,
    dashKey: privateIdentity ? undefined : config.BETTER_AUTH_API_KEY,
    sentinel: privateIdentity ? undefined : config.BETTER_AUTH_SENTINEL,
    cf: config.cf, background: config.background, throttle,
    mayStartSession: async userId => !!(await database.prepare(`SELECT 1 FROM account a WHERE a.id=? AND ${signInAllowed}`).bind(userId).first()),
  });
  // Real staging identities can sign in without sending their login data to the staging-only dashboard/Sentinel plugins.
  const library = (privateIdentity = false) => privateIdentity ? privateBuilt ??= buildLibrary(true) : built ??= buildLibrary(false);
  const expiredOldCookie = `${OLD_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${new URL(config.APP_URL).protocol === "https:" ? "; Secure" : ""}`;
  async function getSession({ headers }: { headers: Headers }) {
    if (!hasSessionCookie(headers)) return null;
    // The library checks the cookie's signature and the session's expiry. The rule for who may hold a session stays here, one SQL rule, on every request. Its token never leaves this function.
    const found = await (await library()).api.getSession({ headers });
    if (!found) return null;
    const record = await database.prepare(`SELECT ${publicColumns},s.id session_id,s.expiresAt FROM session s JOIN account a ON a.id=s.userId WHERE s.id=? AND ${sessionAllowed}`).bind(found.session.id).first<Account & { must_change_password: number; is_player_approver: number; session_id: string; expiresAt: string }>();
    if (!record) return null;
    const { session_id, expiresAt, must_change_password, is_player_approver, ...account } = record;
    const stored = (await database.prepare("SELECT hub FROM user_hub_access WHERE user_id=?").bind(account.id).all<{ hub: string }>()).results.map(row => row.hub);
    const user: SessionUser = { ...account, hubs: effectiveHubs(account.role, stored), mustChangePassword: must_change_password === 1, isPlayerApprover: is_player_approver === 1 };
    return { user, session: { id: session_id, expiresAt } };
  }
  /** Sends a session for this account through the library and answers with its signed cookie (a player who has just accepted an activation link). */
  async function sessionCookie(userId: string) {
    const context = await (await library()).$context;
    const session = await context.internalAdapter.createSession(userId);
    if (!session) throw new Error("Session was not created.");
    const { name, attributes } = context.authCookies.sessionToken;
    return serializeSignedCookie(name, session.token, context.secret, { ...attributes, maxAge: context.sessionConfig.expiresIn }) as Promise<string>;
  }
  /** The browser's old session ended with the password change that just happened. */
  async function clearedSessionCookie() {
    const { name, attributes } = (await (await library()).$context).authCookies.sessionToken;
    return `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${attributes.secure ? "; Secure" : ""}`;
  }
  /** The library's answer, plus the expired old cookie when the browser still sent one. */
  function withOldCookieExpired(request: Request, response: Response) {
    if (!request.headers.get("cookie")?.includes(`${OLD_COOKIE}=`)) return response;
    const headers = new Headers(response.headers);
    headers.append("set-cookie", expiredOldCookie);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  async function throttle(key: string, limit: number) {
    const bucket = await tokenHash(`${key}:${Math.floor(now() / 900)}`);
    const row = await database.prepare("INSERT INTO auth_rate_limits(bucket,attempts,expires_at) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 RETURNING attempts").bind(bucket, now() + 900).first<{ attempts: number }>();
    if ((row?.attempts ?? limit + 1) > limit) throw new Response(JSON.stringify({ error: "Too many attempts. Try again later." }), { status: 429, headers: { "content-type": "application/json", "retry-after": "900" } });
    await database.prepare("DELETE FROM auth_rate_limits WHERE expires_at<?").bind(now()).run();
  }
  async function requestPasswordReset({ body, reason = "forgot_password" }: { body: { email: string; redirectTo?: string }; reason?: "new_link" | "forgot_password" }) {
    const account = await database.prepare("SELECT id,email,status FROM account WHERE email=? COLLATE NOCASE").bind(body.email.trim().toLowerCase()).first<{ id: string; email: string; status: string }>();
    if (!account || account.status === "disabled") return { status: true };
    // Plan 0109: an invited new-flow player or parent gets a new 30-day set-password link through the one policy (cooldown, lock, stored link), never the 7-day staff token.
    if (account.status === "invited" && config.loginLink && await config.loginLink(account.id, reason) !== "legacy") return { status: true };
    // Issue #478: an imported player who has not launched is pointed to /launch (switch on) or sent nothing (switch off), never the staff invite link.
    if (account.status === "invited" && config.launchForgot && await config.launchForgot(account.id, reason)) return { status: true };
    const kind = account.status === "invited" ? "invite" : "reset";
    const send = deliverMail ?? (kind === "reset" ? await config.resetMailer?.() : undefined);
    // Staff invitations are not emailed: the answer of an unknown email, or a 503 here would show who has an open invitation.
    if (!send && kind === "invite" && config.resetMailer) return { status: true };
    if (!send) {
      console.error("Authentication email is not configured.");
      throw new Response(JSON.stringify({ error: "Email delivery is unavailable." }), { status: 503, headers: { "content-type": "application/json" } });
    }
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
    const sent = send({ to: account.email, ...staffAuthMail({ kind, link: target.href }) });
    // A reset is asked for in public: waiting for the mail service would make the answer slower only for an email that has an account.
    if (kind === "reset" && config.background) config.background(sent.catch(() => console.error("Authentication email delivery failed.")));
    else await sent;
    return { status: true };
  }
  /** Admin-only. The account starts with the default password and must change it at first sign-in; no email is needed. */
  async function createUser({ headers, body }: { headers: Headers; body: { email: string; name: string; role: string; data?: { status?: string } } }) {
    const current = await getSession({ headers });
    if (!current || !can(current.user, "users.manage")) throw new Response("Forbidden", { status: 403 });
    if (!(MANAGED_ROLES as readonly string[]).includes(body.role)) throw new Error("Invalid role.");
    if (!stagingEmailAllowed(environment, body.email)) throw new Error(STAGING_EMAIL_MESSAGE);
    const id = crypto.randomUUID(), password = defaultPassword();
    await database.batch([
      database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,password_reset_required,must_change_password) VALUES (?,?,?,0,?,'invited',0,1)").bind(id, body.name, body.email.trim().toLowerCase(), body.role),
      setPasswordStatement(database, id, await hashPassword(password)),
    ]);
    return { user: { id } };
  }
  /** No secret to sign sessions with: loud, never a 400 and never a value in the log (plan 0081, retro round 1). */
  const secretMissing = () => {
    console.error(`Authentication is unavailable: ${SECRET_NAME} is not set.`);
    return Response.json({ error: "Authentication is unavailable." }, { status: 503 });
  };
  /**
   * The form gets exactly one of three answers (plan 0082, Decision 5): success, the portal's own 429 throttle, or the one 401. Anything else, such as a plugin's refusal thrown before the
   * portal's answer could run, becomes the 401 with its sign-in history row. Only the status is logged.
   */
  async function oneAnswer(request: Request, email: string, answer: Response) {
    if (answer.status === 200 || answer.status === 401 || answer.status === 429) return answer;
    console.warn(`Sign-in answered ${answer.status} by the library; sent as the one 401.`);
    await recordSignIn(database, request, await accountIdFor(database, email), "failure", config.cf);
    const headers = new Headers({ "content-type": "application/json" });
    for (const line of answer.headers.getSetCookie()) if (!line.includes("session_token=")) headers.append("set-cookie", line);
    return new Response(JSON.stringify({ error: INVALID_SIGN_IN }), { status: 401, headers });
  }
  async function handler(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname.replace(/\/$/, "");
    try { librarySecret(environment, config.BETTER_AUTH_SECRET); } catch (error) { if (isMissingSecret(error)) return secretMissing(); throw error; }
    try {
      // Answered here, never by the library: its own get-session would return the raw token and skip the rule above.
      if (request.method === "GET" && path === "/api/auth/get-session") return Response.json(await getSession({ headers: request.headers }));
      // The plugin's routes alone skip the same-origin check: the vendor's calls carry a foreign or no Origin, and their gate is a vendor-signed JWT. They exist only when the plugin may run.
      const dashPath = DASH_PATH.exec(path)?.[1];
      if (dashPath && !DASH_BLOCKED_PATHS.includes(dashPath) && dashEnabled({ appEnv: environment, key: config.BETTER_AUTH_API_KEY })) return await (await library()).handler(request);
      if (request.method !== "POST") return new Response("Not found", { status: 404 });
      requireSameOrigin(request);
      if (path === "/api/auth/sign-out") {
        // The sign-out button posts JSON; the library refuses other media types with a 415, and an empty body has nothing the library needs.
        const headers = new Headers(request.headers); headers.set("content-type", "application/json"); headers.delete("content-length");
        return withOldCookieExpired(request, await (await library()).handler(new Request(request.url, { method: "POST", headers, body: "{}" })));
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
        const email = typeof body.email === "string" && body.email.length <= 254 ? body.email.trim().toLowerCase() : "";
        // Invalid email addresses receive the same answer as a wrong password.
        if (!stagingEmailAllowed(environment, email)) {
          await throttle(`login-ip:${ip}`, 100);
          await recordSignIn(database, request, null, "failure", config.cf);
          return Response.json({ error: INVALID_SIGN_IN }, { status: 401 });
        }
        // Only these two fields go on: the library's callbackURL and rememberMe do not exist here. Throttles, checks and sign-in history are its hooks (better-auth.ts).
        // There is no Sentinel browser client, so identification headers can only be made up: dropped, so a caller cannot make the Worker look them up at the vendor (plan 0082).
        const headers = new Headers(request.headers); headers.set("content-type", "application/json"); headers.delete("content-length");
        for (const name of SENTINEL_CLIENT_HEADERS) headers.delete(name);
        const privateIdentity = environment === "staging" && !/@example\.test$/i.test(email);
        const answer = await (await library(privateIdentity)).handler(new Request(request.url, { method: "POST", headers, body: JSON.stringify({ email, password: body.password }) }));
        return withOldCookieExpired(request, await oneAnswer(request, email, answer));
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
          if (typeof body.currentPassword !== "string" || body.currentPassword.length > 256 || !(await verifyPassword(body.currentPassword, await storedPassword(database, current.user.id)))) return Response.json({ error: "Current password is incorrect." }, { status: 401 });
          if (body.newPassword === body.currentPassword) return Response.json({ error: "Choose a password different from the current one." }, { status: 400 });
        }
        if (body.newPassword === defaultPasswordIfSet()) return Response.json({ error: "Choose a password different from the default." }, { status: 400 });
        const hash = await hashPassword(body.newPassword);
        await database.batch([
          database.prepare("UPDATE account SET must_change_password=0,password_reset_required=0,status='active',emailVerified=1,updatedAt=CURRENT_TIMESTAMP WHERE id=?").bind(current.user.id),
          setPasswordStatement(database, current.user.id, hash),
          database.prepare("UPDATE invitations SET accepted_at=CURRENT_TIMESTAMP WHERE user_id=? AND accepted_at IS NULL AND revoked_at IS NULL").bind(current.user.id),
          database.prepare("DELETE FROM session WHERE userId=? AND id<>?").bind(current.user.id, current.session.id),
        ]);
        return Response.json({ success: true });
      }
      if (path === "/api/auth/new-link") {
        // Plan 0109, Gap 3: "Send me a new link". The email is normalised before the throttles (5 per email, 20 per IP, per 15 minutes); past them a 429. Every other case gets the
        // one answer: unknown, active (the normal reset email), invited (a new link), ineligible, cooled down, locked, or a failed send.
        const email = typeof body.email === "string" && body.email.length <= 254 ? body.email.trim().toLowerCase() : "";
        await throttle(`new-link-ip:${ip}`, 20); await throttle(`new-link-email:${email}`, 5);
        if (stagingEmailAllowed(environment, email)) {
          try { await requestPasswordReset({ body: { email }, reason: "new_link" }); } catch { console.error("Authentication email delivery failed."); }
        }
        return Response.json({ status: true, message: NEW_LINK_ANSWER });
      }
      if (path === "/api/auth/request-password-reset") {
        if (typeof body.email !== "string" || body.email.length > 254) return Response.json({ status: true });
        await throttle(`reset-ip:${ip}`, 20); await throttle(`reset-email:${body.email.trim().toLowerCase()}`, 5);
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
        // Issue #791: a new player's or parent's link needs the Privacy Policy tick this link asks for. Refused before anything is written, so the link still works. Loaded on use only.
        const { requiredTick } = await import("./set-password-consent");
        const required = await requiredTick(database, token, Date.now(), config.BUSINESS_TIME_ZONE);
        if (required === "not_connected") return Response.json(PARENT_NOT_CONNECTED, { status: 400 });
        if (required && body.privacyTick !== required.tick) return Response.json(PRIVACY_TICK_REFUSED, { status: 400 });
        const password = await hashPassword(body.newPassword), claim = randomToken(), consentAt = new Date().toISOString();
        const results = await database.batch([
          database.prepare("UPDATE auth_tokens SET claim=? WHERE token_hash=? AND claim IS NULL AND expires_at>? AND EXISTS (SELECT 1 FROM account WHERE id=account_id AND status<>'disabled') AND (kind='reset' OR EXISTS (SELECT 1 FROM invitations WHERE user_id=account_id AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>CURRENT_TIMESTAMP))").bind(claim, digest, now()),
          database.prepare("UPDATE account SET password_reset_required=0,status='active',emailVerified=1,updatedAt=CURRENT_TIMESTAMP WHERE id=? AND EXISTS (SELECT 1 FROM auth_tokens WHERE token_hash=? AND claim=?)").bind(token.account_id, digest, claim),
          setPasswordStatement(database, token.account_id, password, { sql: "EXISTS (SELECT 1 FROM auth_tokens WHERE token_hash=? AND claim=?)", values: [digest, claim] }),
          database.prepare("DELETE FROM session WHERE userId=? AND EXISTS (SELECT 1 FROM auth_tokens WHERE token_hash=? AND claim=?)").bind(token.account_id, digest, claim),
          database.prepare("UPDATE invitations SET accepted_at=CURRENT_TIMESTAMP WHERE user_id=? AND accepted_at IS NULL AND revoked_at IS NULL AND EXISTS (SELECT 1 FROM auth_tokens WHERE token_hash=? AND claim=?)").bind(token.account_id, digest, claim),
          ...(required?.playerIds ?? []).map(playerId => setPasswordConsentStatement(database, { at: consentAt, actorId: token.account_id, playerId, respondent: required!.tick === "player" ? "player" : "guardian",
            onlyIf: { sql: "EXISTS (SELECT 1 FROM auth_tokens WHERE token_hash=? AND claim=?)", binds: [digest, claim] } })),
        ]);
        if (results[0].meta.changes !== 1) return Response.json({ error: "Invalid or expired link" }, { status: 400 });
        // A player who accepts the activation link is signed in and sent to the player page (plan 0059). Everyone else signs in with the new password, as before.
        if (token.kind === "invite" && token.role === "player") {
          return Response.json({ status: true, redirectTo: "/player/home" }, { headers: { "set-cookie": await sessionCookie(token.account_id) } });
        }
        // Plan 0109: a parent's activation lands on their own page.
        if (token.kind === "invite" && token.role === "parent") {
          return Response.json({ status: true, redirectTo: "/parent" }, { headers: { "set-cookie": await sessionCookie(token.account_id) } });
        }
        // Issue #268: a placement partner's activation lands on their own page.
        if (token.kind === "invite" && token.role === "partner") {
          return Response.json({ status: true, redirectTo: "/partner" }, { headers: { "set-cookie": await sessionCookie(token.account_id) } });
        }
        return Response.json({ status: true }, { headers: { "set-cookie": await clearedSessionCookie() } });
      }
      return new Response("Not found", { status: 404 });
    } catch (error) {
      if (error instanceof Response) return error;
      if (isMissingSecret(error)) return secretMissing();
      return Response.json({ error: "Unable to complete authentication" }, { status: 400 });
    }
  }
  /**
   * Plan 0109: a parent session reaches only the authentication routes (above, through the inner `getSession`) and what passes `allowParent`. Every other caller of `api.getSession`
   * (every staff and admin page and API) sees no session for a parent, so they refuse it. Issue #605: the Player Portal's one boundary (`server/portal-context.ts`) passes `allowParent`
   * and acts for the linked child, so /parent, the (app) layout, `/player/*` and `/api/player/*` see a guardian.
   * Issue #268: a partner session works the same way with `allowPartner`, passed only by /partner, the partner APIs and the (app) layout (which sends a partner to /partner).
   * The two flags are separate, so a route that lets a parent in still sees no session for a partner.
   * An account that must still change its password (an invited one on the default password, or one an admin reset to it) holds a session only to reach /change-password:
   * every caller sees no session for it unless it passes `allowPasswordChange` (the `(app)` gates, which send it to /change-password, and that page). The authentication
   * routes above (change-password, sign-out) use the inner `getSession`.
   */
  const apiSession = async (input: { headers: Headers; allowParent?: boolean; allowPartner?: boolean; allowPasswordChange?: boolean }) => {
    const found = await getSession(input);
    if (!found) return null;
    if (found.user.mustChangePassword && !input.allowPasswordChange) return null;
    if (can(found.user, "parent.self") && !input.allowParent) return null;
    if (can(found.user, "partner.self") && !input.allowPartner) return null;
    return found;
  };
  /** Issue #478: /launch signs the player in through the same session start as /accept-invite (`sessionCookie`). */
  return { handler, api: { emailDeliveryAvailable: !!deliverMail, getSession: apiSession, requestPasswordReset, createUser, startSession: sessionCookie } };
}
