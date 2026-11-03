import { parseTestRecipients } from "@/lib/mail-guard";
import { appEnvironment } from "./environment";
import { envValue } from "./runtime-env";
import { resendMailer } from "./approval-notice";
import type { Mailer } from "./approval-notice";

/**
 * The Worker's mail settings (plan 0039, 0067): `RESEND_API_KEY` and `MAIL_FROM`, the sender address, which must be on a domain verified in Resend (staging has its own sender).
 * Without both there is no mailer and mail is skipped (logged, never an error). Outside production the mailer only emails the addresses in `MAIL_TEST_RECIPIENTS` and
 * marks the subject (see lib/mail-guard.ts). Values are read through `envValue`, so they come from a Worker secret or variable, `process.env` or the encrypted .env.
 */
export async function approvalMailer(): Promise<Mailer | undefined> {
  const [apiKey, from, environment, recipients] = await Promise.all([envValue("RESEND_API_KEY"), envValue("MAIL_FROM"), appEnvironment(), envValue("MAIL_TEST_RECIPIENTS")]);
  return apiKey && from ? resendMailer({ apiKey, from, environment, testRecipients: parseTestRecipients(recipients) }) : undefined;
}

/** The portal's own address for links in email: APP_URL, else undefined (the caller then falls back to the request's origin). */
export async function appBaseUrl(): Promise<string | undefined> {
  try { return (await envValue("APP_URL")) || undefined; } catch { return undefined; }
}

/** What the senders need besides the mailer: where this runs and who may be emailed from here (the guard's inputs, read once). */
export async function mailContext(): Promise<{ environment: Awaited<ReturnType<typeof appEnvironment>>; testRecipients: string[] }> {
  const [environment, recipients] = await Promise.all([appEnvironment(), envValue("MAIL_TEST_RECIPIENTS").catch(() => undefined)]);
  return { environment, testRecipients: parseTestRecipients(recipients) };
}
