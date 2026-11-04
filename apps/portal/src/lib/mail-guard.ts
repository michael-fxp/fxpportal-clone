import type { AppEnvironment } from "./version";

/**
 * The recipient guard (plan 0067). Staging holds a copy of the production players and a local run loads the production settings, so outside production the portal
 * emails only Resend's own test inbox, `delivered@resend.dev` (TEST_MAIL_RECIPIENTS, fixed in code: it is not a setting and no environment file can widen it). Production sends to anyone.
 * Pure: the one mailer function and the senders' pre-checks use it, so the rule is in one place.
 */

/** The only address emailed outside production. Resend's test inbox: it accepts the message and reports it delivered, and no person receives it. */
export const TEST_MAIL_RECIPIENTS: readonly string[] = ["delivered@resend.dev"];

/** True when `to` may be emailed from this environment. */
export function mailAllowed(environment: AppEnvironment, testRecipients: readonly string[], to: string): boolean {
  const address = to.trim().toLowerCase();
  return environment === "production" || testRecipients.some(item => item.trim().toLowerCase() === address);
}

/** What the sender is told when the guard refuses. Plain words, no address. */
export const mailRefusalMessage = (environment: AppEnvironment) => `${environment === "local" ? "A local run" : "Staging"} only emails the Resend test address (delivered@resend.dev).`;

/** The subject prefix outside production, so a test message is never mistaken for a real one. */
export const subjectPrefix = (environment: AppEnvironment) => (environment === "production" ? "" : `[${environment}] `);

/** The error the mailer throws when the guard refuses a send. */
export class MailRefusedError extends Error {
  constructor(environment: AppEnvironment) { super(mailRefusalMessage(environment)); this.name = "MailRefusedError"; }
}
