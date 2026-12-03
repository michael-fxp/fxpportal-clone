import { cache } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { notFoundMetadata } from "@/lib/not-found";
import { CvReviewDetail } from "@/components/cv-review-detail";
import { session } from "@/server/auth";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { readCvReview, readStaffCv } from "@/server/cv";
import { staffUploadedCvs } from "@/server/cv-import";
import { cvFiles } from "@/server/cv-routes";
import { getRedactedCv, readPartnerSection } from "@/server/cv-redact";
import type { RedactEnv } from "@/server/cv-redact";
import type { PartnerSection } from "@/lib/cv-redact";
import { db } from "@/server/db";
import { appEnvironment } from "@/server/environment";
import { envValue } from "@/server/runtime-env";
import { safeUrl } from "@/lib/players";
import { CONTACT_ID } from "@/server/own-contact";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

const loadReview = cache(async (id: string) => (CONTACT_ID.test(id) ? readCvReview(await db(), id) : undefined));

/** A contact with no CV record gets the not-found title (Next ignores `metadata` in a nested not-found.tsx). Admins only, as the page. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  if (!can((await session())?.user, "cv.review")) return {};
  return (await loadReview((await params).id)) ? {} : notFoundMetadata;
}

/** One player's CV (plan 0075). Admins only. A contact with no record is the not-found page: the row is only made by the player's first choice. */
export default async function CvReviewPlayer({ params }: { params: Promise<{ id: string }> }) {
  const current = await session();
  if (!current || !can(current.user, "cv.review")) redirect("/forbidden");
  const { id } = await params;
  const review = await loadReview(id);
  if (!review) notFound();
  // Issue #164: the CV Generator page (CV_GENERATOR_URL, https only); "" hides Open CV Generator.
  const generator = safeUrl(await envValue("CV_GENERATOR_URL").catch(() => undefined));
  // Plan 0113: the Partner copy section of an approved CV, and the redaction when the candidate has neither a copy nor a stored failure yet (after the response).
  let partner: PartnerSection | null = null;
  if (review.status === "approved") {
    try {
      const { env, ctx } = await getCloudflareContext({ async: true }), redact = env as unknown as RedactEnv, row = await readStaffCv(redact.DB, id);
      const read = row ? await readPartnerSection(redact, row, current.user.id) : null;
      if (read?.trigger) ctx.waitUntil(getRedactedCv(redact, read.trigger.contactId, read.trigger.version, { timeoutMs: 25000 }));
      partner = read?.section ?? null;
    } catch { console.error(JSON.stringify({ event: "cv_partner_section_failed" })); }
  }
  // Issue #235: the CV the player uploaded to prefill the form, staff only; a failed list only hides the link.
  const uploaded = await staffUploadedCvs(await db(), await cvFiles(), id).catch(() => { console.error(JSON.stringify({ event: "cv_upload_list_failed" })); return []; });
  return <CvReviewDetail review={review} now={Date.now()} partner={partner} uploadedCv={uploaded[0] ? { fileName: uploaded[0].fileName, uploadedAt: uploaded[0].uploadedAt, ...(uploaded[0].source ? { source: uploaded[0].source } : {}) } : null} generatorUrl={generator.startsWith("https://") ? generator : ""} generatorEnv={await appEnvironment()} />;
}
