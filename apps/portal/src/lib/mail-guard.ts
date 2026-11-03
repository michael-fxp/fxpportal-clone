import type { AppEnvironment } from "./version";

/**
 * The recipient guard (plan 0067). Staging holds a copy of the production players and a local run loads the production settings, so outside production the portal
 * emails only the addresses the owner lists in MAIL_TEST_RECIPIENTS (comma separated, exact addresses, case-insensitive). Unset or empty means nothing is sent.
 * Production sends to anyone. Pure: the one mailer function and the senders' pre-checks use it, so the rule is in one place.
 */

/** The addresses in a MAIL_TEST_RECIPIENTS value, lower-cased, without blanks or duplicates. */
export function parseTestRecipients(value: string | undefined): string[] {
  return [...new Set((value ?? "").split(",").map(item => item.trim().toLowerCase()).filter(Boolean))];
}

/** True when `to` may be emailed from this environment. */
export function mailAllowed(environment: AppEnvironment, testRecipients: readonly string[], to: string): boolean {
  const address = to.trim().toLowerCase();
  return environment === "production" || testRecipients.some(item => item.trim().toLowerCase() === address);
}

/** What the sender is told when the guard refuses. Plain words, no address. */
export const mailRefusalMessage = (environment: AppEnvironment) => `${environment === "local" ? "A local run" : "Staging"} only emails the test addresses the owner lists.`;

/** The subject prefix outside production, so a test message is never mistaken for a real one. */
export const subjectPrefix = (environment: AppEnvironment) => (environment === "production" ? "" : `[${environment}] `);

/** The error the mailer throws when the guard refuses a send. */
export class MailRefusedError extends Error {
  constructor(environment: AppEnvironment) { super(mailRefusalMessage(environment)); this.name = "MailRefusedError"; }
}
