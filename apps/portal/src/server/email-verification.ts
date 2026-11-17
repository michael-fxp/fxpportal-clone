import { z } from "zod";
import { canOnboard } from "@/lib/hubs";
import { MailRefusedError, mailAllowed, mailRefusalMessage } from "@/lib/mail-guard";
import { EMAIL_CODE_MINUTES, emailCodeMail } from "@/lib/email-code-mail";
import type { AppEnvironment } from "@/lib/version";
import type { Mailer } from "./approval-notice";
import type { OnboardingActor } from "./onboarding";
import { digest, withinRateLimit } from "./onboarding";
import { requireSameOrigin } from "./security";

/**
 * Player email verification at sign-up (plan 0106). The Onboard Player form asks for a 6-digit code to be emailed to the player email (`POST /api/onboarding/email-code`), the closer types
 * the code the player reads out (`POST /api/onboarding/email-code/verify`) and gets a one-time token, and the save (`handleOnboarding`) refuses a registration whose token does not match a
 * verified row of the same actor and email. Only an HMAC of the code (key derived from BETTER_AUTH_SECRET with HKDF) and a SHA-256 of the token are stored. The code, the email and the token
 * are never logged. A local run sends no mail and answers the code to the sender, like the payment link.
 */
export const CODE_MINUTES = EMAIL_CODE_MINUTES, MAX_ATTEMPTS = 5, RESEND_SECONDS = 60, TOKEN_MINUTES = 60, KEEP_DAYS = 7;
export const SENDS_PER_EMAIL = 5, SENDS_PER_ACTOR = 30, VERIFIES_PER_ACTOR = 30;
export const PURPOSE = "onboarding";

export const MESSAGES = {
  wrong: (left: number) => `That code is not correct. ${left} ${left === 1 ? "try" : "tries"} left.`,
  tooMany: "Too many wrong codes. Send a new code.",
  expired: "This code has expired. Send a new code.",
  rateLimited: "Too many codes for this email. Try again later.",
  sendFailed: "The code could not be sent. Check the address and try again.",
  invalid: "This code is no longer valid. Send a new code.",
  required: "Verify the player's email first.",
} as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ID = /^[A-Za-z0-9-]{1,64}$/;
const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status: number, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
const iso = (ms: number) => new Date(ms).toISOString();
const hex = (bytes: ArrayBuffer | Uint8Array) => [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, "0")).join("");

/** A 6-digit code from the system random source, without modulo bias: values at or above the largest multiple of 1,000,000 are drawn again. */
export function generateCode(random: (array: Uint32Array) => Uint32Array = array => crypto.getRandomValues(array)): string {
  const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
  for (;;) {
    const [value] = random(new Uint32Array(1));
    if (value < limit) return String(value % 1_000_000).padStart(6, "0");
  }
}

/** The HMAC key for codes: HKDF-SHA256 of the auth secret with a fixed label, so this feature never uses the auth secret itself and needs no new secret. */
export async function codeKey(secret: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: new TextEncoder().encode("fxp-email-verification-v1") }, base, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign"]);
}

/** HMAC-SHA256(key, id || ":" || code), hex. */
export async function hashCode(key: CryptoKey, id: string, code: string): Promise<string> {
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}:${code}`)));
}

/** Constant-time comparison of two hex strings of the same length. */
export function sameHash(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index++) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}

/** A one-time token (32 random bytes, base64url). Only its SHA-256 is stored. */
export function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export const tokenHash = (token: string) => digest(`email-verification:${token}`);

/** `p***@example.com`: what the form shows after a send. */
export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  return `${local.slice(0, 1)}***@${domain ?? ""}`;
}

export type CodeDeps = {
  database: D1Database;
  environment: AppEnvironment;
  session: (request: Request) => Promise<OnboardingActor | null>;
  /** The secret the HMAC key is derived from (BETTER_AUTH_SECRET, or the local fallback). */
  secret: string;
  mailer?: Mailer;
  testRecipients: readonly string[];
  baseUrl: string;
  now?: () => number;
  newId?: () => string;
  code?: () => string;
};

/** The gate both routes share: same origin (403), an active session (401), an admin or closer past the first password change (403). */
async function gate(request: Request, deps: CodeDeps): Promise<Response | OnboardingActor> {
  try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
  const actor = await deps.session(request);
  if (!actor || actor.status !== "active") return json({ error: "Sign in required." }, 401);
  if (!canOnboard(actor.role) || actor.mustChangePassword) return json({ error: "Only admins and closers can onboard players." }, 403);
  return actor;
}

const sendBody = z.strictObject({ email: z.string().trim().max(254) });
const verifyBody = z.strictObject({ id: z.string().regex(ID), code: z.string().trim().regex(/^\d{6}$/) });

/** POST /api/onboarding/email-code `{ email }`: make a code, store its hash, email it. Answers `{ id, email, resendAfter, expiresAt }` (and `code` on a local run). */
export async function handleSendCode(request: Request, deps: CodeDeps): Promise<Response> {
  const now = (deps.now ?? Date.now)();
  try {
    const actor = await gate(request, deps);
    if (actor instanceof Response) return actor;
    const parsed = sendBody.safeParse(await request.json().catch(() => null));
    if (!parsed.success || !EMAIL.test(parsed.data.email)) return json({ error: "Enter a valid email address." }, 400);
    const email = parsed.data.email.toLowerCase(), local = deps.environment === "local";
    const allowed = mailAllowed(deps.environment, deps.testRecipients, email);
    if (!local) {
      if (!allowed) return json({ error: mailRefusalMessage(deps.environment) }, 422);
      if (!deps.mailer) { log("email_code_mail_unconfigured"); return json({ error: "Email is not set up, so the code cannot be sent. Ask the owner to set the sender address (RESEND_MAIL_FROM)." }, 503); }
    }
    // One code a minute per email, whoever asks.
    const last = await deps.database.prepare("SELECT created_at FROM email_verifications WHERE email = ? AND purpose = ? ORDER BY created_at DESC LIMIT 1").bind(email, PURPOSE).first<{ created_at: string }>();
    const wait = last ? Math.ceil((Date.parse(last.created_at) + RESEND_SECONDS * 1000 - now) / 1000) : 0;
    if (wait > 0) return json({ error: `Wait ${wait} seconds before you send a new code.`, retryAfter: wait }, 429, { "retry-after": String(wait) });
    if (!(await withinRateLimit(deps.database, actor.id, now, "email-code-actor", SENDS_PER_ACTOR)) || !(await withinRateLimit(deps.database, email, now, "email-code-email", SENDS_PER_EMAIL)))
      return json({ error: MESSAGES.rateLimited }, 429, { "retry-after": "3600" });

    const id = (deps.newId ?? (() => crypto.randomUUID()))(), code = (deps.code ?? generateCode)();
    const codeHash = await hashCode(await codeKey(deps.secret), id, code);
    const expiresAt = iso(now + CODE_MINUTES * 60_000);
    await deps.database.batch([
      deps.database.prepare("DELETE FROM email_verifications WHERE created_at < ?").bind(iso(now - KEEP_DAYS * 86_400_000)),
      // A new send ends the older open code for this email and actor.
      deps.database.prepare("UPDATE email_verifications SET expires_at = ? WHERE email = ? AND actor_user_id = ? AND purpose = ? AND verified_at IS NULL AND expires_at > ?").bind(iso(now), email, actor.id, PURPOSE, iso(now)),
      deps.database.prepare("INSERT INTO email_verifications(id,email,purpose,actor_user_id,code_hash,attempts,created_at,expires_at) VALUES (?,?,?,?,?,0,?,?)").bind(id, email, PURPOSE, actor.id, codeHash, iso(now), expiresAt),
    ]);
    const answer = { ok: true, id, email: maskEmail(email), resendAfter: RESEND_SECONDS, expiresAt };
    if (!deps.mailer || !allowed) { log("email_code_not_sent_local"); return json({ ...answer, code }, 200); } // only a local run gets here; the code is in the answer, never in a log
    try {
      await deps.mailer(emailCodeMail({ to: email, code, baseUrl: deps.baseUrl }));
    } catch (error) {
      await deps.database.prepare("DELETE FROM email_verifications WHERE id = ?").bind(id).run().catch(() => undefined);
      if (error instanceof MailRefusedError) return json({ error: mailRefusalMessage(deps.environment) }, 422);
      log("email_code_send_failed");
      return json({ error: MESSAGES.sendFailed }, 502);
    }
    return json(local ? { ...answer, code } : answer, 200);
  } catch {
    log("email_code_send_handler_failed");
    return json({ error: MESSAGES.sendFailed }, 500);
  }
}

type CodeRow = { id: string; email: string; code_hash: string; attempts: number; expires_at: string; verified_at: string | null };

/** POST /api/onboarding/email-code/verify `{ id, code }`: the same actor only. Answers `{ verified: true, token }` or a plain error. */
export async function handleVerifyCode(request: Request, deps: CodeDeps): Promise<Response> {
  const now = (deps.now ?? Date.now)();
  try {
    const actor = await gate(request, deps);
    if (actor instanceof Response) return actor;
    if (!(await withinRateLimit(deps.database, actor.id, now, "email-code-verify", VERIFIES_PER_ACTOR))) return json({ error: "Too many attempts. Try again later." }, 429, { "retry-after": "3600" });
    const parsed = verifyBody.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ error: "Enter the 6-digit code." }, 400);
    const { id, code } = parsed.data;
    const row = await deps.database.prepare("SELECT id, email, code_hash, attempts, expires_at, verified_at FROM email_verifications WHERE id = ? AND actor_user_id = ? AND purpose = ?").bind(id, actor.id, PURPOSE).first<CodeRow>();
    if (!row || row.verified_at) return json({ error: MESSAGES.invalid, reason: "invalid" }, 422);
    if (row.attempts >= MAX_ATTEMPTS) return json({ error: MESSAGES.tooMany, reason: "too_many" }, 422);
    if (Date.parse(row.expires_at) <= now) return json({ error: MESSAGES.expired, reason: "expired" }, 422);
    if (!sameHash(await hashCode(await codeKey(deps.secret), id, code), row.code_hash)) {
      const counted = await deps.database.prepare("UPDATE email_verifications SET attempts = attempts + 1 WHERE id = ? AND attempts < ? RETURNING attempts").bind(id, MAX_ATTEMPTS).first<{ attempts: number }>();
      const left = MAX_ATTEMPTS - (counted?.attempts ?? MAX_ATTEMPTS);
      return left > 0 ? json({ error: MESSAGES.wrong(left), reason: "wrong", triesLeft: left }, 422) : json({ error: MESSAGES.tooMany, reason: "too_many" }, 422);
    }
    const token = newToken();
    const done = await deps.database.prepare("UPDATE email_verifications SET verified_at = ?, token_hash = ? WHERE id = ? AND verified_at IS NULL AND attempts < ? AND expires_at > ? RETURNING id")
      .bind(iso(now), await tokenHash(token), id, MAX_ATTEMPTS, iso(now)).first();
    if (!done) return json({ error: MESSAGES.invalid, reason: "invalid" }, 422);
    return json({ verified: true, token }, 200);
  } catch {
    log("email_code_verify_handler_failed");
    return json({ error: "The code could not be checked. Try again." }, 500);
  }
}

/** The verified row a save may use: the token's, of this actor and this email, verified less than an hour ago and not used. Null otherwise. */
export async function findVerification(database: D1Database, input: { token: string; actorId: string; email: string; now: number }): Promise<{ id: string; verifiedAt: string } | null> {
  if (!input.token || input.token.length > 128) return null;
  return database.prepare(`SELECT id, verified_at AS verifiedAt FROM email_verifications WHERE token_hash = ? AND actor_user_id = ? AND email = ? AND purpose = ? AND verified_at IS NOT NULL AND verified_at > ? AND used_at IS NULL`)
    .bind(await tokenHash(input.token), input.actorId, input.email.trim().toLowerCase(), PURPOSE, iso(input.now - TOKEN_MINUTES * 60_000)).first<{ id: string; verifiedAt: string }>();
}
