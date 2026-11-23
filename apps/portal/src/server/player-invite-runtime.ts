import { getCloudflareContext } from "@opennextjs/cloudflare";
import { appBaseUrl, approvalMailer, mailContext } from "./approval-notice-runtime";
import { envValue } from "./runtime-env";
import type { InviteDeps } from "./player-invite";
import { createWelcomePdf } from "./welcome-pdf";
import { withMailEvidence } from "./player-mail-evidence";
import { ghlConfig } from "./ghl";
import { supportWhatsappUrl } from "@/lib/email-layout";

/**
 * The Worker's settings for the player's approval email (plan 0067). The mailer is the one every email goes through, so outside production it only reaches delivered@resend.dev only.
 * The Welcome PDF comes from the welcome-pdf Worker through the service binding WELCOME_PDF. A settings problem can only cost the email or the PDF link, never the approval.
 */
export async function playerInviteDeps(database: D1Database, requestUrl: string): Promise<InviteDeps> {
  const [mailer, context, base, contact, { env }, whatsapp] = await Promise.all([
    approvalMailer().catch(() => undefined), mailContext(), appBaseUrl(), envValue("SUPPORT_CONTACT").catch(() => undefined), getCloudflareContext({ async: true }),
    envValue("SUPPORT_WHATSAPP").catch(() => undefined),
  ]);
  const baseUrl = base || new URL(requestUrl).origin, worker = (env as { WELCOME_PDF?: Fetcher }).WELCOME_PDF;
  // A new-flow player's invitation (a resend from Users) is written to their evidence log, the link removed (plan 0108, review item 11).
  return { database, mailer: withMailEvidence(database, mailer, "set_password"), ...context, baseUrl, contact, whatsappUrl: supportWhatsappUrl(whatsapp), welcomePdf: (email, name) => createWelcomePdf({ worker, baseUrl, contact }, email, name), ghl: ghlConfig };
}
