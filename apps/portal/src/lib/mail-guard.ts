import type { AppEnvironment } from "./version";

/**
 * The recipient guard (plan 0067). Staging can read real contacts live from GHL and a local run loads the production settings, so outside production the portal
 * emails only Resend's own test inbox, `delivered@resend.dev` (TEST_MAIL_RECIPIENTS, fixed in code: it is not a setting and no environment file can widen it), and its labelled form
 * `delivered+label@resend.dev` (plan 0072), so several test players can each have their own address. Production sends to anyone.
 * Pure: the one mailer function and the senders' pre-checks use it, so the rule is in one place.
 */

const RESEND_TEST_INBOX = "delivered@resend.dev";

/** The only address emailed outside production, plus its labels below. Resend's test inbox: it accepts the message and reports it delivered, and no person receives it. */
export const TEST_MAIL_RECIPIENTS: readonly string[] = [RESEND_TEST_INBOX];

/** A label on Resend's test inbox (plan 0072). Only this inbox has labels: a plus alias of any other listed address is another address. */
const RESEND_TEST_LABEL = /^delivered\+[a-z0-9._-]+@resend\.dev$/;

/** True when `to` may be emailed from this environment. */
export function mailAllowed(environment: AppEnvironment, testRecipients: readonly string[], to: string): boolean {
  const address = to.trim().toLowerCase();
  if (environment === "production") return true;
  const listed = testRecipients.map(item => item.trim().toLowerCase());
  return listed.includes(address) || (listed.includes(RESEND_TEST_INBOX) && RESEND_TEST_LABEL.test(address));
}

/** What the sender is told when the guard refuses. Plain words, no address. */
export const mailRefusalMessage = (environment: AppEnvironment) => `${environment === "local" ? "A local run" : "Staging"} only emails the Resend test address (delivered@resend.dev).`;

/** The subject prefix outside production, so a test message is never mistaken for a real one. */
export const subjectPrefix = (environment: AppEnvironment) => (environment === "production" ? "" : `[${environment}] `);

/** The error the mailer throws when the guard refuses a send. */
export class MailRefusedError extends Error {
  constructor(environment: AppEnvironment) { super(mailRefusalMessage(environment)); this.name = "MailRefusedError"; }
}

/** The only domain staging's accounts, submissions and sign-in accept (plan 0081, Decision 15). Staging holds made-up people; real contacts only appear live from GHL and in the search copy. */
const STAGING_EMAIL = /^[^\s@]+@example\.test$/;
export const STAGING_EMAIL_MESSAGE = "Staging only accepts made-up @example.test addresses.";

/** True when this address may become an account, a submission or a sign-in on this environment. Only staging limits it. */
export const stagingEmailAllowed = (environment: AppEnvironment, email: string) => environment !== "staging" || STAGING_EMAIL.test(email.trim().toLowerCase());
