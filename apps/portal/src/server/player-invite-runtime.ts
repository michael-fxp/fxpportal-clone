import { getCloudflareContext } from "@opennextjs/cloudflare";
import { appBaseUrl, approvalMailer, mailContext } from "./approval-notice-runtime";
import { envValue } from "./runtime-env";
import type { InviteDeps } from "./player-invite";
import type { AccountDeps } from "./player-accounts";
import { createWelcomePdf } from "./welcome-pdf";
import { withMailEvidence } from "./player-mail-evidence";
import { ghlConfig } from "./ghl";

/**
 * The Worker's settings for the player's approval email (plan 0067). The mailer is the one every email goes through, so outside production it only reaches delivered@resend.dev only.
 * The Welcome PDF comes from the welcome-pdf Worker through the service binding WELCOME_PDF. A settings problem can only cost the email or the PDF link, never the approval.
 */
export async function playerInviteDeps(database: D1Database, requestUrl: string): Promise<InviteDeps> {
  const [mailer, context, base, contact, { env }] = await Promise.all([
    approvalMailer().catch(() => undefined), mailContext(), appBaseUrl(), envValue("SUPPORT_CONTACT").catch(() => undefined), getCloudflareContext({ async: true }),
  ]);
  const baseUrl = base || new URL(requestUrl).origin, worker = (env as { WELCOME_PDF?: Fetcher }).WELCOME_PDF;
  // A new-flow player's invitation (a resend from Users) is written to their evidence log, the link removed (plan 0108, review item 11).
  return { database, mailer: withMailEvidence(database, mailer, "set_password"), ...context, baseUrl, contact, welcomePdf: (email, name) => createWelcomePdf({ worker, baseUrl, contact }, email, name), ghl: ghlConfig };
}

/** The settings account creation needs (issue #486): the database and the mail guard settings, no mailer. The import routes and Create accounts use this, so they cannot email. */
export async function playerAccountDeps(database: D1Database): Promise<AccountDeps> {
  return { database, ...(await mailContext()) };
}

/** The account settings for a sync run (issue #526): no mailer. A settings failure only skips the accounts step (logged); Create accounts finishes it. */
export async function syncAccountDeps(database: D1Database): Promise<AccountDeps | undefined> {
  try { return await playerAccountDeps(database); } catch { console.error(JSON.stringify({ event: "player_sync_accounts_unconfigured" })); return undefined; }
}
