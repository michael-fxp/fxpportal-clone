import { TEST_MAIL_RECIPIENTS } from "@/lib/mail-guard";
import { appEnvironment } from "./environment";
import { envValue } from "./runtime-env";
import { captureMailer, resendMailer } from "./approval-notice";
import type { Mailer } from "./approval-notice";
import { withLegalLine } from "@/lib/email-layout";
import { FOOTER_LEGAL_LINE_DEFAULT, readR3Settings } from "@/lib/r3-settings";
import { db } from "./db";

/**
 * Issue #600 (R3 3.2): the one mailer every email goes through reads the footer's legal lines (the `email_footer_legal_line` setting) when it sends, so a change in Settings reaches the
 * next email. An unreadable setting is the default lines, so the footer is never empty.
 */
export const withFooterSetting = (mailer: Mailer, legalLine: () => Promise<string>): Mailer => async mail => mailer(withLegalLine(mail, await legalLine()));
const footerLegalLine = async () => { try { return (await readR3Settings(await db())).email_footer_legal_line; } catch { return FOOTER_LEGAL_LINE_DEFAULT; } };

/**
 * The Worker's mail settings (plan 0039, 0067): `RESEND_API_KEY` and `RESEND_MAIL_FROM`, the sender address, which must be on a domain verified in Resend (staging has its own sender).
 * Without both there is no mailer and mail is skipped (logged, never an error). Outside production the mailer only emails `delivered@resend.dev` (TEST_MAIL_RECIPIENTS, not a setting) and
 * marks the subject (see lib/mail-guard.ts). Values are read through `envValue`, so they come from a Worker secret or variable, `process.env` or the encrypted .env.
 */
export async function approvalMailer(): Promise<Mailer | undefined> {
  // Issue #307: local QA only. A local run with MAIL_CAPTURE=on sends nothing: the capture mailer keeps the guard and prints the subject and the attachment names.
  // Issue #478: MAIL_CAPTURE=text also prints the plain-text part (a /launch code), local runs only.
  const capture = await appEnvironment() === "local" ? await envValue("MAIL_CAPTURE").catch(() => undefined) : undefined;
  if (capture === "on" || capture === "text") return withFooterSetting(captureMailer("local", [...TEST_MAIL_RECIPIENTS], undefined, capture === "text"), footerLegalLine);
  const [apiKey, from, environment] = await Promise.all([envValue("RESEND_API_KEY"), envValue("RESEND_MAIL_FROM"), appEnvironment()]);
  return apiKey && from ? withFooterSetting(resendMailer({ apiKey, from, environment, testRecipients: [...TEST_MAIL_RECIPIENTS] }), footerLegalLine) : undefined;
}

/** The portal's own address for links in email: APP_URL, else undefined (the caller then falls back to the request's origin). */
export async function appBaseUrl(): Promise<string | undefined> {
  try { return (await envValue("APP_URL")) || undefined; } catch { return undefined; }
}

/** What the senders need besides the mailer: where this runs and who may be emailed from here (the guard's inputs, read once). */
export async function mailContext(): Promise<{ environment: Awaited<ReturnType<typeof appEnvironment>>; testRecipients: string[] }> {
  return { environment: await appEnvironment(), testRecipients: [...TEST_MAIL_RECIPIENTS] };
}
