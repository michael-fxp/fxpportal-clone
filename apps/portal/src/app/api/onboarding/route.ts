import { getCloudflareContext } from "@opennextjs/cloudflare";
import { handleOnboarding } from "@/server/onboarding";
import { getAuth } from "@/server/auth";
import { appEnvironment } from "@/server/environment";

/**
 * Player onboarding submission (multipart: answers, and `from` for a correction) for admins and closers. Needs an active session; no GHL call and no file. See src/server/onboarding.ts for the checks.
 * The registration is saved as Awaiting payment; the Player Approvers are emailed later, when the player uploads their receipt from the payment link (plan 0067).
 */
export async function POST(request: Request) {
  try {
    const { env } = await getCloudflareContext({ async: true });
    return await handleOnboarding(request, {
      database: env.DB as D1Database,
      environment: await appEnvironment(),
      session: async req => (await (await getAuth()).api.getSession({ headers: req.headers }))?.user ?? null,
    });
  } catch {
    console.error(JSON.stringify({ event: "onboarding_unhandled" }));
    return Response.json({ error: "The application could not be sent. Try again later." }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
