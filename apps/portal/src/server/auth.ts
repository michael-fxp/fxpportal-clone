import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getEnv } from "@/lib/env";
import { createAccountAuth } from "./account-auth";
import { envValue } from "./runtime-env";

export async function getAuth() {
  const { env: bindings, cf } = await getCloudflareContext({ async: true });
  const config = getEnv({
    APP_URL: await envValue("APP_URL"),
    BUSINESS_TIME_ZONE: await envValue("BUSINESS_TIME_ZONE"),
  });
  return createAccountAuth(bindings.DB as D1Database, { ...config, cf });
}

export async function session() {
  const { headers } = await import("next/headers");
  return (await getAuth()).api.getSession({
    headers: new Headers(await headers()),
  });
}
