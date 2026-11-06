import { getCloudflareContext } from "@opennextjs/cloudflare";
import { appBaseUrl, approvalMailer, mailContext } from "./approval-notice-runtime";
import { notifyApprovers } from "./approval-notice";
import { closerDeps } from "./closers-runtime";
import { envValue } from "./runtime-env";
import type { IssueDeps, PayDeps, SendDeps } from "./payment-links";

/**
 * The Worker's settings for the payment link (plan 0067). The mailer is the one every email goes through (`approvalMailer`): outside production it only emails the addresses in
 * delivered@resend.dev only. A settings problem can only cost the email, never the save.
 */
export async function issueDeps(database: D1Database, requestUrl: string): Promise<IssueDeps> {
  const [mailer, context, base] = await Promise.all([approvalMailer().catch(() => undefined), mailContext(), appBaseUrl()]);
  return { database, mailer, ...context, baseUrl: base || new URL(requestUrl).origin };
}

/** For the signed-in "Send payment link" action on the player page. */
export async function sendDeps(requestUrl: string): Promise<SendDeps> {
  const deps = await closerDeps();
  return { ...deps, issue: () => issueDeps(deps.database, requestUrl) };
}

/** For the player's page and its upload. The approvers are emailed from the Worker's background once a receipt is in. */
export async function payDeps(requestUrl = "http://localhost:3000"): Promise<PayDeps> {
  const { env, ctx } = await getCloudflareContext({ async: true });
  const database = env.DB as D1Database;
  return {
    database, files: env.PORTAL_FILES as R2Bucket | undefined, zone: (await envValue("BUSINESS_TIME_ZONE")) || "Asia/Manila",
    notifier: async notice => {
      try { await notifyApprovers(database, await approvalMailer(), { ...notice, baseUrl: (await appBaseUrl()) || new URL(requestUrl).origin }); }
      catch { console.error(JSON.stringify({ event: "approval_email_failed" })); }
    },
    defer: work => ctx.waitUntil(work),
  };
}
