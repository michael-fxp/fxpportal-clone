import {
  CHECKS_PER_IP_PER_HOUR, CODE_TTL_SECONDS, EXPIRED_ANSWER, HANDOFF_ANSWER, HANDOFF_TTL_SECONDS, LAUNCH_SETTING, LAUNCH_STATUSES, LOCKED_ANSWER, MAX_ATTEMPTS, OPENS_SOON_ANSWER,
  PASSWORD_MAX, PASSWORD_MIN, RESEND_COOLDOWN_SECONDS, SENDS_PER_EMAIL_PER_DAY, SENDS_PER_EMAIL_PER_HOUR, SENDS_PER_IP_PER_HOUR, SENT_ANSWER, TOO_MANY_CODES_ANSWER, clearedHandoffCookie,
  codeOf, handoffCookie, handoffFrom, launchModeOf, newCode, sameDigest, wrongAnswer,
} from "@/lib/launch";
import type { LaunchMode } from "@/lib/launch";
import { newFlowContactSql } from "@/lib/player-stage";
import { launchActiveMail, launchCodeMail, useLaunchMail } from "@/lib/launch-mail";
import type { AppEnvironment } from "@/lib/version";
import type { Mailer } from "./approval-notice";
import { setPasswordStatement } from "./credentials";
import { defaultPasswordIfSet } from "./default-password";
import { hashPassword, randomToken } from "./password";
import { requireSameOrigin } from "./security";

/**
 * Issue #478: /launch. An existing player imported from GHL (a password-less `invited` login linked in `player_account_contacts`, any player status, no new-flow registration)
 * activates it in three calls: Send code (a 6-digit code by email), Verify (a 15-minute single-use handoff token in an HttpOnly cookie) and Set password (the password, the account
 * active, open invite links revoked, `launch_completed`, signed in to /player/home through the same session start as /accept-invite).
 *
 * Security: only HMAC-SHA-256 digests (keyed from BETTER_AUTH_SECRET) of codes, handoff tokens and rate-limit keys are stored; codes are compared in constant time; every guess first
 * claims one of the 5 attempts in one statement, so parallel guesses can never spend more than 5; every POST is same-origin; Send code answers the same for every email and does its work
 * after the answer; every route refuses while the switch is off; an account with a password can never get a code or set one here. Logs carry event names only: never a code, an
 * email, a token or an IP.
 */
export type LaunchDeps = {
  database: D1Database;
  /** BETTER_AUTH_SECRET (or the local fallback): the HMAC key material. */
  secret: string;
  mailer: Mailer | undefined;
  environment: AppEnvironment;
  /** APP_URL: the links in the emails. */
  baseUrl: string;
  now?: () => number;
  /** Runs work after the answer (ctx.waitUntil); without it the work is awaited (tests). */
  background?: (work: Promise<unknown>) => void;
  /** The local-only test hook: a fixed code (LAUNCH_TEST_CODE) for the E2E test. Ignored outside a local run. */
  testCode?: string;
  /** The signed session cookie for an account (account-auth's `startSession`, the one /accept-invite uses). */
  startSession: (accountId: string) => Promise<string>;
};

const log = (event: string, detail: Record<string, number> = {}) => console.error(JSON.stringify({ event, ...detail }));
const json = (body: Record<string, unknown>, status = 200, cookies: string[] = []) => {
  const headers = new Headers({ "cache-control": "no-store" });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return Response.json(body, { status, headers });
};
const seconds = (deps: Pick<LaunchDeps, "now">) => Math.floor((deps.now ?? Date.now)() / 1000);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const emailOf = (value: unknown) => { const email = typeof value === "string" && value.length <= 254 ? value.trim().toLowerCase() : ""; return EMAIL.test(email) ? email : null; };
const ipOf = (request: Request) => request.headers.get("cf-connecting-ip") || "local";

/** HMAC-SHA-256 of `label:value`, hex. The key is derived from the auth secret for this purpose only. */
/** Issue #510: only a finished key is shared across requests, never a pending import, so no request awaits a promise another request started. */
const keys = new Map<string, CryptoKey>();
export async function launchDigest(secret: string, label: string, value: string): Promise<string> {
  let key = keys.get(secret);
  if (!key) { key = await crypto.subtle.importKey("raw", new TextEncoder().encode(`fxp-launch-v1:${secret}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); keys.set(secret, key); }
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${label}:${value}`));
  return Array.from(new Uint8Array(mac), byte => byte.toString(16).padStart(2, "0")).join("");
}

/** Issue #503: the launch mode (Off / Pilot / Everyone). Missing, unknown or a failed read counts as off. */
export async function launchMode(database: D1Database): Promise<LaunchMode> {
  try { return await readLaunchMode(database); }
  catch { log("launch_setting_read_failed"); return "off"; }
}
const readLaunchMode = async (database: D1Database) => launchModeOf((await database.prepare("SELECT value FROM portal_settings WHERE key = ?").bind(LAUNCH_SETTING).first<{ value: string }>())?.value);

/** Issue #660 (slice 7): how long the /launch page keeps the mode it read, in this isolate. */
export const LAUNCH_PAGE_TTL_MS = 30_000;
let pageMode: { mode: LaunchMode; until: number } | undefined;
/**
 * True while /launch is open to someone (Pilot or Everyone), for the page only. The page keeps the mode it read for LAUNCH_PAGE_TTL_MS in this isolate, so most loads
 * skip the D1 round trip (65 to 100 ms on staging). A switch made in another isolate reaches the page within that time; the APIs (`gate`) read D1 on every call, so
 * they refuse as soon as the mode is Off. Only a finished read is kept, never a pending one (issue #510), and a failed read counts as off and is not kept.
 */
export async function launchPageOpen(database: D1Database, now = Date.now()): Promise<boolean> {
  if (!pageMode || now >= pageMode.until) {
    try { pageMode = { mode: await readLaunchMode(database), until: now + LAUNCH_PAGE_TTL_MS }; }
    catch { log("launch_setting_read_failed"); return false; }
  }
  return pageMode.mode !== "off";
}

/** Sets the launch mode (an admin), with one audit row `launch.mode` naming the admin and `{ from, to }`. Nothing is written when the mode does not change. */
export async function setLaunchMode(database: D1Database, mode: LaunchMode, adminId: string): Promise<{ changed: boolean }> {
  const from = await launchMode(database);
  if (from === mode) return { changed: false };
  const at = new Date().toISOString();
  await database.batch([
    database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by").bind(LAUNCH_SETTING, mode, at, adminId),
    database.prepare("INSERT INTO audit_events(id, actor_user_id, action, affected_user_id, metadata_json) VALUES (?, ?, 'launch.mode', ?, ?)").bind(crypto.randomUUID(), adminId, adminId, JSON.stringify({ from, to: mode })),
  ]);
  pageMode = undefined;
  return { changed: true };
}

export class PilotError extends Error { constructor(message: string, readonly status: number) { super(message); } }

/**
 * Ticks or unticks one player for the Pilot mode (decision 5), keyed by GHL contact. One audit row per change: `launch.pilot_on` / `launch.pilot_off`, the admin as actor and
 * `{ contactId, from, to }` ('ticked' / 'unticked'). Unticking does not revoke a code already sent (build notes, decision 3); the next Send code is refused. 404 for no such player,
 * or a new-flow player (#516 QA F3: not in the pick list, and they cannot launch).
 */
export async function setLaunchPilot(database: D1Database, contactId: string, picked: boolean, adminId: string): Promise<{ picked: boolean; changed: boolean }> {
  const row = await database.prepare(`SELECT pc.contact_id, (SELECT 1 FROM launch_pilots p WHERE p.contact_id = pc.contact_id) AS picked FROM player_contacts pc WHERE pc.contact_id = ? AND NOT ${newFlowContactSql("pc.contact_id")}`)
    .bind(contactId).first<{ contact_id: string; picked: number | null }>();
  if (!row) throw new PilotError("No such player.", 404);
  const was = !!row.picked;
  if (was === picked) return { picked, changed: false };
  const word = (value: boolean) => value ? "ticked" : "unticked";
  await database.batch([
    picked ? database.prepare("INSERT INTO launch_pilots(contact_id, picked_by, picked_at) VALUES (?, ?, ?) ON CONFLICT(contact_id) DO NOTHING").bind(contactId, adminId, new Date().toISOString())
      : database.prepare("DELETE FROM launch_pilots WHERE contact_id = ?").bind(contactId),
    database.prepare("INSERT INTO audit_events(id, actor_user_id, action, affected_user_id, metadata_json) VALUES (?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), adminId, picked ? "launch.pilot_on" : "launch.pilot_off", adminId, JSON.stringify({ contactId, from: word(was), to: word(picked) })),
  ]);
  return { picked, changed: true };
}

/** Whether a player is ticked for the Pilot (Player Detail). */
export async function launchPilotPicked(database: D1Database, contactId: string): Promise<boolean> {
  return !!(await database.prepare("SELECT 1 AS picked FROM launch_pilots WHERE contact_id = ?").bind(contactId).first<{ picked: number }>());
}

export type LaunchPilotRow = { contactId: string; name: string; email: string | null; status: string; picked: boolean; activated: boolean; hasAccount: boolean };
/** The pick list on the Player import page: every imported player, ticked ones first, then by name. Never a new-flow player (they cannot launch; #516 QA F3). */
export async function launchPilotList(database: D1Database): Promise<LaunchPilotRow[]> {
  const rows = (await database.prepare(`SELECT pc.contact_id, trim(coalesce(pc.first_name, '') || ' ' || coalesce(pc.last_name, '')) AS name, pc.email, pc.status,
      EXISTS (SELECT 1 FROM launch_pilots p WHERE p.contact_id = pc.contact_id) AS picked,
      EXISTS (SELECT 1 FROM player_account_contacts l WHERE l.contact_id = pc.contact_id) AS has_account,
      EXISTS (SELECT 1 FROM player_account_contacts l JOIN launch_verification_codes c ON c.account_id = l.account_id WHERE l.contact_id = pc.contact_id AND c.handoff_used_at IS NOT NULL) AS activated
    FROM player_contacts pc WHERE NOT ${newFlowContactSql("pc.contact_id")} ORDER BY picked DESC, lower(name), pc.contact_id`).all<{ contact_id: string; name: string; email: string | null; status: string; picked: number; has_account: number; activated: number }>()).results;
  return rows.map(row => ({ contactId: row.contact_id, name: row.name || row.contact_id, email: row.email, status: row.status, picked: !!row.picked, activated: !!row.activated, hasAccount: !!row.has_account }));
}

/**
 * Pilot mode: is this email a ticked player? Matched through the player's login (`player_account_contacts`) or, before Create accounts ran, the contact's email. Either way the
 * caller answers the same for every other email (build notes, decision 2), so this never shows whether an email belongs to a player.
 */
export async function launchPilotEmail(database: D1Database, email: string): Promise<boolean> {
  return !!(await database.prepare(`SELECT 1 AS picked FROM launch_pilots p WHERE EXISTS (SELECT 1 FROM player_account_contacts l JOIN account a ON a.id = l.account_id WHERE l.contact_id = p.contact_id AND a.email = ?1 COLLATE NOCASE)
      OR EXISTS (SELECT 1 FROM player_contacts pc WHERE pc.contact_id = p.contact_id AND pc.email = ?1 COLLATE NOCASE) LIMIT 1`).bind(email).first<{ picked: number }>());
}

/**
 * X of Y finished: imported player logins that completed /launch, of all imported player logins; and how many players are ticked for the Pilot. Issue #516 QA: a login linked
 * to a new-flow contact (`newFlowContactSql`) is not an imported login and counts in neither number.
 */
export async function launchCounts(database: D1Database): Promise<{ finished: number; total: number; pilots: number }> {
  const row = await database.prepare(`SELECT
      (SELECT count(DISTINCT c.account_id) FROM launch_verification_codes c JOIN player_account_contacts p ON p.account_id = c.account_id WHERE c.handoff_used_at IS NOT NULL AND NOT ${newFlowContactSql("p.contact_id")}) AS finished,
      (SELECT count(*) FROM player_account_contacts p JOIN account a ON a.id = p.account_id WHERE a.role = 'player' AND NOT ${newFlowContactSql("p.contact_id")}) AS total,
      (SELECT count(*) FROM launch_pilots) AS pilots`).first<{ finished: number; total: number; pilots: number }>();
  return { finished: Number(row?.finished ?? 0), total: Number(row?.total ?? 0), pilots: Number(row?.pilots ?? 0) };
}

const STATUSES_SQL = LAUNCH_STATUSES.map(status => `'${status}'`).join(", ");
/** An imported player login (linked to a player contact), with no new-flow registration (`newFlowContactSql`: none on the contact nor on a login linked to it, #516 QA). */
const importedPlayer = (alias: string) => `${alias}.role = 'player'
  AND EXISTS (SELECT 1 FROM player_account_contacts l JOIN player_contacts pc ON pc.contact_id = l.contact_id WHERE l.account_id = ${alias}.id AND pc.status IN (${STATUSES_SQL})
    AND NOT ${newFlowContactSql("l.contact_id")})
  AND NOT EXISTS (SELECT 1 FROM onboarding_submissions s WHERE s.player_account_id = ${alias}.id AND s.flow_version = 2)`;
const noPassword = (alias: string) => `NOT EXISTS (SELECT 1 FROM credential c WHERE c.userId = ${alias}.id AND c.password IS NOT NULL) AND ${alias}.password_hash IS NULL`;
/** Who may launch: an imported player login still `invited`, with no password. Checked again inside the Set password claim. */
export const LAUNCH_ELIGIBLE = (alias: string) => `${alias}.status = 'invited' AND ${noPassword(alias)} AND ${importedPlayer(alias)}`;

export type LaunchAccount = { kind: "eligible" | "active"; id: string; email: string } | { kind: "none" };
/** What /launch does for an email: a code (eligible), the "already have an account" email (an imported player who set a password), or nothing (anyone else). */
export async function launchAccount(database: D1Database, email: string): Promise<LaunchAccount> {
  const row = await database.prepare(`SELECT a.id, a.email, CASE WHEN ${LAUNCH_ELIGIBLE("a")} THEN 'eligible' WHEN a.status = 'active' AND ${importedPlayer("a")} THEN 'active' ELSE 'none' END AS kind
    FROM account a WHERE a.email = ? COLLATE NOCASE LIMIT 1`).bind(email).first<{ id: string; email: string; kind: "eligible" | "active" | "none" }>();
  return !row || row.kind === "none" ? { kind: "none" } : { kind: row.kind, id: row.id, email: row.email };
}

/**
 * A fixed-window counter in auth_rate_limits: true while under `limit` in the `window` seconds since the bucket's first hit. The bucket is `launch:<name>:<HMAC of the value>`,
 * never a raw email or IP. Answers the seconds left when over.
 */
async function hit(deps: LaunchDeps, name: string, value: string, limit: number, window: number): Promise<{ ok: true } | { ok: false; retryAfter: number }> {
  const now = seconds(deps), bucket = `launch:${name}:${await launchDigest(deps.secret, `rate:${name}`, value)}`;
  const row = await deps.database.prepare(`INSERT INTO auth_rate_limits(bucket, attempts, expires_at) VALUES (?1, 1, ?2)
    ON CONFLICT(bucket) DO UPDATE SET attempts = CASE WHEN expires_at <= ?3 THEN 1 ELSE attempts + 1 END, expires_at = CASE WHEN expires_at <= ?3 THEN ?2 ELSE expires_at END
    RETURNING attempts, expires_at`).bind(bucket, now + window, now).first<{ attempts: number; expires_at: number }>();
  return !row || row.attempts > limit ? { ok: false, retryAfter: Math.max(1, (row?.expires_at ?? now + window) - now) } : { ok: true };
}
const tooMany = (error: string, retryAfter: number) => {
  const response = json({ error, retryAfter }, 429);
  response.headers.set("retry-after", String(retryAfter));
  return response;
};

const audit = (database: D1Database, accountId: string, action: string, metadata: Record<string, number> = {}) =>
  database.prepare("INSERT INTO audit_events(id, actor_user_id, action, affected_user_id, metadata_json) VALUES (?, ?, ?, ?, ?)").bind(crypto.randomUUID(), accountId, action, accountId, JSON.stringify(metadata));

/**
 * The common gate of every launch API: same origin (403), then the mode (503 while Off). Pilot and Everyone pass; in Pilot, Send code also checks the tick. Verify and Set
 * password do not, so a code sent before an untick still works (build notes, decision 3).
 */
async function gate(request: Request, deps: LaunchDeps): Promise<{ refused: Response } | { mode: LaunchMode }> {
  try { requireSameOrigin(request); } catch (refusal) { if (refusal instanceof Response) return { refused: refusal }; throw refusal; }
  const mode = await launchMode(deps.database);
  return mode === "off" ? { refused: json({ error: OPENS_SOON_ANSWER, closed: true }, 503) } : { mode };
}
const bodyOf = async (request: Request): Promise<Record<string, unknown>> => {
  const parsed: unknown = await request.json().catch(() => null);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
};

/** Mints a new code for an eligible account (every older open code revoked) and emails it. The local test hook replaces the random code in a local run only. */
export async function issueCode(deps: LaunchDeps, account: { id: string; email: string }): Promise<"sent" | "not_sent"> {
  const { database } = deps, now = seconds(deps), id = crypto.randomUUID();
  const code = deps.environment === "local" && codeOf(deps.testCode) ? codeOf(deps.testCode)! : newCode();
  await database.batch([
    database.prepare("UPDATE launch_verification_codes SET revoked_at = ? WHERE account_id = ? AND revoked_at IS NULL AND handoff_used_at IS NULL").bind(now, account.id),
    database.prepare("INSERT INTO launch_verification_codes(id, account_id, code_hash, attempts, max_attempts, expires_at, created_at) VALUES (?, ?, ?, 0, ?, ?, ?)")
      .bind(id, account.id, await launchDigest(deps.secret, `code:${id}`, code), MAX_ATTEMPTS, now + CODE_TTL_SECONDS, now),
  ]);
  if (!deps.mailer) { log("launch_code_mail_unconfigured"); return "not_sent"; }
  try { await deps.mailer({ to: account.email, ...launchCodeMail({ code, baseUrl: deps.baseUrl }) }); }
  catch { log("launch_code_mail_failed"); return "not_sent"; }
  await audit(database, account.id, "launch_code_sent").run().catch(() => log("launch_audit_failed"));
  log("launch_code_sent");
  return "sent";
}

/** The work behind Send code, after the answer: a code, the "already have an account" email, or nothing. Never throws. */
async function deliver(deps: LaunchDeps, email: string): Promise<void> {
  try {
    const account = await launchAccount(deps.database, email);
    if (account.kind === "eligible") { await issueCode(deps, account); return; }
    if (account.kind === "active") {
      if (!deps.mailer) { log("launch_active_mail_unconfigured"); return; }
      await deps.mailer({ to: account.email, ...launchActiveMail({ baseUrl: deps.baseUrl }) }).then(() => log("launch_active_mail_sent"), () => log("launch_active_mail_failed"));
      return;
    }
    log("launch_code_not_eligible");
  } catch { log("launch_send_failed"); }
}

/**
 * POST /api/launch/send-code { email }. The same 200 for every valid email; 429 past a limit (20 per IP per hour, 60 s per email, 3 per email per hour, 5 per email per day; the
 * last two answer decision 3). Pilot mode (#503): an email that is not a ticked player, listed or not, gets 200 "Account activation opens soon." and nothing is sent or counted
 * against the email.
 */
export async function sendCodeRoute(request: Request, deps: LaunchDeps): Promise<Response> {
  const gated = await gate(request, deps);
  if ("refused" in gated) return gated.refused;
  const email = emailOf((await bodyOf(request)).email);
  if (!email) return json({ error: "Enter a valid email address." }, 400);
  const ip = await hit(deps, "ip", ipOf(request), SENDS_PER_IP_PER_HOUR, 3600);
  if (!ip.ok) return tooMany("Too many codes were asked for from this connection. Try again later.", ip.retryAfter);
  if (gated.mode === "pilot" && !(await launchPilotEmail(deps.database, email))) { log("launch_code_not_pilot"); return json({ status: false, opensSoon: true, message: OPENS_SOON_ANSWER }); }
  const cooldown = await hit(deps, "cooldown", email, 1, RESEND_COOLDOWN_SECONDS);
  if (!cooldown.ok) return tooMany(`Wait ${cooldown.retryAfter} seconds before asking for a new code.`, cooldown.retryAfter);
  const hourly = await hit(deps, "email", email, SENDS_PER_EMAIL_PER_HOUR, 3600);
  if (!hourly.ok) return tooMany(TOO_MANY_CODES_ANSWER, hourly.retryAfter);
  const daily = await hit(deps, "email-day", email, SENDS_PER_EMAIL_PER_DAY, 86_400);
  if (!daily.ok) return tooMany(TOO_MANY_CODES_ANSWER, daily.retryAfter);
  const work = deliver(deps, email);
  if (deps.background) deps.background(work); else await work;
  return json({ status: true, message: SENT_ANSWER, cooldownSeconds: RESEND_COOLDOWN_SECONDS });
}

/** POST /api/launch/verify-code { email, code }. 400 with the tries left, the lock on the 5th wrong try, or "send a new code"; 200 and the handoff cookie when right. */
export async function verifyCodeRoute(request: Request, deps: LaunchDeps): Promise<Response> {
  const gated = await gate(request, deps);
  if ("refused" in gated) return gated.refused;
  const body = await bodyOf(request), code = codeOf(body.code), email = emailOf(body.email);
  const ip = await hit(deps, "check-ip", ipOf(request), CHECKS_PER_IP_PER_HOUR, 3600);
  if (!ip.ok) return tooMany("Too many tries from this connection. Try again later.", ip.retryAfter);
  if (!code) return json({ error: "Enter the 6-digit code from the email." }, 400);
  const { database } = deps, now = seconds(deps), expired = () => json({ error: EXPIRED_ANSWER, resend: true }, 400);
  if (!email) return expired();
  const account = await launchAccount(database, email);
  if (account.kind !== "eligible") return expired();
  const open = "revoked_at IS NULL AND verified_at IS NULL AND locked_at IS NULL AND expires_at > ?";
  const row = await database.prepare(`SELECT id, code_hash FROM launch_verification_codes WHERE account_id = ? AND ${open} ORDER BY created_at DESC, rowid DESC LIMIT 1`).bind(account.id, now).first<{ id: string; code_hash: string }>();
  if (!row) return expired();
  // One statement claims the attempt before the code is compared: at most max_attempts guesses are ever compared, however many arrive at once.
  const claimed = await database.prepare(`UPDATE launch_verification_codes SET attempts = attempts + 1 WHERE id = ? AND attempts < max_attempts AND ${open} RETURNING attempts, max_attempts`)
    .bind(row.id, now).first<{ attempts: number; max_attempts: number }>();
  if (!claimed) return expired();
  if (sameDigest(await launchDigest(deps.secret, `code:${row.id}`, code), row.code_hash)) {
    const token = randomToken();
    const done = await database.prepare(`UPDATE launch_verification_codes SET verified_at = ?, handoff_token_hash = ?, handoff_expires_at = ? WHERE id = ? AND ${open}`)
      .bind(now, await launchDigest(deps.secret, "handoff", token), now + HANDOFF_TTL_SECONDS, row.id, now).run();
    if (done.meta.changes !== 1) return expired();
    log("launch_code_verified");
    return json({ status: true }, 200, [handoffCookie(token)]);
  }
  const left = claimed.max_attempts - claimed.attempts;
  if (left <= 0) {
    await database.batch([
      database.prepare("UPDATE launch_verification_codes SET locked_at = ? WHERE id = ? AND locked_at IS NULL AND verified_at IS NULL").bind(now, row.id),
      audit(database, account.id, "launch_code_locked", { attempt: claimed.attempts }),
    ]);
    log("launch_code_locked", { attempt: claimed.attempts });
    return json({ error: LOCKED_ANSWER, locked: true, attemptsLeft: 0, resend: true }, 400);
  }
  await audit(database, account.id, "launch_code_failed", { attempt: claimed.attempts }).run().catch(() => log("launch_audit_failed"));
  log("launch_code_failed", { attempt: claimed.attempts });
  return json({ error: wrongAnswer(left), attemptsLeft: left }, 400);
}

/** POST /api/launch/set-password { newPassword, confirmPassword } with the handoff cookie. Saves the password, activates the account and signs the player in. */
export async function setPasswordRoute(request: Request, deps: LaunchDeps): Promise<Response> {
  const gated = await gate(request, deps);
  if ("refused" in gated) return gated.refused;
  const ip = await hit(deps, "check-ip", ipOf(request), CHECKS_PER_IP_PER_HOUR, 3600);
  if (!ip.ok) return tooMany("Too many tries from this connection. Try again later.", ip.retryAfter);
  const restart = () => json({ error: HANDOFF_ANSWER, restart: true }, 400, [clearedHandoffCookie()]);
  const token = handoffFrom(request.headers.get("cookie"));
  if (!token) return restart();
  const body = await bodyOf(request), password = typeof body.newPassword === "string" ? body.newPassword : "";
  // Checked before the token is used, so a typo costs nothing.
  if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) return json({ error: `Use a password of ${PASSWORD_MIN} to ${PASSWORD_MAX} characters.` }, 400);
  if (body.confirmPassword !== password) return json({ error: "The passwords do not match." }, 400);
  if (password === defaultPasswordIfSet()) return json({ error: "Choose a different password." }, 400);
  const { database } = deps, now = seconds(deps), digest = await launchDigest(deps.secret, "handoff", token);
  const row = await database.prepare(`SELECT c.account_id FROM launch_verification_codes c JOIN account a ON a.id = c.account_id
    WHERE c.handoff_token_hash = ? AND c.handoff_used_at IS NULL AND c.handoff_expires_at > ? AND c.revoked_at IS NULL AND ${LAUNCH_ELIGIBLE("a")}`).bind(digest, now).first<{ account_id: string }>();
  if (!row) return restart();
  const accountId = row.account_id, claim = randomToken(), hash = await hashPassword(password);
  const won = "EXISTS (SELECT 1 FROM launch_verification_codes WHERE handoff_token_hash = ? AND handoff_claim = ?)";
  const results = await database.batch([
    // The claim: single use, unexpired, and the account still eligible (invited, no password) at this moment. Every later statement runs only if this one won.
    database.prepare(`UPDATE launch_verification_codes SET handoff_used_at = ?, handoff_claim = ? WHERE handoff_token_hash = ? AND handoff_used_at IS NULL AND handoff_expires_at > ? AND revoked_at IS NULL
      AND EXISTS (SELECT 1 FROM account a WHERE a.id = launch_verification_codes.account_id AND ${LAUNCH_ELIGIBLE("a")})`).bind(now, claim, digest, now),
    database.prepare(`UPDATE account SET status = 'active', emailVerified = 1, password_reset_required = 0, must_change_password = 0, updatedAt = CURRENT_TIMESTAMP WHERE id = ? AND ${won}`).bind(accountId, digest, claim),
    setPasswordStatement(database, accountId, hash, { sql: won, values: [digest, claim] }),
    // Decision 4: an invite link sent by Send invites (#486) no longer works.
    database.prepare(`UPDATE invitations SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND ${won}`).bind(accountId, digest, claim),
    database.prepare(`DELETE FROM auth_tokens WHERE account_id = ? AND ${won}`).bind(accountId, digest, claim),
    database.prepare(`DELETE FROM session WHERE userId = ? AND ${won}`).bind(accountId, digest, claim),
    database.prepare(`UPDATE launch_verification_codes SET revoked_at = ? WHERE account_id = ? AND handoff_used_at IS NULL AND revoked_at IS NULL AND ${won}`).bind(now, accountId, digest, claim),
    database.prepare(`INSERT INTO audit_events(id, actor_user_id, action, affected_user_id, metadata_json) SELECT ?, ?, 'launch_completed', ?, '{}' WHERE ${won}`).bind(crypto.randomUUID(), accountId, accountId, digest, claim),
  ]);
  if (results[0].meta.changes !== 1) return restart();
  log("launch_completed");
  return json({ status: true, redirectTo: "/player/home" }, 200, [await deps.startSession(accountId), clearedHandoffCookie()]);
}

/**
 * The gap in the build notes: Forgot password (and Send me a new link) for an imported player login that has not launched. With the switch on it emails the way to /launch (the
 * public answer stays the same); with it off, Forgot password sends nothing, and Send me a new link keeps today's behaviour (the #486 fallback). True when handled here.
 */
export async function launchForgot(deps: Pick<LaunchDeps, "database" | "mailer" | "baseUrl">, accountId: string, reason: "new_link" | "forgot_password"): Promise<boolean> {
  const { database } = deps;
  const imported = await database.prepare(`SELECT a.email FROM account a WHERE a.id = ? AND ${LAUNCH_ELIGIBLE("a")}`).bind(accountId).first<{ email: string }>();
  if (!imported) return false;
  // Off, or Pilot for a player who is not ticked: as if /launch were closed for them.
  const mode = await launchMode(database);
  if (mode === "off" || (mode === "pilot" && !(await launchPilotEmail(database, imported.email)))) {
    if (reason === "forgot_password") { log("launch_forgot_held"); return true; }
    return false;
  }
  if (!deps.mailer) { log("launch_forgot_mail_unconfigured"); return true; }
  await deps.mailer({ to: imported.email, ...useLaunchMail({ baseUrl: deps.baseUrl }) }).then(() => log("launch_forgot_mail_sent"), () => log("launch_forgot_mail_failed"));
  return true;
}
