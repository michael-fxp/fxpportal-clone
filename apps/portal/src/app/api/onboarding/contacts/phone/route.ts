import { getCloudflareContext } from "@opennextjs/cloudflare";
import { handleLeadPhoneSearch } from "@/server/onboarding-contacts";
import { getAuth } from "@/server/auth";
import { ghlConfig } from "@/server/ghl";

/** Issue #173: lead search by WhatsApp number (GET ?q=). Read-only. See src/server/onboarding-contacts.ts for the checks. */
export async function GET(request: Request) {
  try {
    const { env } = await getCloudflareContext({ async: true });
    return await handleLeadPhoneSearch(request, {
      database: env.DB as D1Database,
      session: async req => (await (await getAuth()).api.getSession({ headers: req.headers }))?.user ?? null,
      ghl: ghlConfig,
    });
  } catch {
    console.error(JSON.stringify({ event: "lead_phone_unhandled" }));
    return Response.json({ error: "The contacts could not be searched. Try again." }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
