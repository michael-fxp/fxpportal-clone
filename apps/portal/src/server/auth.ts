import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getEnv } from "@/lib/env";
import { createAccountAuth } from "./account-auth";

export async function getAuth() {
  const { env: bindings } = await getCloudflareContext({ async: true });
  const runtime = bindings as unknown as Record<string, unknown>;
  const value = (key: string) =>
    typeof runtime[key] === "string"
      ? (runtime[key] as string)
      : process.env[key];
  const config = getEnv({
    APP_URL: value("APP_URL"),
    BUSINESS_TIME_ZONE: value("BUSINESS_TIME_ZONE"),
  });
  return createAccountAuth(bindings.DB as D1Database, config);
}

export async function session() {
  const { headers } = await import("next/headers");
  return (await getAuth()).api.getSession({
    headers: new Headers(await headers()),
  });
}
