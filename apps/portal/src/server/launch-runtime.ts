import { getCloudflareContext } from "@opennextjs/cloudflare";
import { appBaseUrl, approvalMailer } from "./approval-notice-runtime";
import { getAuth } from "./auth";
import { librarySecret } from "./better-auth";
import { appEnvironment } from "./environment";
import type { LaunchDeps } from "./launch";
import { envValue } from "./runtime-env";

/** The mail half of the launch settings (issue #478): the one guarded mailer and APP_URL. Forgot password uses only this. */
export async function launchMailDeps(database: D1Database, fallbackBase: string): Promise<Pick<LaunchDeps, "database" | "mailer" | "baseUrl">> {
  const [mailer, base] = await Promise.all([approvalMailer().catch(() => undefined), appBaseUrl()]);
  return { database, mailer, baseUrl: base || fallbackBase };
}

/**
 * The Worker's settings for the launch APIs (issue #478). The HMAC key comes from BETTER_AUTH_SECRET (the local fallback in a local run only). LAUNCH_TEST_CODE, the E2E test hook, is
 * read in a local run only; `issueCode` checks the environment again. Send code's work runs after the answer (ctx.waitUntil).
 */
export async function launchDeps(requestUrl: string): Promise<LaunchDeps> {
  const [{ env, ctx }, environment] = await Promise.all([getCloudflareContext({ async: true }), appEnvironment()]);
  const database = (env as unknown as { DB: D1Database }).DB;
  const [mail, secret, testCode, auth] = await Promise.all([
    launchMailDeps(database, new URL(requestUrl).origin), envValue("BETTER_AUTH_SECRET").catch(() => undefined),
    environment === "local" ? envValue("LAUNCH_TEST_CODE").catch(() => undefined) : Promise.resolve(undefined), getAuth(),
  ]);
  return { ...mail, environment, secret: librarySecret(environment, secret), testCode, background: work => ctx.waitUntil(work), startSession: accountId => auth.api.startSession(accountId) };
}

/** A route's answer when the settings themselves fail (no secret): one generic 503, the event name only in the log. */
export function launchUnavailable(): Response {
  console.error(JSON.stringify({ event: "launch_unavailable" }));
  return Response.json({ error: "Activation is unavailable right now. Try again later." }, { status: 503, headers: { "cache-control": "no-store" } });
}
