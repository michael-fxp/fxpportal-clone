import { healthBody, originOf } from "@/lib/version";
import { authSecretReady } from "@/server/auth";
import { db } from "@/server/db";
import { appEnvironment } from "@/server/environment";
import { envValue } from "@/server/runtime-env";

/**
 * Ready when D1 answers and sessions can be signed: a Worker with no BETTER_AUTH_SECRET fails the deploy job's check (plan 0081, retro round 1).
 * `appUrl` is the origin of APP_URL (issue #349), so the smoke check can confirm that email links point at this environment. A value that cannot be read gives null, not a failure.
 */
export async function GET() {
  const environment = await appEnvironment();
  let ready = await authSecretReady();
  try { await (await db()).prepare("SELECT 1").first(); } catch { ready = false; }
  const appUrl = originOf(await envValue("APP_URL").catch(() => undefined));
  return Response.json(healthBody(ready, environment, appUrl), ready ? undefined : { status: 503 });
}
