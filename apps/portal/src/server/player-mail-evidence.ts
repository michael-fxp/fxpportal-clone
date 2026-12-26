import type { Mail } from "@/lib/approval-notice";
import { withoutPlayerName } from "@/lib/letter-file-name";
import type { Mailer } from "./approval-notice";

/**
 * The evidence log of the new payment flow (plan 0108, To confirm item 11, review item 11): every email the portal sends to a new-flow player or payer is stored with its
 * subject, its text and the time (`plan_events`, kind `email_sent`). Emails sent by the payment flow itself go through `sendLogged`; the others (the set-password link, CV emails,
 * and any later sender that uses `withMailEvidence`) are matched by address to every new-flow registration whose player or payer it is.
 * Sign-in links are secrets: any link with a token, and every invite or reset link, is replaced by "[link removed]" before it is stored. WhatsApp requests are logged separately
 * (`whatsapp_requested`, template and time) and never carry the set-password link.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const LINK = /https?:\/\/[^\s<>"')\]]+/gi;
const SECRET_LINK = /[?&#](token|code|sig|signature|key|otp)=|\/(accept-invite|reset-password|set-password|invite|verify)\b/i;
export const REDACTED_LINK = "[link removed]";
export const redactMailText = (text: string) => text.replace(LINK, link => SECRET_LINK.test(link) ? REDACTED_LINK : link);

/** Issue #814: the attachment names the evidence log keeps, without the player's name, because the log stays when a player is anonymised. */
export const evidenceAttachments = (mail: Pick<Mail, "attachments">) => (mail.attachments ?? []).map(file => withoutPlayerName(file.filename));

/** Writes the email to the evidence log of every new-flow registration whose player or payer it went to. Resolves to the number of rows written; never rejects. */
export async function logPlayerMail(database: D1Database, mail: Pick<Mail, "to" | "subject" | "text" | "attachments">, template: string, at = new Date().toISOString()): Promise<number> {
  try {
    const to = mail.to.trim().toLowerCase();
    const detail = { template, subject: mail.subject, text: redactMailText(mail.text), attachments: evidenceAttachments(mail) };
    const result = await database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json)
      SELECT lower(hex(randomblob(16))), p.submission_id, ?, 'email_sent', NULL, json_set(?, '$.recipient', CASE WHEN lower(s.player_email) = ? THEN 'player' ELSE 'payer' END)
      FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id WHERE s.flow_version = 2 AND (lower(s.player_email) = ? OR lower(p.payer_email) = ?)`)
      .bind(at, JSON.stringify(detail), to, to, to).run();
    return result.meta.changes;
  } catch { log("player_mail_evidence_failed"); return 0; }
}

/**
 * Issue #188: an email to a new-flow player or payer that was not sent (`email_skipped`: no mailer outside production, or the mail guard; `email_failed`: no mailer in production,
 * or the send threw), written like `logPlayerMail` (matched by address) so the admin's email alert on /approvals/[id] shows it. Resolves to the rows written; never rejects.
 */
export async function logPlayerMailProblem(database: D1Database, to: string, template: string, kind: "email_skipped" | "email_failed", reason?: "not_configured" | "mail_guard", at = new Date().toISOString()): Promise<number> {
  try {
    const address = to.trim().toLowerCase(), detail = reason ? { template, reason } : { template };
    const result = await database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json)
      SELECT lower(hex(randomblob(16))), p.submission_id, ?, ?, NULL, json_set(?, '$.recipient', CASE WHEN lower(s.player_email) = ? THEN 'player' ELSE 'payer' END)
      FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id WHERE s.flow_version = 2 AND (lower(s.player_email) = ? OR lower(p.payer_email) = ?)`)
      .bind(at, kind, JSON.stringify(detail), address, address, address).run();
    return result.meta.changes;
  } catch { log("player_mail_evidence_failed"); return 0; }
}
/** As `sendLoggedResult` (payment-flow.ts): a missing mailer is a failure in production and a skip elsewhere. */
export const unconfiguredKind = (environment: string): "email_skipped" | "email_failed" => environment === "production" ? "email_failed" : "email_skipped";

/** The same mailer, which also writes each sent email to the evidence log (above). A failed send is not logged as sent. */
export const withMailEvidence = (database: D1Database, mailer: Mailer | undefined, template: string): Mailer | undefined => mailer && (async mail => {
  await mailer(mail);
  await logPlayerMail(database, mail, template);
});
