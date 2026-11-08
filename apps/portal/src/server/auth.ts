import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getEnv } from "@/lib/env";
import { createAccountAuth } from "./account-auth";
import { SENTINEL_SETTING } from "./better-auth-dash";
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
  return createAccountAuth(bindings.DB as D1Database, {
    ...config, cf, environment,
    // Work after the response (the dashboard plugin's events) is held by the request's lifetime, or workerd cancels it (plan 0081, retro round 2). Called on ctx: detached, workerd throws Illegal invocation.
    background: work => ctx.waitUntil(work),
    BETTER_AUTH_SECRET: await envValue("BETTER_AUTH_SECRET"),
    // Only staging ever reads the dashboard key (plan 0081). In any other environment it is not looked at, even if it is there.
    BETTER_AUTH_API_KEY: environment === "staging" ? await envValue("BETTER_AUTH_API_KEY") : undefined,
    // Sentinel's switch (plan 0082): off unless it is "on". Read on staging only, like the key.
    BETTER_AUTH_SENTINEL: environment === "staging" ? await envValue(SENTINEL_SETTING) : undefined,
  });
}

export async function session() {
  const { headers } = await import("next/headers");
  return (await getAuth()).api.getSession({
    headers: new Headers(await headers()),
  });
}

/** Whether sessions can be signed here: the secret is set and opens, or this is a local development run. Logs the setting's name, never a value. For /api/health (plan 0081, retro round 1). */
export async function authSecretReady() {
  try { librarySecret(await appEnvironment(), await envValue(SECRET_NAME)); return true; }
  catch (error) { console.error(`Authentication is unavailable: ${SECRET_NAME} ${isMissingSecret(error) ? "is not set" : "could not be opened"}.`); return false; }
}
