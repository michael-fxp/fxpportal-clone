import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Alert, PublicLayout } from "@fxp/design-system";
import { CvPartnerViewer } from "@/components/cv-partner-viewer";
import { CV_VERSION, publicCvFile } from "@/lib/cv";
import { CONTACT_ID } from "@/server/own-contact";
import { publicCv } from "@/server/cv";
import { partnerCv } from "@/server/cv-redact";
import { redactEnv } from "@/server/cv-routes";

export const dynamic = "force-dynamic";
// Never the player's or the file's name in the title; out of search results and out of the Referer header.
export const metadata: Metadata = { title: "CV · FUTXPERFORM", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** "Available", "not available", or 404 (a malformed link, or a successful lookup with no current approval). A read error counts as not available. */
async function partnerState(version: string, id: string): Promise<"available" | "unavailable" | "missing"> {
  if (!CV_VERSION.test(version) || !CONTACT_ID.test(id)) return "missing";
  try {
    const env = await redactEnv();
    if (!await publicCv(env.DB, id, Number(version))) return "missing";
    const copy = await partnerCv(env, id, Number(version));
    if (!copy) return "unavailable";
    await copy.body.cancel().catch(() => undefined);
    return "available";
  } catch {
    console.error(JSON.stringify({ event: "cv_partner_page_failed" }));
    return "unavailable";
  }
}

/**
 * The partner page of an approved CV (plan 0113): anyone with the link, no sign-in. It shows only the copy an admin confirmed (contact details removed, image only), with no Download,
 * print or copy-link button. The page's HTML holds no contact value and no file name. Without a confirmed copy it says "CV not available".
 */
export default async function PartnerCv({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug: version, id } = await params, state = await partnerState(version, id);
  if (state === "missing") notFound();
  return (
    <PublicLayout brandLabel="Player CV" brandHref="/" wide>
      <h1 className="sr-only">Player CV</h1>
      {state === "available"
        ? <CvPartnerViewer src={`${publicCvFile(Number(version), id)}?viewer=1`} />
        : <div className="form-card"><Alert tone="neutral" title="CV not available">This CV cannot be shown right now.</Alert></div>}
    </PublicLayout>
  );
}
