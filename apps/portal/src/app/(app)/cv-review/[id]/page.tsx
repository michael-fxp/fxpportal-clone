import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { notFoundMetadata } from "@/lib/not-found";
import { CvReviewDetail } from "@/components/cv-review-detail";
import { CvAttachPanel } from "@/components/cv-attach-panel";
import { ATTACH_NO_ACCOUNT, ATTACH_WAITING, attachTarget } from "@/server/cv-ghl-import";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { readCvReview, readStaffCv } from "@/server/cv";
import { staffUploadedCvs } from "@/server/cv-import";
import { readGeneratorLink } from "@/server/cv-generator-link";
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
import { staffPage } from "@/server/staff-page";
import { sectionUser } from "@/server/app-gate";

export const dynamic = "force-dynamic";

const loadReview = cache(async (id: string) => (CONTACT_ID.test(id) ? readCvReview(await db(), id) : undefined));
/** Issue #488: a player contact with no CV record, for Attach approved CV; null for anything else (not found). */
const loadAttach = cache(async (id: string) => (CONTACT_ID.test(id) ? attachTarget(await db(), id) : null));

/** A contact with no CV record gets the not-found title (Next ignores `metadata` in a nested not-found.tsx). Admins only, as the page: the `(app)` gates (`sectionUser`), then the permission. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  if (!can(await sectionUser(), "cv.review")) return {};
  const { id } = await params;
  return (await loadReview(id)) || (await loadAttach(id)) ? {} : notFoundMetadata;
}

/**
 * One player's CV (plan 0075). Admins only. A player contact with no record shows Attach approved CV (issue #488): admins can attach the approved CV there, Creatives staff
 * read why there is none. Any other id is the not-found page.
 */
export default async function CvReviewPlayer({ params }: { params: Promise<{ id: string }> }) {
  const user = await staffPage("cv.review");
  const { id } = await params;
  const review = await loadReview(id);
  if (!review) {
    const target = await loadAttach(id);
    if (!target || target.hasCv) notFound();
    const blocked = !target.accountId ? ATTACH_NO_ACCOUNT : target.waiting ? ATTACH_WAITING : "";
    return <CvAttachPanel target={{ contactId: id, name: target.name, hasLink: target.hasLink, failedReason: target.failedReason, canAttach: can(user, "players.list"), blocked }} />;
  }
  // Issue #164: the CV Generator page (CV_GENERATOR_URL, https only); "" hides Open CV Generator.
  const generator = safeUrl(await envValue("CV_GENERATOR_URL").catch(() => undefined));
  // Plan 0113: the Partner copy section of an approved CV, and the redaction when the candidate has neither a copy nor a stored failure yet (after the response).
  let partner: PartnerSection | null = null;
  if (review.status === "approved") {
    try {
      const { env, ctx } = await getCloudflareContext({ async: true }), redact = env as unknown as RedactEnv, row = await readStaffCv(redact.DB, id);
      const read = row ? await readPartnerSection(redact, row, user.id) : null;
      if (read?.trigger) ctx.waitUntil(getRedactedCv(redact, read.trigger.contactId, read.trigger.version, { timeoutMs: 25000 }));
      partner = read?.section ?? null;
    } catch { console.error(JSON.stringify({ event: "cv_partner_section_failed" })); }
  }
  // Issue #235: the CV the player uploaded to prefill the form, staff only; a failed list only hides the link.
  // Issue #675: the ?cv= link, for admins only and only where Open CV Generator shows; null sends nothing to the browser.
  const [uploaded, generatorLink] = await Promise.all([
    staffUploadedCvs(await db(), await cvFiles(), id).catch(() => { console.error(JSON.stringify({ event: "cv_upload_list_failed" })); return []; }),
    readGeneratorLink(await db(), user, review),
  ]);
  return <CvReviewDetail review={review} now={Date.now()} partner={partner} uploadedCv={uploaded[0] ? { fileName: uploaded[0].fileName, uploadedAt: uploaded[0].uploadedAt, ...(uploaded[0].source ? { source: uploaded[0].source } : {}) } : null} generatorUrl={generator.startsWith("https://") ? generator : ""} generatorLink={generatorLink} generatorEnv={await appEnvironment()} />;
}
