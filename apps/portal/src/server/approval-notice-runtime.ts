import { envValue } from "./runtime-env";
import { resendMailer } from "./approval-notice";
import type { Mailer } from "./approval-notice";

/**
 * The Worker's mail settings (plan 0039): `RESEND_API_KEY` (already in the encrypted .env) and `MAIL_FROM`, the sender address, which must be on a domain
 * verified in Resend and is not set anywhere yet. Without both there is no mailer and notifications are skipped (logged, never an error). Values are read
 * through `envValue`, so they come from a Worker secret or variable, `process.env` or the encrypted .env.
 */
export async function approvalMailer(): Promise<Mailer | undefined> {
  const [apiKey, from] = await Promise.all([envValue("RESEND_API_KEY"), envValue("MAIL_FROM")]);
  return apiKey && from ? resendMailer({ apiKey, from }) : undefined;
}

/** The portal's own address for links in email: APP_URL, else undefined (the caller then falls back to the request's origin). */
export async function appBaseUrl(): Promise<string | undefined> {
  try { return (await envValue("APP_URL")) || undefined; } catch { return undefined; }
}
