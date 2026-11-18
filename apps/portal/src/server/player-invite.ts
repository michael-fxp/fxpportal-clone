import { applicantName } from "@/lib/player-approvals";
import { INVITE_HOURS, playerInviteMail } from "@/lib/player-invite-mail";
import { SETUP_INVITE_INTRO } from "@/lib/payment-flow-mail";
import { mailAllowed, mailRefusalMessage, stagingEmailAllowed } from "@/lib/mail-guard";
import type { AppEnvironment } from "@/lib/version";
import type { Mailer } from "./approval-notice";
import { clearPasswordStatements } from "./credentials";
import { randomToken, tokenHash } from "./password";
import type { GhlConfig } from "./ghl";
import { requestSetPasswordWhatsapp, storeInviteLink, withInviteLock } from "./set-password-link";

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
  /** GHL settings (plan 0108, round 13): Resend invite for a new-flow player also asks GHL to send the new link by WhatsApp. Without it that request is stubbed. */
  ghl?: () => Promise<GhlConfig>;
};
export type InviteResult = "sent" | "not_sent" | "failed" | "refused" | "not_configured";

const log = (event: string) => console.error(JSON.stringify({ event }));

/**
 * Creates a fresh invitation for the account (older open ones revoked) and sends it, with the Welcome PDF link when `withPdf` is true. Returns what happened; throws only when the database fails.
 * Staging (and any non-local run outside production) makes no invitation at all for an address the guard refuses or without mail settings; a local run always makes it and prints the link.
 */
export async function issueInvitation(deps: InviteDeps, account: { id: string; email: string; name: string }, options: { withPdf: boolean; greeting?: string; intro?: string; onLink?: (href: string, invitationId: string) => void | Promise<void> }): Promise<InviteResult> {
  const { database, environment } = deps, local = environment === "local", allowed = mailAllowed(environment, deps.testRecipients, account.email);
  if (!local) {
    if (!deps.mailer) { log("player_invite_mail_unconfigured"); return "not_configured"; }
    if (!allowed) { log("player_invite_refused"); return "refused"; }
  }
  const now = Math.floor((deps.now ?? Date.now)() / 1000), expires = now + (INVITE_HOURS * 3600);
  const token = randomToken(), hash = await tokenHash(token), id = (deps.newId ?? crypto.randomUUID.bind(crypto))();
  await database.batch([
    database.prepare("UPDATE invitations SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=? AND accepted_at IS NULL AND revoked_at IS NULL").bind(account.id),
    database.prepare("DELETE FROM auth_tokens WHERE account_id=? AND kind='invite'").bind(account.id),
    database.prepare("INSERT INTO invitations(id,user_id,token_hash,expires_at) VALUES (?,?,?,datetime(?,'unixepoch'))").bind(id, account.id, hash, expires),
    database.prepare("INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,created_at) VALUES (?,?,'invite',?,?)").bind(hash, account.id, expires, now),
  ]);
  const link = new URL("/accept-invite", deps.baseUrl);
  link.searchParams.set("token", token);
  const note = (sql: string, ...values: unknown[]) => database.prepare(sql).bind(...values, id).run();
  if (!deps.mailer || !allowed) {
    // Only a local run gets here: nothing is emailed, so the link is printed for the developer.
    console.log(JSON.stringify({ event: "player_invite_local_link", link: link.href }));
    await note("UPDATE invitations SET send_error='not_sent_environment' WHERE id=?").catch(() => undefined);
    await Promise.resolve(options.onLink?.(link.href, id)).catch(() => log("player_invite_link_store_failed"));
    return "not_sent";
  }
  try {
    const welcomePdfUrl = options.withPdf && deps.welcomePdf ? await deps.welcomePdf(account.email, options.greeting || account.name) : undefined;
    await deps.mailer(playerInviteMail({ to: account.email, firstName: account.name.split(/\s+/)[0] ?? "", link: link.href, welcomePdfUrl, contact: deps.contact, intro: options.intro }));
    await note("UPDATE invitations SET sent_at=CURRENT_TIMESTAMP,send_error=NULL WHERE id=?");
    // Plan 0108 (owner decision 19 Nov 2026): the payment flow sends this same link by WhatsApp too. Only a link that is live (emailed, or printed locally) is handed out.
    // A failure to store the link must not revoke a link that was emailed: it is logged and the WhatsApp step finds no stored link.
    await Promise.resolve(options.onLink?.(link.href, id)).catch(() => log("player_invite_link_store_failed"));
    return "sent";
  } catch {
    log("player_invite_send_failed");
    if (local) { console.log(JSON.stringify({ event: "player_invite_local_link", link: link.href })); await note("UPDATE invitations SET send_error='send_failed' WHERE id=?").catch(() => undefined); return "not_sent"; }
    // The email did not go: nobody has this link, so it is revoked rather than left open. Resend invite (Users) sends a new one.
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
    if (!account || account.role !== "player") { log("player_account_not_player"); return; }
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
} as const;
export const inviteRefusal = (environment: AppEnvironment) => mailRefusalMessage(environment);

/**
 * Admin "Resend invite" for a player who has not activated yet: a new link-only email (no new PDF), older links revoked. Returns the result for the response.
 * Round 13: for a new-flow player (newest registration on the new payment flow) it holds the account's invitation lock ("in_progress" while setup or WhatsApp is sending a link),
 * stores the new link on the plan, and after the email asks GHL to send the same link by WhatsApp (best effort, recorded as usual).
 */
export async function resendPlayerInvitation(deps: InviteDeps, accountId: string): Promise<InviteResult | "not_found" | "not_pending" | "in_progress"> {
  const account = await deps.database.prepare("SELECT id,role,status,name,email FROM account WHERE id=?").bind(accountId).first<{ id: string; role: string; status: string; name: string; email: string }>();
  if (!account || account.role !== "player") return "not_found";
  if (account.status !== "invited") return "not_pending";
  // Review round 2, item 5: a new-flow player (newest registration on the new payment flow) gets the setup wording, never "registration is approved". Legacy players are unchanged.
  const newest = await deps.database.prepare("SELECT id, flow_version FROM onboarding_submissions WHERE player_account_id = ? ORDER BY submitted_at DESC, rowid DESC LIMIT 1").bind(account.id).first<{ id: string; flow_version: number }>();
  if (newest?.flow_version !== 2) return issueInvitation(deps, account, { withPdf: false });
  const { database } = deps, submissionId = newest.id;
  const outcome = await withInviteLock(database, account.id, (deps.now ?? Date.now)(), async () => {
    const result = await issueInvitation(deps, account, { withPdf: false, intro: SETUP_INVITE_INTRO, onLink: async (href, id) => { await storeInviteLink(database, submissionId, href, id); } });
    // Review round 14: no set-password WhatsApp for a registration that was put on hold (rejected); the email still goes, as it does for a legacy player.
    const open = await database.prepare("SELECT 1 FROM onboarding_submissions WHERE id = ? AND status <> 'rejected'").bind(submissionId).first();
    if (result === "sent" && open) {
      await requestSetPasswordWhatsapp({ database, ghl: deps.ghl, now: deps.now, environment: deps.environment }, submissionId, account.id,
        { name: account.name, portalUrl: new URL("/login", deps.baseUrl).href }).catch(() => log("player_invite_whatsapp_failed"));
    }
    return result;
  });
  return outcome === "held" ? "in_progress" : outcome;
}
