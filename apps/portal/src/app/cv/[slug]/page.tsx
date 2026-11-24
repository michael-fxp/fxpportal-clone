import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Alert, PublicLayout } from "@fxp/design-system";
import { CvPartnerViewer } from "@/components/cv-partner-viewer";
import { hostedCvFile } from "@/lib/cv";
import { approvedCv } from "@/server/cv";
import { partnerCv } from "@/server/cv-redact";
import { redactEnv } from "@/server/cv-routes";
import { CONTACT_ID } from "@/server/own-contact";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "CV · FUTXPERFORM", robots: { index: false, follow: false }, referrer: "no-referrer" };

/**
 * Issue #182: stable hosted CV page `/cv/<id>` for clubs and partners.
 * Always serves the latest approved CV version so links already sent stay up to date when the CV regenerates.
 * Portal-generated FXP CVs contain no personal contact details and are served directly; legacy CVs fall back to the confirmed redacted copy.
 */
async function hostedState(id: string): Promise<"available" | "unavailable" | "missing"> {
  if (!CONTACT_ID.test(id)) return "missing";
  try {
    const env = await redactEnv();
    const cv = await approvedCv(env.DB, id);
    if (!cv) return "missing";
    if (cv.portal_flow === 1 && cv.file_key) {
      const head = await env.PORTAL_FILES?.head(cv.file_key).catch(() => null);
      return head ? "available" : "unavailable";
    }
    const copy = await partnerCv(env, id, cv.version);
    if (!copy) return "unavailable";
    await copy.body.cancel().catch(() => undefined);
    return "available";
  } catch {
    console.error(JSON.stringify({ event: "cv_hosted_page_failed" }));
    return "unavailable";
  }
}

export default async function HostedCvPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug: id } = await params, state = await hostedState(id);
  if (state === "missing") notFound();
  return (
    <PublicLayout brandLabel="Player CV" brandHref="/" wide>
      <h1 className="sr-only">Player CV</h1>
      {state === "available"
        ? <CvPartnerViewer src={`${hostedCvFile(id)}?viewer=1`} />
        : <div className="form-card"><Alert tone="neutral" title="CV not available">This CV cannot be shown right now.</Alert></div>}
    </PublicLayout>
  );
}
