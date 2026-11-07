import { healthBody } from "@/lib/version";
import { authSecretReady } from "@/server/auth";
import { db } from "@/server/db";
import { appEnvironment } from "@/server/environment";

/** Ready when D1 answers and sessions can be signed: a Worker with no BETTER_AUTH_SECRET fails the deploy job's check (plan 0081, retro round 1). */
export async function GET() {
  const environment = await appEnvironment();
  let ready = await authSecretReady();
  try { await (await db()).prepare("SELECT 1").first(); } catch { ready = false; }
  return Response.json(healthBody(ready, environment), ready ? undefined : { status: 503 });
}
