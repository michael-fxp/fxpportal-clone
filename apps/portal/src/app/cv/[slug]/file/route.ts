import { CV_VIEWER_HEADER, hostedCvPage } from "@/lib/cv";
import { approvedCv } from "@/server/cv";
import { cvNotFound, cvUnavailable, serveRedactedCv } from "@/server/cv-files";
import { partnerCv } from "@/server/cv-redact";
import { redactEnv } from "@/server/cv-routes";
import { CONTACT_ID } from "@/server/own-contact";

/**
 * Issue #182: stable hosted CV file route `/cv/<id>/file` for clubs and partners.
 * Always serves the latest approved CV version so links already sent stay up to date when the CV regenerates.
 * Direct browser opens without `?viewer=1` + `X-FXP-Viewer: 1` redirect (303) to `/cv/<id>`.
 */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug: id } = await params;
  if (!CONTACT_ID.test(id)) return cvNotFound();
  const url = new URL(request.url);
  if (url.searchParams.get("viewer") !== "1" || request.headers.get(CV_VIEWER_HEADER) !== "1") {
    return new Response(null, { status: 303, headers: { location: new URL(hostedCvPage(id), url).toString(), "cache-control": "no-store", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" } });
  }
  try {
    const env = await redactEnv();
    const cv = await approvedCv(env.DB, id);
    if (!cv) return cvNotFound();
    if (cv.portal_flow === 1 && cv.file_key) {
      const object = await env.PORTAL_FILES?.get(cv.file_key) ?? null;
      return await serveRedactedCv(object) ?? cvUnavailable();
    }
    return await serveRedactedCv(await partnerCv(env, id, cv.version)) ?? cvUnavailable();
  } catch {
    console.error(JSON.stringify({ event: "cv_hosted_file_failed" }));
    return cvUnavailable();
  }
}
