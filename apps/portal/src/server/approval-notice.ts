import { approvalMail } from "@/lib/approval-notice";
import type { ApprovalNotice, Mail } from "@/lib/approval-notice";
import { MailRefusedError, mailAllowed, subjectPrefix } from "@/lib/mail-guard";
import type { AppEnvironment } from "@/lib/version";

/**
 * Email to the Player Approvers (plan 0039). `notifyApprovers` finds everyone who can decide (every active admin with the Player Approver flag, the same
 * rule as `canDecide`) and sends each one the notification through a `Mailer`. It never throws and never waits on anything the save depends on: a missing
 * mailer, no recipient or a failed send is logged by event name only (no address, name or answer) and the submission stays saved. Each recipient gets
 * their own message, so the approvers' addresses are not shown to one another.
 */
export type Mailer = (mail: Mail) => Promise<void>;

const log = (event: string) => console.error(JSON.stringify({ event }));
/** A plain address: one @, no spaces, no angle brackets or list separators. The addresses come from our own account table; this only keeps odd data out of the send. */
const ADDRESS = /^[^\s@<>,;"]+@[^\s@<>,;"]+$/;

/** Addresses of the active admins who hold the Player Approver flag, once each. */
export async function approverAddresses(database: D1Database): Promise<string[]> {
  const { results } = await database.prepare("SELECT email FROM account WHERE role = 'admin' AND status = 'active' AND is_player_approver = 1 ORDER BY email COLLATE NOCASE, id").all<{ email: string }>();
  return [...new Set(results.map(row => row.email.trim().toLowerCase()).filter(address => ADDRESS.test(address)))];
}

/** Sends the notification to every approver. Resolves when the sends are done; never rejects. */
export async function notifyApprovers(database: D1Database, mailer: Mailer | undefined, notice: ApprovalNotice): Promise<void> {
  try {
    if (!mailer) { log("approval_email_skipped"); return; }
    const recipients = await approverAddresses(database);
    if (!recipients.length) { log("approval_email_no_recipient"); return; }
    const message = approvalMail(notice);
    const results = await Promise.allSettled(recipients.map(to => mailer({ ...message, to })));
    if (results.some(result => result.status === "rejected")) log("approval_email_failed");
  } catch { log("approval_email_failed"); }
}

/**
 * Issue #307: a mailer for local QA (MAIL_CAPTURE=on, local runs only; see approval-notice-runtime.ts). It sends nothing: the same recipient guard as `resendMailer`, then one
 * log line with the subject and the attachment file names (never the body, the address or a link).
 */
/** Issue #478: `withText` (MAIL_CAPTURE=text, local runs only) also prints the plain-text part, so local QA can read a /launch code from the capture; still never the address. */
export function captureMailer(environment: AppEnvironment, testRecipients: readonly string[], print: (line: string) => void = line => console.log(line), withText = false): Mailer {
  if (environment === "production") throw new Error("The capture mailer is for local runs only.");
  return async mail => {
    if (!mailAllowed(environment, testRecipients, mail.to)) throw new MailRefusedError(environment);
    print(JSON.stringify({ event: "local_mail_captured", subject: subjectPrefix(environment) + mail.subject, attachments: (mail.attachments ?? []).map(file => file.filename), ...(withText && environment === "local" ? { text: mail.text } : {}) }));
  };
}

/** Resend's send-email endpoint. Only the status is ever looked at: the response body, which may echo the message, is not read or logged. */
const RESEND_URL = "https://api.resend.com/emails";
/**
 * A `Mailer` that sends through Resend's REST API from `from` (an address on a domain verified in Resend). `fetchImpl` is injectable so tests never reach the network.
 * Outside production (plan 0067) it is also the recipient guard: an address that is not in `testRecipients` is refused with a `MailRefusedError` before anything is sent,
 * and the subject starts with `[staging]` (or `[local]`). The guard is here, in the one function every email goes through, so no sender can skip it.
 */
export function resendMailer(settings: { apiKey: string; from: string; environment?: AppEnvironment; testRecipients?: readonly string[]; fetchImpl?: typeof fetch }): Mailer {
  const call = settings.fetchImpl ?? fetch, environment = settings.environment ?? "production";
  return async mail => {
    if (!mailAllowed(environment, settings.testRecipients ?? [], mail.to)) throw new MailRefusedError(environment);
    // Issue #225: a BCC goes only where the guard allows it (outside production: the Resend test inbox); else it is dropped and the email still goes to `to`.
    const bcc = mail.bcc?.trim() && mailAllowed(environment, settings.testRecipients ?? [], mail.bcc) ? { bcc: [mail.bcc.trim()] } : {};
    const response = await call(RESEND_URL, {
      method: "POST", headers: { Authorization: `Bearer ${settings.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: mail.from?.trim() || settings.from, to: [mail.to], ...bcc, subject: subjectPrefix(environment) + mail.subject, html: mail.html, text: mail.text, ...(mail.attachments?.length ? { attachments: mail.attachments } : {}) }), signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error(`Resend answered ${response.status}`);
  };
}
