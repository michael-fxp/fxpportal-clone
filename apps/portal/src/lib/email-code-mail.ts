import type { Mail } from "./approval-notice";
import { emailLayout, emailLogoUrl, emailNote, emailParagraph } from "./email-layout";

/** The verification code email (plan 0106). Pure. It carries the code, how long it lasts and who to give it to; nothing about the player. */
export const EMAIL_CODE_SUBJECT = "Your FutXPerform code";
export const EMAIL_CODE_MINUTES = 10;

export function emailCodeMail(input: { to: string; code: string; baseUrl: string }): Mail {
  const line = `Your FutXPerform code is ${input.code}. It expires in ${EMAIL_CODE_MINUTES} minutes.`;
  const only = "Give it only to your FutXPerform contact.";
  const ignore = "If you did not expect this message, you can ignore it.";
  const html = emailLayout({ preheader: line, logoUrl: emailLogoUrl(input.baseUrl), blocks: [emailParagraph(line), emailParagraph(only), emailNote(ignore)] });
  return { to: input.to, subject: EMAIL_CODE_SUBJECT, html, text: [line, only, ignore].join("\n\n") };
}
