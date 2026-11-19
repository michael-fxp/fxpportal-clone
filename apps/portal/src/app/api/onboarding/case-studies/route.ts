import { getCloudflareContext } from "@opennextjs/cloudflare";
import { handleCaseStudyChoices } from "@/server/onboarding-contacts";
import { getAuth } from "@/server/auth";

/** Issue #152, rows 17 and 18: the allowed case study choices for a route and package (GET ?route=&package=). Read-only. */
export async function GET(request: Request) {
  try {
    const { env } = await getCloudflareContext({ async: true });
    return await handleCaseStudyChoices(request, {
      database: env.DB as D1Database,
      session: async req => (await (await getAuth()).api.getSession({ headers: req.headers }))?.user ?? null,
    });
  } catch {
    console.error(JSON.stringify({ event: "case_studies_unhandled" }));
    return Response.json({ error: "The case studies could not be loaded. Try again." }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
