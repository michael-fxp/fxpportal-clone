import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getEnv } from "@/lib/env";
import { createAccountAuth } from "./account-auth";
import { appEnvironment } from "./environment";
import { envValue } from "./runtime-env";

export async function getAuth() {
  const { env: bindings, cf } = await getCloudflareContext({ async: true });
  const config = getEnv({
    APP_URL: await envValue("APP_URL"),
    BUSINESS_TIME_ZONE: await envValue("BUSINESS_TIME_ZONE"),
  });
  const environment = await appEnvironment();
  return createAccountAuth(bindings.DB as D1Database, {
    ...config, cf, environment,
    BETTER_AUTH_SECRET: await envValue("BETTER_AUTH_SECRET"),
    // Only staging ever reads the dashboard key (plan 0081). In any other environment it is not looked at, even if it is there.
    BETTER_AUTH_API_KEY: environment === "staging" ? await envValue("BETTER_AUTH_API_KEY") : undefined,
  });
}

export async function session() {
  const { headers } = await import("next/headers");
  return (await getAuth()).api.getSession({
    headers: new Headers(await headers()),
  });
}
