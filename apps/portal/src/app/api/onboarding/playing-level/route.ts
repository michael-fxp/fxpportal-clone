import { getCloudflareContext } from "@opennextjs/cloudflare";
import { handlePlayingLevelLookup } from "@/server/onboarding-contacts";
import { getAuth } from "@/server/auth";
import { ghlConfig } from "@/server/ghl";

/** Issue #152, row 7: the player's GHL Application Playing Level for the setup form (GET ?email=). Read-only. See src/server/onboarding-contacts.ts for the checks. */
export async function GET(request: Request) {
  try {
    const { env } = await getCloudflareContext({ async: true });
    return await handlePlayingLevelLookup(request, {
      database: env.DB as D1Database,
      session: async req => (await (await getAuth()).api.getSession({ headers: req.headers }))?.user ?? null,
      ghl: ghlConfig,
    });
  } catch {
    console.error(JSON.stringify({ event: "playing_level_unhandled" }));
    return Response.json({ level: "" }, { status: 200, headers: { "cache-control": "no-store" } });
  }
}
