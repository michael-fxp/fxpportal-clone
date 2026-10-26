import { getCloudflareContext } from "@opennextjs/cloudflare";
import { handleOnboarding } from "@/server/onboarding";
import { getAuth } from "@/server/auth";

/** Player onboarding submission (multipart: answers, receipt) for admins and closers. Needs an active session; no GHL call. See src/server/onboarding.ts for the checks. */
export async function POST(request: Request) {
  try {
    const { env } = await getCloudflareContext({ async: true });
    return await handleOnboarding(request, {
      database: env.DB as D1Database, files: env.PORTAL_FILES as R2Bucket | undefined,
      session: async req => (await (await getAuth()).api.getSession({ headers: req.headers }))?.user ?? null,
    });
  } catch {
    console.error(JSON.stringify({ event: "onboarding_unhandled" }));
    return Response.json({ error: "The application could not be sent. Try again later." }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
