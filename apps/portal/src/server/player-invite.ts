import { applicantName } from "@/lib/player-approvals";
import { INVITE_HOURS, playerInviteMail } from "@/lib/player-invite-mail";
import { MailRefusedError, mailAllowed, mailRefusalMessage, stagingEmailAllowed } from "@/lib/mail-guard";
import type { AppEnvironment } from "@/lib/version";
import type { Mailer } from "./approval-notice";
import { clearPasswordStatements } from "./credentials";
import { randomToken, tokenHash } from "./password";
import type { GhlConfig } from "./ghl";
import { sendLoginLink } from "./login-link";
import { offerDeadlineMs } from "./invite-landing";
import { logPlayerMailProblem, unconfiguredKind } from "./player-mail-evidence";
import { can } from "@/lib/permissions";

/**
 * The player's approval email (plan 0067, from the design of plan 0059). After an admin approves a registration, `inviteApprovedPlayer` creates the player account (or reuses and
 * re-invites the one for that email) and sends ONE email: the first name, a one-time activation link, a link to the Welcome PDF (made by the welcome-pdf Worker and passed in as
 * `welcomePdf`), and who to contact. It never throws and never waits on anything the approval depends on: any failure is logged by event name only and the approval stays recorded.
 * Nothing here logs an address, a name, a token or a link, with one exception: a LOCAL run prints the activation link, because nothing may be emailed there and the developer has to open it.
 *
 * The token is 32 random bytes; only its SHA-256 is stored (in `auth_tokens` and on the invitation). It is single use, lasts 24 hours, and a new invitation revokes every older open one.
 * No password is ever created or emailed: the account has none until the player sets their own at /accept-invite.
 * The one mailer enforces the staging guard (lib/mail-guard.ts): outside production the email goes only to delivered@resend.dev. An address that is refused, or an email that fails,
 * leaves no open link (the invitation is revoked; Resend invite in Users sends a new one), and the PDF is only made when the email can really be sent.
 */
export type InviteDeps = {
  database: D1Database;
  mailer: Mailer | undefined;
  environment: AppEnvironment;
  /** the guard list (TEST_MAIL_RECIPIENTS): outside production only these addresses are emailed. */
  testRecipients: readonly string[];
  /** The portal's own address (APP_URL), never taken from a request body. */
  baseUrl: string;
  now?: () => number;
  newId?: () => string;
  /** Makes the Welcome PDF for a login email, greeting `recipientName` (the player, or the parent when a guardian filled in the form), and returns its public link, or undefined. Optional: without it the email has no PDF link. Must not throw (`createWelcomePdf` never does). */
  welcomePdf?: (playerEmail: string, recipientName: string) => Promise<string | undefined>;
  /** SUPPORT_CONTACT: the support text shown in the email. */
  contact?: string;
  /** Issue #177: the WhatsApp support link of the email's footer (SUPPORT_WHATSAPP as https://wa.me/<digits>). */
  whatsappUrl?: string;
  /** GHL settings (plan 0108, round 13): Resend invite for a new-flow player also asks GHL to send the new link by WhatsApp. Without it that request is stubbed. */
  ghl?: () => Promise<GhlConfig>;
};
export type InviteResult = "sent" | "not_sent" | "failed" | "refused" | "not_configured";

const log = (event: string) => console.error(JSON.stringify({ event }));

/** A minted invitation: the link (a secret: never logged outside a local run, never stored in the evidence log) and its invitation id. */
export type MintedInvitation = { href: string; id: string; hash: string };

/**
 * Plan 0109, Gap 1: the token half of an invitation, with no email. Revokes every older open invitation of the account, then stores a new one (only the token's SHA-256) that lasts
 * `hours`. Callers that store the link on a plan or send it hold the account's invitation lock (`withInviteLock`). Throws only when the database fails.
 */
/** `untilMs` (issue #172): the link lasts at least to this moment (a later offer deadline). */
export async function mintInvitation(deps: Pick<InviteDeps, "database" | "baseUrl" | "now" | "newId">, accountId: string, hours: number, untilMs?: number | null): Promise<MintedInvitation> {
  const { database } = deps;
  const now = Math.floor((deps.now ?? Date.now)() / 1000), expires = Math.max(now + (hours * 3600), untilMs ? Math.floor(untilMs / 1000) : 0);
  const token = randomToken(), hash = await tokenHash(token), id = (deps.newId ?? crypto.randomUUID.bind(crypto))();
  await database.batch([
    database.prepare("UPDATE invitations SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=? AND accepted_at IS NULL AND revoked_at IS NULL").bind(accountId),
    database.prepare("DELETE FROM auth_tokens WHERE account_id=? AND kind='invite'").bind(accountId),
    database.prepare("INSERT INTO invitations(id,user_id,token_hash,expires_at) VALUES (?,?,?,datetime(?,'unixepoch'))").bind(id, accountId, hash, expires),
    database.prepare("INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,created_at) VALUES (?,?,'invite',?,?)").bind(hash, accountId, expires, now),
  ]);
  const link = new URL("/accept-invite", deps.baseUrl);
  link.searchParams.set("token", token);
  return { href: link.href, id, hash };
}

/**
 * Creates a fresh invitation for the account (older open ones revoked, `mintInvitation`) and sends the set-password email, with the Welcome PDF link when `withPdf` is true. Returns what
 * happened; throws only when the database fails. `hours` is the link's life (24 by default, the legacy flow; 72 for the new flow, plan 0109), `newFlow` the new-flow wording.
 * Staging (and any non-local run outside production) makes no invitation at all for an address the guard refuses or without mail settings; a local run always makes it and prints the link.
 */
export async function issueInvitation(deps: InviteDeps, account: { id: string; email: string; name: string }, options: { withPdf: boolean; greeting?: string; intro?: string; hours?: number; newFlow?: boolean; subject?: string; onLink?: (href: string, invitationId: string) => void | Promise<void>; attachments?: { filename: string; content: string }[]; packNote?: string; preheader?: string; expiry?: string }): Promise<InviteResult> {
  const { database, environment } = deps, local = environment === "local", allowed = mailAllowed(environment, deps.testRecipients, account.email);
  // Issue #188: a set-password email that is not sent is written to a new-flow player's evidence log, so the admin's email alert shows it.
  const problem = (kind: "email_skipped" | "email_failed", reason?: "not_configured" | "mail_guard") => logPlayerMailProblem(database, account.email, "set_password", kind, reason, new Date((deps.now ?? Date.now)()).toISOString());
  const notSent = () => !deps.mailer ? problem(unconfiguredKind(environment), "not_configured") : problem("email_skipped", "mail_guard");
  if (!local) {
    if (!deps.mailer) { log("player_invite_mail_unconfigured"); await notSent(); return "not_configured"; }
    if (!allowed) { log("player_invite_refused"); await notSent(); return "refused"; }
  }
  const hours = options.hours ?? INVITE_HOURS;
  // Issue #172: a new-flow link lasts 30 days or to the latest offer deadline, whichever is later.
  const { href, id, hash } = await mintInvitation(deps, account.id, hours, options.newFlow ? await offerDeadlineMs(database, account.id) : null);
  const note = (sql: string, ...values: unknown[]) => database.prepare(sql).bind(...values, id).run();
  if (!deps.mailer || !allowed) {
    // Only a local run gets here: nothing is emailed, so the link is printed for the developer.
    console.log(JSON.stringify({ event: "player_invite_local_link", link: href }));
    await note("UPDATE invitations SET send_error='not_sent_environment' WHERE id=?").catch(() => undefined);
    await notSent();
    await Promise.resolve(options.onLink?.(href, id)).catch(() => log("player_invite_link_store_failed"));
    return "not_sent";
  }
  try {
    const welcomePdfUrl = options.withPdf && deps.welcomePdf ? await deps.welcomePdf(account.email, options.greeting || account.name) : undefined;
    const mail = playerInviteMail({ to: account.email, firstName: account.name.split(/\s+/)[0] ?? "", link: href, welcomePdfUrl, contact: deps.contact, intro: options.intro, hours, newFlow: options.newFlow, subject: options.subject, whatsappUrl: deps.whatsappUrl, packNote: options.attachments?.length ? options.packNote : undefined, preheader: options.preheader, expiry: options.expiry });
    // Issue #307: the parent's set-password email after Funds received carries the Welcome Pack (attachments given by the caller only).
    await deps.mailer(options.attachments?.length ? { ...mail, attachments: options.attachments } : mail);
    await note("UPDATE invitations SET sent_at=CURRENT_TIMESTAMP,send_error=NULL WHERE id=?");
    // Plan 0108 (owner decision 19 Nov 2026): the payment flow sends this same link by WhatsApp too. Only a link that is live (emailed, or printed locally) is handed out.
    // A failure to store the link must not revoke a link that was emailed: it is logged and the WhatsApp step finds no stored link.
    await Promise.resolve(options.onLink?.(href, id)).catch(() => log("player_invite_link_store_failed"));
    return "sent";
  } catch (error) {
    log("player_invite_send_failed");
    await (error instanceof MailRefusedError ? problem("email_skipped", "mail_guard") : problem("email_failed"));
    if (local) { console.log(JSON.stringify({ event: "player_invite_local_link", link: href })); await note("UPDATE invitations SET send_error='send_failed' WHERE id=?").catch(() => undefined); return "not_sent"; }
    // The email did not go: nobody has this link, so it is revoked rather than left open. A deliberate resend sends a new one.
    await database.batch([
      database.prepare("UPDATE invitations SET send_error='send_failed',revoked_at=CURRENT_TIMESTAMP WHERE id=?").bind(id),
      database.prepare("DELETE FROM auth_tokens WHERE token_hash=?").bind(hash),
    ]).catch(() => undefined);
    return "failed";
  }
}

/** Is there an invitation for this account that was sent and can still be used? A second submission for the same email then sends nothing new. */
const liveInvitation = (database: D1Database, accountId: string) => database.prepare(
  "SELECT 1 AS live FROM invitations WHERE user_id=? AND accepted_at IS NULL AND revoked_at IS NULL AND sent_at IS NOT NULL AND expires_at>CURRENT_TIMESTAMP").bind(accountId).first();

/**
 * Called once an approval is committed. Idempotent per submission: the submission remembers the account (`player_account_id`), set by a conditional update, so a
 * repeat call or a concurrent one does nothing. An address that belongs to another role (admin, staff, closer) is never touched. Never throws.
 */
export async function inviteApprovedPlayer(deps: InviteDeps, submission: { id: string; email: string; answers: Parameters<typeof applicantName>[0] & { respondentRole?: string; parentName?: string } }): Promise<void> {
  try {
    const { database } = deps, email = submission.email.trim().toLowerCase();
    // Validate the address; the separate mail guard still blocks real staging recipients.
    if (!stagingEmailAllowed(deps.environment, email)) { log("player_invite_staging_address_refused"); return; }
    const done = await database.prepare("SELECT player_account_id FROM onboarding_submissions WHERE id=?").bind(submission.id).first<{ player_account_id: string | null }>();
    if (!done || done.player_account_id) { log("player_invite_already_handled"); return; }
    const name = applicantName(submission.answers) || email.split("@")[0];
    const find = () => database.prepare("SELECT id,role,status,name,email FROM account WHERE email=? COLLATE NOCASE").bind(email).first<{ id: string; role: string; status: string; name: string; email: string }>();
    let account = await find();
    if (!account) {
      await database.prepare("INSERT OR IGNORE INTO account(id,name,email,emailVerified,role,status,password_reset_required,must_change_password) VALUES (?,?,?,0,'player','invited',1,0)")
        .bind((deps.newId ?? crypto.randomUUID.bind(crypto))(), name, email).run();
      account = await find();
    }
    if (!account || !can(account, "player.self")) { log("player_account_not_player"); return; }
    const claim = await database.prepare("UPDATE onboarding_submissions SET player_account_id=? WHERE id=? AND player_account_id IS NULL").bind(account.id, submission.id).run();
    if (claim.meta.changes !== 1) { log("player_invite_already_handled"); return; }
    if (account.status === "active") { log("player_invite_already_active"); return; }
    if (account.status === "disabled") {
      await database.batch([
        database.prepare("UPDATE account SET status='invited',password_reset_required=1,must_change_password=0,emailVerified=0,updatedAt=CURRENT_TIMESTAMP WHERE id=? AND role='player'").bind(account.id),
        ...clearPasswordStatements(database, account.id),
        database.prepare("DELETE FROM session WHERE userId=?").bind(account.id),
      ]);
    } else if (await liveInvitation(database, account.id)) { log("player_invite_already_open"); return; }
    await issueInvitation(deps, { id: account.id, email: account.email, name: account.name }, { withPdf: true, greeting: submission.answers.respondentRole === "guardian" && submission.answers.parentName?.trim() ? submission.answers.parentName.trim() : name });
  } catch { log("player_invite_failed"); }
}

/** What the admin is told when a player's invitation cannot be sent again. */
export const INVITE_MESSAGES = {
  not_configured: "Email is not set up, so the invite cannot be sent. Ask the owner to set the sender address (RESEND_MAIL_FROM).",
  failed: "The email could not be sent. Try again.",
  in_progress: "A set-password link is being sent to this player right now. Try again in a few minutes.",
  not_eligible: "This login cannot get a new link: it is already active, or its registration is on hold. Reopen the registration first.",
} as const;
export const inviteRefusal = (environment: AppEnvironment) => mailRefusalMessage(environment);

/**
 * Admin "Resend invite" (Users) for a player or parent who has not activated yet: a new link-only email (no new PDF), older links revoked. Returns the result for the response.
 * Plan 0109: a new-flow player or a parent goes through the one invitation policy (`sendLoginLink`, a staff resend: no cooldown check, 30-day link, the same lock, the stored link
 * and the set-password WhatsApp for a player); a legacy player keeps the 24-hour approval email.
 */
export async function resendPlayerInvitation(deps: InviteDeps, accountId: string, actorId: string | null = null): Promise<InviteResult | "not_found" | "not_pending" | "in_progress"> {
  const account = await deps.database.prepare("SELECT id,role,status,name,email FROM account WHERE id=?").bind(accountId).first<{ id: string; role: string; status: string; name: string; email: string }>();
  if (!account || (!can(account, "player.self") && !can(account, "parent.self"))) return "not_found";
  if (account.status !== "invited") return "not_pending";
  const result = await sendLoginLink(deps, account.id, "users_resend", { skipCooldown: true, actorId });
  if (result === "legacy") return can(account, "player.self") ? issueInvitation(deps, account, { withPdf: false }) : "not_found";
  if (result === "ineligible") return "not_pending";
  if (result === "cooldown" || result === "not_found" || result === "active") return result === "active" ? "not_pending" : result === "not_found" ? "not_found" : "sent";
  return result;
}
