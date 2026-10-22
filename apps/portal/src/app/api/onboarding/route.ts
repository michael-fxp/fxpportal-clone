import { getCloudflareContext } from "@opennextjs/cloudflare";
import { handleOnboarding } from "@/server/onboarding";
import { ghlConfig } from "@/server/ghl";
import { envValue } from "@/server/runtime-env";

/** Public player onboarding submission (multipart: answers, receipt). No session; see src/server/onboarding.ts for the protections. */
export async function POST(request: Request) {
  try {
    const { env } = await getCloudflareContext({ async: true });
    let turnstileSecret: string | undefined;
    try { turnstileSecret = await envValue("TURNSTILE_SECRET_KEY"); }
    catch { console.error(JSON.stringify({ event: "env_decrypt_failed" })); return Response.json({ error: "The form is unavailable right now. Try again later." }, { status: 503 }); }
    return await handleOnboarding(request, {
      database: env.DB as D1Database, files: env.PORTAL_FILES as R2Bucket | undefined, ghl: ghlConfig, turnstileSecret, production: process.env.NODE_ENV === "production",
    });
  } catch {
    console.error(JSON.stringify({ event: "onboarding_unhandled" }));
    return Response.json({ error: "The application could not be sent. Try again later." }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
