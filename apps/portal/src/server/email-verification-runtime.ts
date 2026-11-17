import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getAuth } from "./auth";
import { librarySecret, SECRET_NAME } from "./better-auth";
import { appBaseUrl, approvalMailer, mailContext } from "./approval-notice-runtime";
import { envValue } from "./runtime-env";
import type { CodeDeps } from "./email-verification";

/** The Worker's settings for the email code routes (plan 0106): the one mailer, the guard's inputs, the session and the auth secret the HMAC key is derived from. */
export async function codeDeps(requestUrl: string): Promise<CodeDeps> {
  const { env } = await getCloudflareContext({ async: true });
  const [mailer, context, base, secret] = await Promise.all([approvalMailer().catch(() => undefined), mailContext(), appBaseUrl(), envValue(SECRET_NAME)]);
  return {
    database: env.DB as D1Database,
    ...context,
    mailer,
    baseUrl: base || new URL(requestUrl).origin,
    secret: librarySecret(context.environment, secret),
    session: async request => (await (await getAuth()).api.getSession({ headers: request.headers }))?.user ?? null,
  };
}
