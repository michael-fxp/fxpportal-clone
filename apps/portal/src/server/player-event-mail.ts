import type { Mail } from "@/lib/approval-notice";
import { MailRefusedError, mailAllowed } from "@/lib/mail-guard";
import type { AppEnvironment } from "@/lib/version";
import type { Mailer } from "./approval-notice";
import { logPlayerMail, logPlayerMailProblem, unconfiguredKind } from "./player-mail-evidence";

/**
 * Issue #337, PR C: what the player's CV and video event emails (20 to 23) need, and their one delivery step after the claim (server/mail-once.ts). The mailer is the one every
 * email goes through, so the guard of lib/mail-guard.ts applies (test recipients only outside production, the `[staging]` or `[local]` subject prefix). `zone` is
 * BUSINESS_TIME_ZONE, the payment jobs' zone (Senior Developer decision 8).
 */
export type PlayerMailDeps = { mailer: Mailer | undefined; environment: AppEnvironment; testRecipients: readonly string[]; baseUrl: string; zone: string; now?: () => number };

/**
 * Sends one claimed email and writes it to the new-flow evidence log (matched by address), as the CV emails do. A skip (no mailer, the mail guard) or a failure is logged by
 * event name and written as a problem; it never throws. Answers "sent", "skipped" or "failed".
 */
export async function deliverPlayerMail(database: D1Database, deps: PlayerMailDeps, mail: Mail, template: string): Promise<"sent" | "skipped" | "failed"> {
  const log = (event: string) => console.error(JSON.stringify({ event, template }));
  if (!deps.mailer) { log("player_mail_unconfigured"); await logPlayerMailProblem(database, mail.to, template, unconfiguredKind(deps.environment), "not_configured"); return deps.environment === "production" ? "failed" : "skipped"; }
  if (!mailAllowed(deps.environment, deps.testRecipients, mail.to)) { log("player_mail_refused"); await logPlayerMailProblem(database, mail.to, template, "email_skipped", "mail_guard"); return "skipped"; }
  try {
    await deps.mailer(mail);
    await logPlayerMail(database, mail, template);
    return "sent";
  } catch (error) {
    if (error instanceof MailRefusedError) { log("player_mail_refused"); await logPlayerMailProblem(database, mail.to, template, "email_skipped", "mail_guard"); return "skipped"; }
    log("player_mail_failed"); await logPlayerMailProblem(database, mail.to, template, "email_failed"); return "failed";
  }
}

/** The player login addresses of the accounts whose current contact is this one (as the video notices find them: `PLAYER_RECIPIENTS` in notifications.ts). */
export async function playerAccountsOfContact(database: D1Database, contactId: string): Promise<{ id: string; email: string; name: string }[]> {
  const { results } = await database.prepare(`SELECT a.id, a.email, a.name FROM account a WHERE a.role = 'player' AND a.status = 'active' AND coalesce(
      (SELECT s.ghl_contact_id FROM onboarding_submissions s WHERE s.player_account_id = a.id ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1),
      (SELECT c.contact_id FROM player_account_contacts c WHERE c.account_id = a.id)) = ? ORDER BY a.id`).bind(contactId).all<{ id: string; email: string; name: string }>();
  return results;
}
