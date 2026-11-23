import { CV_VERSION, CV_VIEWER_HEADER, publicCvPage } from "@/lib/cv";
import { CONTACT_ID } from "@/server/own-contact";
import { publicCv } from "@/server/cv";
import { cvNotFound, cvUnavailable, serveRedactedCv } from "@/server/cv-files";
import { partnerCv } from "@/server/cv-redact";
import { redactEnv } from "@/server/cv-routes";

/**
 * The public link of a player's approved CV (issue #87). Plan 0113: partners see only the copy an admin confirmed, without contact details, and only through the partner page.
 * In order: a malformed link is 404; anything but the page viewer's fetch (`?viewer=1` and `X-FXP-Viewer: 1`) is sent to the page (303); an old version or no approval is 404;
 * a confirmed copy is served as "CV.pdf"; otherwise 503 "CV not available". Never the original, never the Worker; a read error counts as not available.
 */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug: version, id } = await params;
  if (!CV_VERSION.test(version) || !CONTACT_ID.test(id)) return cvNotFound();
  const url = new URL(request.url);
  if (url.searchParams.get("viewer") !== "1" || request.headers.get(CV_VIEWER_HEADER) !== "1") {
    return new Response(null, { status: 303, headers: { location: new URL(publicCvPage(Number(version), id), url).toString(), "cache-control": "no-store", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" } });
  }
  try {
    const env = await redactEnv();
    if (!await publicCv(env.DB, id, Number(version))) return cvNotFound();
    return await serveRedactedCv(await partnerCv(env, id, Number(version))) ?? cvUnavailable();
  } catch {
    console.error(JSON.stringify({ event: "cv_public_file_failed" }));
    return cvUnavailable();
  }
}
