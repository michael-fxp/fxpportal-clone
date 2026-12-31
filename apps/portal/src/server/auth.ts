import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getEnv } from "@/lib/env";
import { createAccountAuth } from "./account-auth";
import { DASH_ENVIRONMENTS, SENTINEL_SETTING } from "./better-auth-dash";
import { isMissingSecret, librarySecret, SECRET_NAME } from "./better-auth";
import { appEnvironment } from "./environment";
import { envValue } from "./runtime-env";

export async function getAuth() {
  const { env: bindings, cf, ctx } = await getCloudflareContext({ async: true });
  const config = getEnv({
    APP_URL: await envValue("APP_URL"),
    BUSINESS_TIME_ZONE: await envValue("BUSINESS_TIME_ZONE"),
  });
  const environment = await appEnvironment();
  const dashEnvironment = DASH_ENVIRONMENTS.includes(environment);
  return createAccountAuth(bindings.DB as D1Database, {
    ...config, cf, environment,
    // Work after the response (the dashboard plugin's events) is held by the request's lifetime, or workerd cancels it (plan 0081, retro round 2). Called on ctx: detached, workerd throws Illegal invocation.
    background: work => ctx.waitUntil(work),
    BETTER_AUTH_SECRET: await envValue("BETTER_AUTH_SECRET"),
    // Only staging and production read the dashboard key (plans 0081 and 0090). A local run does not look at it, even if it is there.
    BETTER_AUTH_API_KEY: dashEnvironment ? await envValue("BETTER_AUTH_API_KEY") : undefined,
    // Sentinel's switch (plan 0082): off unless it is "on". Read where the key is.
    BETTER_AUTH_SENTINEL: dashEnvironment ? await envValue(SENTINEL_SETTING) : undefined,
    // Plan 0109: "Send me a new link" and Forgot password for an invited new-flow player or parent go through the one invitation policy. Loaded on use only.
    loginLink: async (accountId, reason) => {
      const [{ sendLoginLink }, { playerInviteDeps }] = await Promise.all([import("./login-link"), import("./player-invite-runtime")]);
      return sendLoginLink(await playerInviteDeps(bindings.DB as D1Database, config.APP_URL), accountId, reason);
    },
    // Issue #478: Forgot password for an imported player who has not launched: the /launch email (switch on) or nothing (switch off). Loaded on use only.
    launchForgot: async (accountId, reason) => {
      const [{ launchForgot }, { launchMailDeps }] = await Promise.all([import("./launch"), import("./launch-runtime")]);
      return launchForgot(await launchMailDeps(bindings.DB as D1Database, config.APP_URL), accountId, reason);
    },
    // Forgot password for an active account: the 1-hour reset link, through the one guarded mailer. Loaded on use only.
    resetMailer: async () => (await import("./approval-notice-runtime")).approvalMailer(),
  });
}

/**
 * The signed-in account of a page. A parent session counts only where `allowParent` is passed (issue #605: `portalForPage`, the Player Portal's page boundary).
 * A partner session counts only where `allowPartner` is passed (issue #268: /partner and the (app) layout, which sends a partner there).
 * A session that must still change its password counts only where `allowPasswordChange` is passed (the (app) gates, which send it to /change-password, and that page).
 */
export async function session(options: { allowParent?: boolean; allowPartner?: boolean; allowPasswordChange?: boolean } = {}) {
  const { headers } = await import("next/headers");
  return (await getAuth()).api.getSession({
    headers: new Headers(await headers()), allowParent: options.allowParent, allowPartner: options.allowPartner, allowPasswordChange: options.allowPasswordChange,
  });
}

/** Whether sessions can be signed here: the secret is set and opens, or this is a local development run. Logs the setting's name, never a value. For /api/health (plan 0081, retro round 1). */
export async function authSecretReady() {
  try { librarySecret(await appEnvironment(), await envValue(SECRET_NAME)); return true; }
  catch (error) { console.error(`Authentication is unavailable: ${SECRET_NAME} ${isMissingSecret(error) ? "is not set" : "could not be opened"}.`); return false; }
}
