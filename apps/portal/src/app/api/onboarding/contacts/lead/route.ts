import { getCloudflareContext } from "@opennextjs/cloudflare";
import { handleLeadPrefill } from "@/server/onboarding-contacts";
import { getAuth } from "@/server/auth";
import { ghlConfig } from "@/server/ghl";
import { envValue } from "@/server/runtime-env";

/** Issue #173: the registration prefill of the picked lead (GET ?id=). Read-only. See src/server/onboarding-contacts.ts for the checks. */
export async function GET(request: Request) {
  try {
    const { env } = await getCloudflareContext({ async: true });
    return await handleLeadPrefill(request, {
      database: env.DB as D1Database,
      session: async req => (await (await getAuth()).api.getSession({ headers: req.headers }))?.user ?? null,
      ghl: ghlConfig,
      zone: await envValue("BUSINESS_TIME_ZONE").catch(() => undefined),
    });
  } catch {
    console.error(JSON.stringify({ event: "lead_prefill_unhandled" }));
    return Response.json({ error: "The lead could not be loaded. Type the details." }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
